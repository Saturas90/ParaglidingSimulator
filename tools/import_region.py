"""Build every layer of a region package from its reviewed source list.

fetch_region.py downloads the files that <area>-sources.json names. This script
turns them into public/areas/<area> and compares the result with the manifest
<area>.json, which the game pins. Only --update writes a new manifest.
"""

import argparse
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from hashlib import file_digest, sha256
from io import BytesIO
import json
import math
from pathlib import Path
import re
from struct import pack
from tempfile import TemporaryDirectory
from urllib.parse import unquote

import numpy as np
from PIL import Image
import rasterio
from rasterio.features import rasterize
from rasterio.transform import Affine, from_origin
from scipy.ndimage import gaussian_filter
from shapely import STRtree, box
from shapely.geometry import Polygon

import import_area
import import_buildings
import import_ortho
import import_roads
from fetch_region import tile_keys
from generate_roofs import generate, roof
from import_fassa_lidar import projection, vegetation
from import_roads import encode

NOT_HOUSES = ("roof", "bridge", "collapsed", "ruins", "construction", "carport",
              "greenhouse", "tent")


def pin(raw, names):
    """One digest over the contents of all the named source files."""
    lines = []
    for name in sorted(names):
        with (raw / name).open("rb") as stream:
            lines.append(f"{file_digest(stream, 'sha256').hexdigest()}  {name}\n")
    return dict(files=len(lines), sha256=sha256("".join(lines).encode()).hexdigest())


def summary(data, **more):
    return dict(bytes=len(data), packageSha256=sha256(data).hexdigest(), **more)


# Terrain

def merge_sheets(folder, target, step, epsg):
    """Average 1 km sheets of one-metre cells into a single coarser raster."""
    sheets = {}
    for path in sorted(folder.glob("*.tif")):
        if path.stat().st_size:
            sheets[tuple(map(int, path.stem.split("_")))] = path
    west, south = (min(k[i] for k in sheets) for i in (0, 1))
    east, north = (max(k[i] for k in sheets) + 1 for i in (0, 1))
    cells = 1000 // step
    merged = np.full(((north - south) * cells, (east - west) * cells), -9999, np.float32)

    def average(item):
        (e, n), path = item
        data = np.ma.masked_all((1000, 1000), np.float64)
        with rasterio.open(path) as src:
            # Sheets on the border are cropped to the metres that hold data.
            left, top = src.bounds.left - e * 1000, (n + 1) * 1000 - src.bounds.top
            row, col = int(top), int(left)
            if (src.crs.to_epsg() != epsg or src.res != (1, 1) or (row, col) != (top, left)
                    or not 0 <= row <= 1000 - src.height or not 0 <= col <= 1000 - src.width):
                raise ValueError("Unexpected terrain sheet " + path.name)
            data[row:row+src.height, col:col+src.width] = src.read(1, masked=True)
        blocks = data.reshape(cells, step, cells, step)
        # A cell with a missing sample stays empty, so nothing is extrapolated.
        full = blocks.count(axis=(1, 3)) == step * step
        return e, n, np.where(full, blocks.mean(axis=(1, 3)).filled(-9999), -9999)

    with ThreadPoolExecutor(8) as pool:
        for e, n, mean in pool.map(average, sheets.items()):
            row, col = (north - n - 1) * cells, (e - west) * cells
            merged[row:row+cells, col:col+cells] = mean
    with rasterio.open(target, "w", driver="GTiff", count=1, dtype="float32", nodata=-9999,
                       height=merged.shape[0], width=merged.shape[1], crs=f"EPSG:{epsg}",
                       transform=from_origin(west * 1000, north * 1000, step, step),
                       compress="deflate", tiled=True) as out:
        out.write(merged, 1)


def terrain(spec, raw, out):
    for merge in spec.get("merge", []):
        if not (raw / merge["file"]).exists():
            merge_sheets(raw / merge["folder"], raw / merge["file"], merge["step"], merge["epsg"])
    return import_area.build(spec["terrain"], raw, out)


