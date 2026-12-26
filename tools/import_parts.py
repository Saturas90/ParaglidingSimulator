"""Rebuild the local UN_VOL partitions of the pinned multi-volume buildings."""

import argparse
from hashlib import sha256
import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory

from shapely import coverage_is_valid, force_2d, orient_polygons, union_all
from shapely.geometry import Polygon

from import_profiles import inputs, match, projections


def rings(polygon):
    return [ring.coords[:-1] for ring in [polygon.exterior, *polygon.interiors]]


def partition(key, footprint, reference, units, convert):
    """Keep the original UN_VOL topology and the exact packaged perimeter."""
    volumes = [force_2d(g) for g, *_ in units]
    if (len(units) < 2 or any(kind != "01" for _, kind, *_ in units)
            or any(g.geom_type != "Polygon" for g in volumes)
            or not coverage_is_valid(volumes)):
        raise ValueError("Invalid source partition " + key)
    # Full union preserves the separate courtyard rings meeting at a vertex
    # in ven-473237-1. The fast coverage union can return a self-touching ring.
    merged = union_all(volumes)
    if merged.geom_type != "Polygon":
        raise ValueError("Disconnected source partition " + key)

    # Both layers already have vertices where party walls meet a courtyard
    # or the exterior. Require a bijection within 2 cm in EPSG:7795. Never
    # snap a nearby interior vertex, clip an edge or fill an unmatched gap.
    perimeter = {p: tuple(q) for a, b in zip(rings(reference), footprint, strict=True)
                 for p, q in zip(a, b, strict=True)}
    points = {}
    distances = []
    for p in {p for ring in rings(merged) for p in ring}:
        distance, nearest = min((math.dist(p, q), q) for q in perimeter)
        points[p] = perimeter[nearest]
        distances.append(distance)
    if (max(distances) > 0.02 or len(set(points.values())) != len(points)
            or len(points) != len(perimeter)):
        raise ValueError("Footprint vertices do not correspond " + key)

    def local(p):
        if p not in points:
            points[p] = tuple(round(v * 1000) / 1000 for v in convert(*p))
        return points[p]

    lowest = min(unit[4] for unit in units)
    parts, polygons = [], []
    for geometry, (_, _, height, identifier, base) in zip(volumes, units):
        if not identifier.isdecimal() or str(int(identifier)) != identifier or int(identifier) <= 0:
            raise ValueError("Unexpected UN_VOL ID " + identifier)
        coords = [[local(p) for p in ring] for ring in rings(orient_polygons(geometry))]
        polygon = Polygon(coords[0], coords[1:])
        if (not polygon.is_valid or not polygon.exterior.is_ccw
                or any(hole.is_ccw for hole in polygon.interiors)
                or any(len(set(r)) != len(r) for r in coords)):
            raise ValueError("Invalid projected volume " + identifier)
        parts.append(dict(parent=key, id=f"vol-{identifier}-1", rings=coords,
                          heightCm=height, baseCm=base - lowest))
        polygons.append(polygon)
    target = Polygon(footprint[0], footprint[1:])
    if not coverage_is_valid(polygons) or not union_all(polygons).equals(target):
        raise ValueError("Partition changed the footprint " + key)
    return parts, max(distances)


def derive(manifest, raw, output):
    config = json.loads(Path(__file__).with_name("profiles.json").read_bytes())
    profiles = (output / "profiles.bin").read_bytes()
    if (manifest["profilesSha256"] != config["packageSha256"]
            or sha256(profiles).hexdigest() != config["packageSha256"]
            or config["source"]["license"] != "IODL 2.0"
            or manifest["area"] != config["area"]):
        raise ValueError("Unexpected profiles or source")
    layer, projected, units = inputs(config, raw, output)
    groups = {}
    rows, _, skipped, counts = match(projected, units, groups=groups)
    if (rows != json.loads(profiles)["eavesCm"] or counts != config["expected"]
            or skipped != config["excluded"]):
        raise ValueError("Profile assignment mismatch")
    local, zone = projections(layer)

    def convert(x, y):
        return local(*zone.transform(x, y, direction="INVERSE"))

    parts = []
    greatest = 0
    for building in layer["buildings"]:
        key = building["id"]
        if key in groups:
            selected = sorted(groups[key], key=lambda unit: int(unit[3]))
            group, distance = partition(key, building["rings"], projected[key], selected, convert)
            greatest = max(greatest, distance)
            parts.extend(group)
    if len({part["id"] for part in parts}) != len(parts):
        raise ValueError("Volume reused across buildings")
    package = dict(schema=1, area=config["area"], buildingsSha256=config["buildingsSha256"],
                   profilesSha256=config["packageSha256"], source=config["source"], parts=parts)
    encoded = json.dumps(package, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()
    stats = dict(buildings=len(groups), parts=len(parts),
                 holes=sum(len(p["rings"]) - 1 for p in parts),
                 vertices=sum(len(r) for p in parts for r in p["rings"]),
                 maxBaseCm=max(p["baseCm"] for p in parts),
                 maxBoundaryMatchMetres=round(greatest, 6))
    return encoded, stats


def build(manifest, raw, output):
    encoded, stats = derive(manifest, raw, output)
    package = json.loads(encoded)
    parts = {p["id"]: p for p in package["parts"]}
    if stats != manifest["expected"] or len({c["parent"] for c in manifest["checks"]}) < 3:
        raise ValueError("Unexpected partition counts or missing controls")
    for check in manifest["checks"]:
        part = parts[check["id"]]
        if any(part[k] != check[k] for k in ("parent", "heightCm", "baseCm")):
            raise ValueError("Unexpected control part " + check["id"])
    digest = sha256(encoded).hexdigest()
    if digest != manifest["packageSha256"]:
        raise ValueError("Unexpected parts package")
    with TemporaryDirectory(dir=output) as tmp:
        path = Path(tmp) / "parts.bin"
        path.write_bytes(encoded)
        path.replace(output / path.name)
    print(json.dumps(dict(source=package["source"], profilesSha256=package["profilesSha256"],
                          counts=stats, checks=manifest["checks"], sha256=digest), indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("config", "raw", "output"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    build(json.loads(args.config.read_text(encoding="utf-8")), args.raw, args.output)
