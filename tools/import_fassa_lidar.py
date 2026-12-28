"""Build Fassatal display layers from local LiDAR, satellite canopy and OSM outlines."""

import argparse
from hashlib import sha256
import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from pyproj import Transformer
from rasterio.features import shapes
from rasterio.transform import Affine
from scipy import ndimage as nd
from shapely import Polygon, contains_xy, coverage_is_valid, coverage_simplify
from shapely.geometry import shape

from generate_roofs import generate, roof
from import_roads import encode
from fassa_mosaic import regional_canopy, south_tyrol_profiles


def projection(origin, epsg):
    to_grid = Transformer.from_crs(4326, epsg, always_xy=True)
    metre = 180 / (math.pi * 6371000)
    east = metre / math.cos(math.radians(origin["lat"]))

    def project(x, y):
        return to_grid.transform(origin["lon"] + x * east, origin["lat"] + y * metre)
    return project


def grid(payload, x, y):
    """PAT uses a south-west cell centre but writes the northern row first."""
    *lines, data = payload.split(b"\n", 6)
    header = {line.split()[0].lower(): float(line.split()[1]) for line in lines}
    if header != {b"ncols": 1000, b"nrows": 1000, b"xllcenter": x + .25,
                  b"yllcenter": y + .25, b"cellsize": .5, b"nodata_value": -9999}:
        raise ValueError(f"Unexpected LiDAR grid at {x}, {y}")
    cells = np.fromstring(data, dtype=np.float32, sep=" ").reshape(1000, 1000)
    if not np.isfinite(cells).all():
        raise ValueError("Invalid LiDAR sample")
    return cells[::-1]


def canopy_tile(terrain, buildings, first):
    # Reject roof returns and isolated spikes. The fourth highest of 16
    # returns retains narrow conifer tops without relying on a single pulse.
    valid = (terrain > 0) & (buildings > 0) & (first > 0)
    height = first - terrain
    # Keep the game's upper tree line. Lift pylons and steep rock edges
    # also produce positive first returns on the open launch ridge.
    valid_tree = (valid & (terrain < 2180) & (buildings - terrain < 1.5)
                  & (height >= 2.5) & (height < 42))
    trees = np.where(valid_tree, height, 0)
    def blocks(a):
        return a.reshape(250, 4, 250, 4).transpose(0, 2, 1, 3).reshape(250, 250, 16)
    crown = np.partition(blocks(trees), 12, axis=-1)[..., 12]
    crown[~blocks(valid).any(axis=-1)] = -1
    return crown