def surface(area, folder, step):
    """Heights in metres of one stored grid, south first."""
    grid = next(g for g in area["grids"] if g["step"] == step)
    levels = np.fromfile(folder / grid["file"], "<i2").reshape(grid["ny"], grid["nx"])
    return grid, levels / 10 + area.get("heightOffset", 0)


# Mapped buildings and roads

def ways(spec, raw):
    source = spec["sources"]["map"]
    response = json.loads((raw / spec["osm"]["file"]).read_bytes())
    elements = response.get("elements")
    if (response.get("version") != 0.6 or "remark" in response or not elements
            or source["license"] != "ODbL 1.0" or source["notice"] != response["osm3s"]["copyright"]
            or f'[date:"{source["version"]}"]' not in unquote(spec["osm"]["url"])):
        raise ValueError("Unexpected or incomplete map extract")
    return elements


def outline(way, origin, bounds, counts):
    """The footprint on the centimetre grid that also carries a roof."""
    nodes, geometry = way["nodes"], way["geometry"]
    if len(nodes) < 4 or nodes[0] != nodes[-1] or len(nodes) != len(geometry):
        counts["invalid"] += 1
        return None
    ring = [(p["lon"], p["lat"]) for p in geometry]
    for grid in (1, 5):
        # Very short edges can collapse a roof ridge. A coarser grid heals most.
        trial = dict(counts)
        rings = import_buildings.footprint([ring], origin, bounds, trial, grid_cm=grid)
        if rings is None and trial["invalid"] == counts["invalid"]:
            counts.update(trial)
            return None
        if rings is None or len(rings[0]) > 90:
            continue
        rings = [[tuple(p) for p in r] for r in rings]
        try:
            roof(rings)
        except (ValueError, RuntimeError, IndexError, ZeroDivisionError, AssertionError):
            continue
        return rings
    counts["invalid"] += 1
    return None


def buildings(spec, elements):
    select = spec["buildings"]
    origin = spec["origin"]
    bounds = box(*select["extent"])
    near = [tuple(p) for p in spec["focus"]]
    counts = dict(features=0, outside=0, boundary=0, invalid=0, buildings=0, holes=0, vertices=0)
    items = []
    for way in elements:
        tags = way["tags"]
        if "building" not in tags or tags["building"] in NOT_HOUSES:
            continue
        counts["features"] += 1
        rings = outline(way, origin, bounds, counts)
        if rings is None:
            continue
        shape = Polygon(rings[0])
        x, y = shape.centroid.coords[0]
        distance = min(math.dist((x, y), p) for p in near)
        # Sheds and small annexes only matter where a pilot sees them.
        if shape.area < next(area for limit, area in select["smallest"] if distance < limit):
            counts["outside"] += 1
            continue
        items.append((shape, dict(id=f"osm-{way['id']}-1", rings=rings)))
    # Two volumes in the same place flicker. Keep the larger one.
    items.sort(key=lambda item: (-item[0].area, item[1]["id"]))
    tree = STRtree([shape for shape, _ in items])
    kept = []
    dropped = set()
    for i, (shape, item) in enumerate(items):
        if i in dropped:
            counts["invalid"] += 1
            continue
        for j in tree.query(shape, predicate="intersects"):
            other = items[j][0]
            if j > i and shape.intersection(other).area > 0.1 * other.area:
                dropped.add(int(j))
        kept.append(item)
    if len({item["id"] for item in kept}) != len(kept):
        raise ValueError("Duplicate building")
    kept.sort(key=lambda item: item["id"])
    counts.update(buildings=len(kept), vertices=sum(len(b["rings"][0]) for b in kept))
    layer = dict(area=spec["area"], origin=origin, coverage=spec["coverage"],
                 source=spec["sources"]["map"])
    return dict(schema=1, **layer, counts=counts,
                displayOmissions=dict(flight=[], water=[]), buildings=kept)


def roads(spec, elements):
    lines = [w for w in elements if w["tags"].get("highway") in import_roads.STYLES
             and (len(w["geometry"]) == len(w["nodes"]) >= 2)]
    layer = dict(area=spec["area"], origin=spec["origin"], coverage=spec["roads"]["extent"],
                 source=spec["sources"]["map"])
    result = import_roads.convert(layer, lines, trails=spec["roads"]["trails"])
    return dict(result, coverage=spec["coverage"])


