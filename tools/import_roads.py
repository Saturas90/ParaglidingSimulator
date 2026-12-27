"""Build the standalone ODbL road layer from a local Overpass 'out geom' response."""

import argparse
from hashlib import sha256
import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import unquote

from pyproj import Geod, Proj
from shapely import LineString, box, get_parts


# Fallback widths in metres are drawing estimates, not measured carriageways.
STYLES = {
    "primary": ("main", 6.5), "secondary": ("main", 6.0),
    "tertiary": ("local", 5.0), "unclassified": ("local", 4.0),
    "residential": ("local", 4.0), "service": ("service", 2.8),
    "track": ("track", 2.4), "pedestrian": ("path", 2.5),
    "cycleway": ("path", 2.2), "footway": ("path", 1.5),
    "path": ("path", 1.0), "steps": ("steps", 1.4),
}


def encode(value, *, sort_keys=False):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, sort_keys=sort_keys,
                      separators=(",", ":")).encode()


def project(point, origin):
    lon, lat = point["lon"], point["lat"]
    if not (-180 <= lon <= 180 and -90 <= lat <= 90):
        raise ValueError("Invalid WGS84 position")
    metres = 6371000 * math.pi / 180
    return ((lon - origin["lon"]) * metres * math.cos(math.radians(origin["lat"])),
            (lat - origin["lat"]) * metres)


def segments(line, bounds):
    # Keep continuous lines intact, including loops. A way can leave and
    # re-enter the square. Do not join the ends across the missing section.
    parts = [line] if bounds.covers(line) else get_parts(bounds.intersection(line))
    for part in parts:
        if part.geom_type != "LineString":
            continue
        points = []
        for x, y in part.coords:
            p = (round(x, 2), round(y, 2))
            if points and math.dist(points[-1], p) > 250:
                # The renderer limits individual spans to 250 m. Retain the
                # original line across long straight sections and tunnels.
                a = points[-1]
                n = math.ceil(math.dist(a, p) / 240)
                for j in range(1, n):
                    points.append(tuple(round(u + (v-u)*j/n, 2) for u, v in zip(a, p)))
            if not points or p != points[-1]:
                points.append(p)
        if len(points) >= 2:
            yield points


def convert(manifest, ways, *, trails=None):
    bounds = box(*manifest["coverage"])
    paths = bounds.intersection(box(*trails)) if trails else bounds
    counts = dict(ways=len(ways), areas=0, restricted=0, outside=0, clipped=0,
                  roads=0, vertices=0, metres=0, taggedWidths=0, bridges=0, tunnels=0,
                  main=0, local=0, service=0, track=0, path=0, steps=0)
    roads = []
    seen = set()
    for way in ways:
        wid, tags, geometry = way["id"], way["tags"], way["geometry"]
        if (way["type"] != "way" or type(wid) is not int or wid <= 0 or wid in seen
                or len(geometry) < 2 or len(geometry) != len(way["nodes"])):
            raise ValueError("Unexpected, duplicate or incomplete way")
        seen.add(wid)
        if tags.get("area") == "yes":
            counts["areas"] += 1
            continue
        if tags.get("access") in ("private", "no"):
            counts["restricted"] += 1
            continue
        line = LineString([project(p, manifest["origin"]) for p in geometry])
        kind, fallback = STYLES[tags["highway"]]
        clip = paths if kind in ("track", "path", "steps") else bounds
        parts = list(segments(line, clip))
        if not parts:
            counts["outside"] += 1
            continue
        counts["clipped"] += not clip.covers(line)
        width = float(tags.get("width", "0").removesuffix(" m").replace(",", "."))
        tagged = 0.3 <= width <= 8
        bridge = tags.get("bridge") == "yes"
        tunnel = tags.get("tunnel") in ("yes", "building_passage")
        for i, points in enumerate(parts, 1):
            roads.append(dict(id=f"osm-{wid}-{i}", kind=kind, points=points,
                              width=round(width, 2) if tagged else fallback,
                              bridge=bridge, tunnel=tunnel))
            counts["vertices"] += len(points)
            counts[kind] += 1
            counts["bridges"] += bridge
            counts["tunnels"] += tunnel
            counts["taggedWidths"] += tagged
            counts["metres"] += sum(math.dist(a, b) for a, b in zip(points, points[1:]))
    counts["roads"] = len(roads)
    counts["metres"] = round(counts["metres"])
    layer = {key: manifest[key] for key in ("area", "origin", "coverage", "source")}
    return dict(schema=1, **layer, counts=counts, roads=roads)


def verify_positions(layer, checks):
    # PROJ inverse and ellipsoidal ground distance independently check the
    # game's local east/north projection against actual source way vertices.
    origin = layer["origin"]
    eqc = Proj(proj="eqc", lat_ts=origin["lat"], lat_0=origin["lat"],
               lon_0=origin["lon"], R=6371000, units="m")
    earth = Geod(ellps="WGS84")
    first = {r["id"]: r["points"][0] for r in layer["roads"]}
    if len({c["id"] for c in checks}) < 3:
        raise ValueError("Require three distinct road control points")
    results = []
    for check in checks:
        xy = first[check["id"]]
        lon, lat = eqc(*xy, inverse=True)
        distance = earth.inv(lon, lat, check["lon"], check["lat"])[2]
        if not 0 <= distance < 0.008:
            raise ValueError("Control point mismatch " + check["id"])
        results.append(dict(**check, xy=xy, metres=round(distance, 6)))
    return results


def build(manifest, raw, output):
    source, data = manifest["source"], manifest["raw"]
    payload = (raw / data["file"]).read_bytes()
    response = json.loads(payload)
    # Historical Overpass queries still report a moving server timestamp and
    # generator. Pin the complete elements array, including node IDs and tags.
    ways = response.get("elements")
    if (response.get("version") != 0.6 or "remark" in response
            or sha256(encode(ways, sort_keys=True)).hexdigest() != data["elementsSha256"]):
        raise ValueError("Unexpected source version or incomplete Overpass response")
    if (source["license"] != "ODbL 1.0" or not source["title"] or not source["url"]
            or not source["licenseText"] or source["notice"] != response["osm3s"]["copyright"]
            or f'[date:"{source["version"]}"]' not in unquote(data["url"])):
        raise ValueError("Require the reviewed licence and provenance")
    layer = convert(manifest, ways)
    if layer["counts"] != manifest["expected"]:
        raise ValueError(f'Unexpected extraction counts: {layer["counts"]}')
    encoded = encode(layer)
    checks = verify_positions(json.loads(encoded), manifest["checks"])
    digest = sha256(encoded).hexdigest()
    if digest != manifest["packageSha256"]:
        raise ValueError("Unexpected package content")
    output.mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory(dir=output) as tmp:
        path = Path(tmp) / "roads.bin"
        path.write_bytes(encoded)
        path.replace(output / path.name)
    print(json.dumps(dict(source=source, raw=data, responseSha256=sha256(payload).hexdigest(),
                          coverage=layer["coverage"], counts=layer["counts"],
                          checks=checks, sha256=digest), indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("config", "raw", "output"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    build(json.loads(args.config.read_text(encoding="utf-8")), args.raw, args.output)