def sample_sites(houses, project, cells):
    """Bucket half-metre samples by tile, keeping a single grid across tile seams."""
    sites = {}
    for house in houses:
        polygon = Polygon(house["rings"][0])
        x0, y0, x1, y1 = polygon.bounds
        x, y = np.meshgrid(np.arange(x0 + .25, x1, .5), np.arange(y0 + .25, y1, .5))
        inside = contains_xy(polygon, x, y)
        x, y = x[inside], y[inside]
        e, n = project(x, y)
        for west in np.unique(e // 500 * 500):
            for south in np.unique(n // 500 * 500):
                if (west, south) not in cells:
                    continue
                keep = (e >= west) & (e < west + 500) & (n >= south) & (n < south + 500)
                if keep.any():
                    col = ((e[keep] - west) * 2).astype(int)
                    row = ((n[keep] - south) * 2).astype(int)
                    sites.setdefault((west, south), []).append((house["id"], x[keep], y[keep], row, col))
    return sites


def survey(config, raw, houses):
    spec = config["raw"]
    project = projection(config["origin"], spec["epsg"])
    cells = [(x*100, y*100) for x, row, last in spec["strips"] for y in range(row, last+1, 5)]
    if cells != sorted(set(cells)):
        raise ValueError("Unordered or duplicate PAT sheets")
    sites = sample_sites(houses, project, set(cells))
    # Outside Trentino only the regional mosaic applies. Index 0 holds
    # unknown heights, distinct from a surveyed clearing at zero metres.
    west, south = np.min(cells, axis=0)
    east, north = np.max(cells, axis=0)
    index = np.zeros(((north-south)//500+1, (east-west)//500+1), dtype=np.int32)
    cover = np.full((len(cells)+1, 250, 250), -1, dtype=np.float32)
    digest = sha256()
    observed = {}
    for k, (x, y) in enumerate(cells, 1):
        layers = []
        for name in ("DTM", "DBM", "DSMFirst"):
            file = f"5h{x//100}{y//100}_{name}.asc"
            payload = (raw / "pat" / file).read_bytes()
            digest.update(payload)
            layers.append(grid(payload, x, y))
        ground, roofs, first = layers
        index[(y-south)//500, (x-west)//500] = k
        cover[k] = canopy_tile(ground, roofs, first)
        for key, u, v, row, col in sites.pop((x, y), []):
            observed.setdefault(key, []).append(np.array([u, v, ground[row, col], roofs[row, col]]))
    if sites or digest.hexdigest() != spec["sha256"]:
        raise ValueError("Unexpected PAT coverage or source checksum")
    return {k: np.hstack(v) for k, v in observed.items()}, (index, cover, west, south)


def eaves(samples):
    # A low roof quantile avoids ridges, chimneys and much of the edge noise.
    # Require support across the footprint, including on newer OSM outlines.
    _, _, ground, roof_z = samples
    keep = (ground > 0) & (roof_z > ground + 1.8) & (roof_z < ground + 65)
    if keep.sum() < max(12, ground.size * .42):
        return None
    base = round(float(np.percentile(ground[keep], 10)) * 100)
    top = round(float(np.percentile(roof_z[keep], 20)) * 100)
    if not 180 <= top - base <= 6500:
        return None
    return base, top - base


def divisions(ring):
    # A rectangular block may have a lower annex with no corner at the
    # party wall. A tenth of a centimetre edge gives exact millimetre joins.
    if len(ring) == 4:
        def point(a, b, tenth):
            return [round((u * (10-tenth) + v * tenth) / 10, 3) for u, v in zip(a, b)]
        for order in (ring, ring[1:] + ring[:1]):
            a, b, c, d = order
            for t in range(2, 9):
                p, q = point(a, b, t), point(d, c, t)
                if min(math.dist(a, p), math.dist(b, p), math.dist(c, q), math.dist(d, q)) >= 4:
                    yield [[a, p, q, d], [p, b, c, q]], p, q
        return
    for i in range(len(ring)):
        for j in range(i + 3, min(len(ring), i + len(ring) - 2)):
            sides = [ring[i:j+1], ring[j:] + ring[:i+1]]
            if all(Polygon(r).is_valid and Polygon(r).exterior.is_ccw
                   and Polygon(ring).covers(Polygon(r)) for r in sides):
                yield sides, ring[i], ring[j]


def split_wings(ring, samples):
    """Only divide at a sustained step, never along a continuous roof slope."""
    if len(ring) < 4 or Polygon(ring).area < 100:
        return
    x, y, ground, surface = samples
    support = (surface > ground + 1.8) & (surface < ground + 65) & (ground > 0)
    if np.ptp(surface[support]) < 2.8:
        return
    best, score = None, 0
    for sides, p, q in divisions(ring):
        length = math.dist(p, q)
        distance = ((x-p[0])*(q[1]-p[1]) - (y-p[1])*(q[0]-p[0])) / length
        along = ((x-p[0])*(q[0]-p[0]) + (y-p[1])*(q[1]-p[1])) / length
        cut = support & (along > .5) & (along < length-.5)
        flank = [surface[cut & (distance * sign > .4) & (distance * sign < 2.4)]
                 for sign in (-1, 1)]
        if min(map(len, flank)) < 10:
            continue
        step = abs(np.median(flank[0]) - np.median(flank[1]))
        if step < 2.4:
            continue
        a, b = map(Polygon, sides)
        if (min(a.area, b.area) < 26
                or min(a.area / a.minimum_rotated_rectangle.area,
                       b.area / b.minimum_rotated_rectangle.area) < .7):
            continue
        left = contains_xy(a, x, y)
        pair = [eaves(samples[:, mask]) for mask in (left, ~left)]
        if None in pair:
            continue
        z1, z2 = (surface[mask & support] for mask in (left, ~left))
        if np.median(z1) < np.median(z2):
            z1, z2 = z2, z1
        gap = np.percentile(z1, 20) - np.percentile(z2, 80)
        if gap < 1.5 or abs(sum(pair[0]) - sum(pair[1])) < 280:
            continue
        merit = gap * step * min(a.area, b.area) / length
        if merit <= score:
            continue
        try:
            for side in sides:
                roof([side])
        except (ValueError, RuntimeError):
            continue
        score = merit
        best = list(zip(sides, pair))
    return best


def volumes(houses, observed):
    profiles, parts = [], []
    for house in sorted(houses, key=lambda h: h["id"]):
        key = house["id"]
        samples = observed.get(key)
        measure = eaves(samples) if samples is not None else None
        if not measure:
            continue
        _, height = measure
        wings = split_wings(house["rings"][0], samples)
        if wings:
            base = min(m[0] for _, m in wings)
            # Match the renderer's lower area-weighted median of two parts.
            _, (_, height) = max(wings, key=lambda w: (Polygon(w[0]).area, -w[1][1]))
            for side, (low, rise) in wings:
                parts.append(dict(parent=key, id=f"vol-{len(parts)+1}-1",
                                  rings=[side], heightCm=rise, baseCm=low-base))
        profiles.append([key, height])
    return profiles, parts


def local_canopy(config, sheets, result):
    project = projection(config["origin"], config["raw"]["epsg"])
    west, south, east, north = config["coverage"]
    index, cover, x0, y0 = sheets
    x1, y1 = x0+500*index.shape[1], y0+500*index.shape[0]
    for row in range(0, len(result), 64):
        block = result[row:row+64]
        u, v = np.meshgrid(np.arange(west+1, east, 2), south+1+2*(row+np.arange(len(block))))
        x, y = project(u, v)
        valid = (x >= x0) & (y >= y0) & (x < x1) & (y < y1)
        i = ((x[valid]-x0)/2).astype(int)
        j = ((y[valid]-y0)/2).astype(int)
        pat = cover[index[j//250, i//250], j % 250, i % 250]
        block[valid] = np.where(pat >= 0, pat, block[valid])
    return result


def outlines(mask, west, south, minimum_area):
    # Work in the same south-first coordinates as the imagery and game.
    transform = Affine(2, 0, west, 0, 2, south)
    polygons = []
    for record, _ in shapes(mask.astype(np.uint8), mask=mask, transform=transform):
        polygon = shape(record)
        # Repairing an outline takes hours if it holds thousands of clearings.
        if len(polygon.interiors) < 5000 or not polygon.is_valid:
            polygon = polygon.buffer(0)
        for part in getattr(polygon, "geoms", [polygon]):
            if part.area >= minimum_area:
                polygons.append(part)
    # Simplify the complete coverage together. An individual simplification
    # can close a narrow run or overlap a stand inside a clearing.
    simplified = coverage_simplify(polygons, 2.5)
    if not coverage_is_valid(simplified):
        raise ValueError("Invalid stand coverage")
    for part in simplified:
        yield [list(line.coords)[:-1] for line in (part.exterior, *part.interiors)]


def vegetation(config, height):
    west, south, *_ = config["coverage"]
    east, north = config.get("launch", (210, 2280))
    boundary = list(outlines(height >= 0, west, south, 0))
    forest = np.empty(height.shape, dtype=bool)
    trees = []
    # Overlap strips by more than the combined filter radii. Keep only the
    # central rows, so no artificial forest edge or duplicate root is emitted.
    for start in range(0, len(height), 256):
        end = min(start + 256, len(height))
        first = max(0, start - 16)
        band = height[first:end+16]
        take = slice(start-first, end-first)
        stand = nd.uniform_filter((band > 4).astype(np.float32), size=7) > .43
        forest[start:end] = nd.binary_closing(stand, iterations=2)[take] & (band[take] >= 0)
        smooth = nd.gaussian_filter(np.maximum(band, 0), .75)
        candidates = (band[take] >= 4) & (smooth[take] > .49 * band[take])
        # Integer canopy maps can leave a flat top even after smoothing.
        # Prefer the first cell on a tie. Over a 15-cell window the offset
        # stays below the float32 spacing of any eligible height.
        rank = smooth.astype(np.float64)
        rank -= np.arange(rank.shape[1]) * 1e-14
        rank -= np.arange(len(rank))[:, None] * (rank.shape[1] * 1e-14)
        for near, far, size in [(0, 1150, 7), (1150, 2350, 11), (2350, np.inf, 15)]:
            row, col = np.where(candidates & (rank[take] == nd.maximum_filter(rank, size=size)[take]))
            row += start
            x, y = west + 1 + 2 * col, south + 1 + 2 * row
            distance = np.minimum(np.hypot(x, y), np.hypot(x - east, y - north))
            for i in np.flatnonzero((distance >= near) & (distance < far)):
                trees.append(dict(id=f"crown-{len(trees)+1}", point=[int(x[i]), int(y[i])],
                                  height=round(float(height[row[i], col[i]]), 1)))
    parcels = [dict(id=f"stand-{i}", kind=config.get("stand", "fir"), rings=rings)
               for i, rings in enumerate(outlines(forest, west, south, 240))]
    header = {k: config[k] for k in ("area", "origin", "coverage", "source")}
    if "canopy" in config:
        header.update(southTyrol=config["southTyrol"], canopy=config["canopy"])
    return dict(schema=1, **header, boundary=boundary, parcels=parcels, trees=trees)


def derive(config, raw, area):
    buildings = (area / "buildings.bin").read_bytes()
    if sha256(buildings).hexdigest() != config["buildingsSha256"]:
        raise ValueError("Unexpected OSM footprints")
    layer = json.loads(buildings)
    if (layer["area"] != config["area"] or layer["origin"] != config["origin"]
            or layer["coverage"] != config["coverage"]
            or config["source"]["license"] != "CC BY 4.0"):
        raise ValueError("Unexpected area or source")
    regional = regional_canopy(config, raw, area)
    observed, cover = survey(config, raw, layer["buildings"])
    trento, parts = volumes(layer["buildings"], observed)
    del observed
    profiles = [[key, cm, "PAT"] for key, cm in trento]
    primary = dict(trento)
    remaining = [h for h in layer["buildings"] if h["id"] not in primary]
    secondary = south_tyrol_profiles(config, raw, remaining,
                                     projection(config["origin"], config["raw"]["epsg"]))
    profiles.extend([key, cm, "BZ"] for key, cm in sorted(secondary.items()))
    header = {key: config[key] for key in ("area", "source", "buildingsSha256")}
    profiles_data = encode(dict(schema=1, **header, southTyrol=config["southTyrol"], eavesCm=profiles))
    units = dict(schema=1, **header, profilesSha256=sha256(profiles_data).hexdigest(), parts=parts)
    local_canopy(config, cover, regional)
    del cover
    veg = vegetation(config, regional)
    del regional
    roofs, roof_stats = generate(layer)
    part_roofs, unit_stats = generate(units)
    packages = {"profiles": profiles_data, "parts": encode(units), "roofs": roofs,
                "part-roofs": part_roofs, "vegetation": encode(veg)}
    expected = {
        "profiles": dict(profiles=len(profiles), pat=len(primary), bz=len(secondary)),
        "parts": dict(parts=len(parts), buildings=len({p["parent"] for p in parts}), holes=0,
                      vertices=sum(len(p["rings"][0]) for p in parts),
                      maxBaseCm=max(p["baseCm"] for p in parts)),
        "roofs": roof_stats, "part-roofs": unit_stats,
        "vegetation": dict(trees=len(veg["trees"]), parcels=len(veg["parcels"])),
    }
    summary = {k: dict(bytes=len(data), packageSha256=sha256(data).hexdigest(), expected=expected[k])
               for k, data in packages.items()}
    matched = primary.keys() | secondary.keys()
    unmatched = sorted(b["id"] for b in layer["buildings"] if b["id"] not in matched)
    summary["profiles"]["excluded"] = dict(underground=[], missing=unmatched)
    summary["profiles"]["checks"] = [dict(id=key, cm=cm) for key, cm, _ in
                                     (profiles[0], profiles[len(profiles)//2], profiles[-1])]
    summary["parts"]["profilesSha256"] = units["profilesSha256"]
    summary["parts"]["checks"] = [{k: p[k] for k in ("parent", "id", "heightCm", "baseCm")}
                                  for p in (parts[0], parts[-1])]
    summary["roofs"]["sourceSha256"] = header["buildingsSha256"]
    summary["part-roofs"]["sourceSha256"] = summary["parts"]["packageSha256"]
    return packages, summary


def build(config, raw, area, output):
    packages, summary = derive(config, raw, area)
    if summary != config["layers"]:
        raise ValueError(f"Unreviewed LiDAR result: {summary}")
    output.mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory(dir=output) as tmp:
        for name, data in packages.items():
            (Path(tmp) / (name + ".bin")).write_bytes(data)
        for path in Path(tmp).iterdir():
            path.replace(output / path.name)
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("config", "raw", "area", "output"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    build(json.loads(args.config.read_text(encoding="utf-8")), args.raw, args.area, args.output)