def controls(layer, key, elements):
    """Three source vertices, spread over the layer, for the game's projection check."""
    points = {w["id"]: w["geometry"] for w in elements}
    origin = layer["origin"]
    checks = []
    for item in layer[key][:: max(1, len(layer[key]) // 40)]:
        x, y = item["rings"][0][0] if key == "buildings" else item["points"][0]
        for p in points[int(item["id"].split("-")[1])]:
            u, v = import_roads.project(p, origin)
            if math.hypot(u - x, v - y) < 0.0071:
                checks.append(dict(id=item["id"], lat=p["lat"], lon=p["lon"]))
                break
    checks = [checks[0], checks[len(checks) // 2], checks[-1]]
    verify = import_buildings if key == "buildings" else import_roads
    verify.verify_positions(layer, checks)
    return checks


def surveyed_eaves(folder):
    """Ground outline and eaves height of each volume in the CityGML sheets."""
    numbers = re.compile(r"<gml:posList[^>]*>([^<]+)<")
    part = re.compile(r"<bldg:(Ground|Roof)Surface\b(.*?)</bldg:\1Surface>", re.S)
    for path in sorted(folder.glob("*.gml")):
        if not path.stat().st_size:
            continue
        text = path.read_text(encoding="utf-8")
        for volume in re.split(r"<bldg:Building(?:Part)?\s", text)[1:]:
            grounds, roofs = [], []
            for kind, body in part.findall(volume):
                for values in numbers.findall(body):
                    points = np.array(values.split(), float).reshape(-1, 3)
                    (grounds if kind == "Ground" else roofs).append(points)
            if not grounds or not roofs:
                continue
            base = max(grounds, key=lambda p: Polygon(p[:, :2]).area)
            plan = Polygon(base[:, :2])
            # The lowest edge of the largest roof plane carries the gutter.
            cover = max(roofs, key=lambda p: Polygon(p[:, :2]).area)
            height = cover[:, 2].min() - base[:, 2].min()
            if plan.is_valid and plan.area > 4 and 1.8 <= height <= 65:
                yield plan, float(height)


def profiles(spec, raw, layer):
    survey = list(surveyed_eaves(raw / spec["profiles"]["folder"]))
    tree = STRtree([plan for plan, _ in survey])
    project = projection(spec["origin"], spec["profiles"]["epsg"])
    rows = []
    for building in layer["buildings"]:
        plan = Polygon(np.column_stack(project(*np.array(building["rings"][0]).T)))
        shares = [(plan.intersection(survey[i][0]).area, survey[i][1])
                  for i in tree.query(plan, predicate="intersects")]
        # Both surveys outline the same walls. A mere touching neighbour is no match.
        if shares and sum(a for a, _ in shares) > 0.5 * plan.area:
            rows.append([building["id"], round(max(shares)[1] * 100)])
    return rows, len(survey)


# Trees

def canopy(spec, raw, area, folder, houses):
    west, south, east, north = spec["coverage"]
    shape = ((north - south) // 2, (east - west) // 2)
    transform = Affine(2, 0, west, 0, 2, south)
    height = np.full(shape, 255, np.uint8)
    for name in spec["canopy"]["files"]:
        with rasterio.open(raw / name) as src:
            if src.shape != shape or src.transform != transform:
                raise ValueError("Misaligned canopy")
            data = src.read(1)
        np.copyto(height, data, where=height == 255)
    known = height != 255
    if known.mean() < .995:
        raise ValueError("Incomplete canopy")
    height[(height >= 45) | (height < 3)] = 0
    # The estimate also reacts to roofs. The mapped outlines are more reliable.
    walls = rasterize(((Polygon(b["rings"][0]).buffer(1.5), 1) for b in houses),
                      out_shape=shape, transform=transform, all_touched=True)
    height[walls == 1] = 0
    grid, levels = surface(area, folder, 30)
    rows = (2 * np.arange(shape[0]) + 1 + south - grid["y"] + 15) // 30
    cols = (2 * np.arange(shape[1]) + 1 + west - grid["x"] + 15) // 30
    limit = spec["canopy"]["treeLine"]
    for j in range(0, shape[0], 256):
        height[j:j+256][levels[np.ix_(rows[j:j+256], cols)] > limit] = 0
    # A byte cannot hold -1: it would wrap to trees of 255 metres.
    return np.where(known, height.astype(np.float32), np.float32(-1))


KINDS = ("wood", "fir", "olive", "vine")


def pack_vegetation(layer):
    """VEG2: columns of whole metres instead of one JSON object per tree."""
    origin, coverage = layer["origin"], layer["coverage"]
    header = encode(dict(area=layer["area"], origin=origin, coverage=coverage))
    header += b" " * (-(len(header) + 8) % 4)
    data = bytearray(b"VEG2" + pack("<I", len(header)) + header)

    def rings(polygon):
        yield len(polygon)
        for ring in polygon:
            yield len(ring)

    parcels = layer["parcels"]
    polygons = layer["boundary"] + [p["rings"] for p in parcels]
    sizes = np.array([n for polygon in polygons for n in rings(polygon)], "<u4")
    points = np.array([p for polygon in polygons for ring in polygon for p in ring], float)
    trees = layer["trees"]
    data += pack("<IIII", len(layer["boundary"]), len(parcels), len(sizes), len(trees))
    data += sizes.tobytes()
    for values in (points, np.array([t["point"] for t in trees], float)):
        whole = np.rint(values)
        if not np.array_equal(whole, values) or abs(whole).max() > 32767:
            raise ValueError("Vegetation is not on the metre grid")
        data += whole.astype("<i2").tobytes()
    data += np.array([round(t["height"] * 5) for t in trees], "u1").tobytes()
    data += bytes(KINDS.index(p["kind"]) for p in parcels)
    return bytes(data)


# Aerial images

def composite(providers, raw, key):
    """The first provider wins where it has data, the next one fills the rest."""
    result = None
    for provider in providers:
        path = raw / provider["id"] / "{}/{}/{}.tile".format(*key)
        data = path.read_bytes() if path.exists() else b""
        if not data:
            continue
        image = import_ortho.tile(data)
        gain = provider.get("gain")
        if gain:
            pixels = np.asarray(image).astype(np.float32)
            pixels[:, :, :3] = pixels[:, :, :3] * gain[0] + gain[1]
            image = Image.fromarray(pixels.round().clip(0, 255).astype(np.uint8))
        result = image if result is None else Image.alpha_composite(image, result)
        if result.getchannel("A").getextrema()[0] == 255:
            return result
    raise ValueError(f"No complete image for tile {key}")


def picture(origin, layer, providers, raw):
    u, v = import_ortho.axes(origin, layer)
    left, top, right, bottom = import_ortho.bounds(u, v)
    image = np.empty(((bottom - top + 1) * 256, (right - left + 1) * 256, 4), np.uint8)
    for y in range(top, bottom + 1):
        for x in range(left, right + 1):
            i, j = (x - left) * 256, (y - top) * 256
            image[j:j+256, i:i+256] = np.asarray(composite(providers, raw, (layer["z"], y, x)))
    return import_ortho.resample(image, u - 256 * left, v - 256 * top,
                                 1 / 30 if layer.get("tile") else .05)


def ramp(value, start, end):
    t = np.clip((value - start) / (end - start), 0, 1)
    return t * t * (3 - 2 * t)


def heights(ground, layer):
    """Terrain height of every pixel, bilinear between the 30 m samples."""
    grid, levels = ground
    west, south, *_ = layer["coverage"]
    x = (west + (np.arange(layer["width"]) + .5) * layer["step"] - grid["x"]) / grid["step"]
    y = (south + (np.arange(layer["height"]) + .5) * layer["step"] - grid["y"]) / grid["step"]
    x, y = x.clip(0, grid["nx"] - 1.001), y.clip(0, grid["ny"] - 1.001)
    i, j = x.astype(int), y.astype(int)
    dx, dy = x - i, (y - j)[:, None]
    rows = levels[:, i] * (1 - dx) + levels[:, i + 1] * dx
    return rows[j] * (1 - dy) + rows[j + 1] * dy


def melt(pixels, summer, height, step, mosaic):
    """Replace late snow and brown spring grass on the mountains.

    The colour comes from a satellite mosaic of the whole summer. The flight
    keeps contributing its fine relief wherever it does not show snow.
    """
    rgb = pixels[:, :, :3].astype(np.float32)

    def blur(field, metres):
        return gaussian_filter(field, metres / step, truncate=2)

    white = ramp(rgb.min(axis=2), *mosaic["snow"])
    snow = np.clip(1.8 * blur(white, 5), 0, 1)
    green, bare = rgb[:, :, 1], 1 - snow
    mean = blur(green * bare, 14) / np.maximum(blur(bare, 14), .02)
    detail = np.clip(green / np.maximum(mean, 1), .5, 1.5)
    detail = 1 + (detail - 1) * bare
    # The mosaic has deep, saturated colours. Bring it to the tone of a flight.
    colour = summer[:, :, :3].astype(np.float32)
    grey = (colour @ np.float32((.26, .64, .10)))[:, :, None]
    target = grey + (colour - grey) * mosaic["saturation"]
    target = (target * np.float32(mosaic["gain"]) + np.float32(mosaic["offset"])) * detail[:, :, None]
    weight = np.maximum(ramp(height, *mosaic["above"]),
                        snow * ramp(height, *mosaic["snowAbove"]))[:, :, None]
    pixels[:, :, :3] = (rgb + (target - rgb) * weight).round().clip(0, 255).astype(np.uint8)


def photo(job):
    origin, layer, providers, raw, mosaic, ground = job
    pixels = picture(origin, layer, providers, raw)
    if mosaic:
        summer = picture(origin, dict(layer, z=mosaic["z"]), [{"id": mosaic["id"]}], raw)
        melt(pixels, summer, heights(ground, layer), layer["step"], mosaic)
    import_ortho.reduce_shadows(pixels, layer["step"])
    stream = BytesIO()
    Image.fromarray(pixels).save(stream, "WEBP", quality=layer["quality"],
                                 alpha_quality=100, method=6)
    return stream.getvalue()


def orthophotos(spec, raw, ground, workers):
    origin, layers = spec["origin"], spec["layers"]
    mosaic = spec.get("summer")
    used = [f"{p['id']}/{z}/{y}/{x}.tile" for p in spec["providers"]
            for z, y, x in tile_keys(origin, layers)
            if (raw / p["id"] / f"{z}/{y}/{x}.tile").exists()]
    if mosaic:
        used += [f"{mosaic['id']}/{z}/{y}/{x}.tile" for z, y, x in
                 tile_keys(origin, [dict(layer, z=mosaic["z"]) for layer in layers])]
    jobs = [(origin, layer, spec["providers"], raw, mosaic, ground) for layer in layers]
    with ProcessPoolExecutor(workers) as pool:
        images = list(pool.map(photo, jobs))
    package = bytearray()
    table = []
    for layer, image in zip(layers, images):
        kept = {k: v for k, v in layer.items() if k in
                ("name", "coverage", "width", "height", "step", "tile")}
        table.append(dict(**kept, offset=len(package), bytes=len(image)))
        package += image
    return bytes(package), table, pin(raw, used)


# Package

def derive(spec, raw, out, parts, workers):
    """Write the changed files to out and return their manifest entries."""
    result = {}
    if "terrain" in parts:
        terrain(spec, raw, out)
        names = [tile["file"] for tile in spec["terrain"]["tiles"]]
        area = json.loads((out / "area.json").read_text(encoding="utf-8"))
        result["terrain"] = dict(inputs=pin(raw, names), files={
            g["file"]: sha256((out / g["file"]).read_bytes()).hexdigest() for g in area["grids"]})
    area = json.loads((out / "area.json").read_text(encoding="utf-8"))
    if "map" in parts:
        elements = ways(spec, raw)
        houses, lines = buildings(spec, elements), roads(spec, elements)
        for name, layer in (("buildings", houses), ("roads", lines)):
            data = encode(layer)
            layer = json.loads(data)
            (out / (name + ".bin")).write_bytes(data)
            result[name] = summary(data, expected=layer["counts"], checks=controls(layer, name, elements))
        result["buildings"].update(displayOmissions=houses["displayOmissions"],
                                   inputs=pin(raw, [spec["osm"]["file"]]))
        layer = json.loads((out / "buildings.bin").read_bytes())
        data, stats = generate(layer)
        (out / "roofs.bin").write_bytes(data)
        result["roofs"] = summary(data, expected=stats)
        if "profiles" in spec:
            rows, volumes = profiles(spec, raw, layer)
            data = encode(dict(schema=1, area=spec["area"], source=spec["sources"]["profiles"],
                               buildingsSha256=result["buildings"]["packageSha256"], eavesCm=rows))
            (out / "profiles.bin").write_bytes(data)
            folder = spec["profiles"]["folder"]
            result["profiles"] = summary(data, expected=dict(profiles=len(rows), volumes=volumes),
                                         inputs=pin(raw, [f"{folder}/{p.name}" for p in
                                                          (raw / folder).glob("*.gml")]))
    if "trees" in parts:
        houses = json.loads((out / "buildings.bin").read_bytes())["buildings"]
        height = canopy(spec, raw, area, out, houses)
        config = {k: spec[k] for k in ("area", "origin", "coverage")}
        layer = vegetation(dict(**config, source=spec["sources"]["canopy"],
                                stand=spec["canopy"]["stand"],
                                launch=spec["terrain"]["area"]["scenarios"]["flight"]["at"]), height)
        data = pack_vegetation(layer)
        (out / "vegetation.bin").write_bytes(data)
        result["vegetation"] = summary(
            data, expected=dict(trees=len(layer["trees"]), parcels=len(layer["parcels"])),
            inputs=pin(raw, spec["canopy"]["files"]))
    if "photos" in parts:
        data, layers, inputs = orthophotos(spec, raw, surface(area, out, 30), workers)
        (out / "ortho.bin").write_bytes(data)
        result["ortho"] = summary(data, layers=layers, inputs=inputs)
    return result


def check(spec):
    for source in spec["sources"].values():
        if not all(source.get(k) for k in ("title", "license", "licenseText", "url", "version")):
            raise ValueError("Require the reviewed licence and provenance")
    west, south, east, north = spec["coverage"]
    grid = next(g for g in spec["terrain"]["grids"] if g[-1] == 30)
    if grid[:4] != [west, south, east, north] or spec["terrain"]["area"]["origin"] != spec["origin"]:
        raise ValueError("Coverage does not match the terrain")


PARTS = ("terrain", "map", "trees", "photos")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sources", type=Path)
    parser.add_argument("raw", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("parts", nargs="*", default=PARTS)
    parser.add_argument("--update", action="store_true")
    parser.add_argument("--workers", type=int, default=6)
    args = parser.parse_args()
    spec = json.loads(args.sources.read_text(encoding="utf-8"))
    check(spec)
    path = args.sources.with_name(spec["area"] + ".json")
    old = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    args.output.mkdir(exist_ok=True, parents=True)
    # Stage everything, so a failed check leaves the installed package alone.
    with TemporaryDirectory(dir=args.output.parent) as folder:
        stage = Path(folder)
        for file in args.output.iterdir():
            if file.name != "ortho.bin":
                (stage / file.name).write_bytes(file.read_bytes())
        result = derive(spec, args.raw, stage, args.parts, args.workers)
        changed = [k for k, v in result.items() if old.get(k) != v]
        if changed and not args.update:
            raise ValueError("Differs from the reviewed manifest: " + ", ".join(changed))
        for file in stage.iterdir():
            file.replace(args.output / file.name)
    if args.update:
        manifest = dict(area=spec["area"], origin=spec["origin"], coverage=spec["coverage"],
                        sources=spec["sources"], **{k: v for k, v in {**old, **result}.items()
                        if k not in ("area", "origin", "coverage", "sources")})
        path.write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n",
                        encoding="utf-8", newline="\n")
    for key, value in result.items():
        print(key, {k: v for k, v in value.items() if k not in ("layers", "checks")}, flush=True)


if __name__ == "__main__":
    main()
