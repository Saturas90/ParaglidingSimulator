"""Generate estimated roof planes from a pinned footprint or volume layer."""

import argparse
from collections import Counter
from hashlib import sha256
from itertools import groupby
import json
import math
from pathlib import Path
from struct import pack
from tempfile import TemporaryDirectory

from py_straight_skeleton import compute_skeleton
from shapely import coverage_is_valid, coverage_union_all
from shapely.geometry import Point, Polygon


def roof(rings):
    """Return one face per oriented eave. Coordinates and offsets are integer mm."""
    mm = [[(round(x * 1000), round(y * 1000)) for x, y in ring] for ring in rings]
    boundary = [point for ring in mm for point in ring]
    shape = Polygon(mm[0], mm[1:])
    if not shape.is_valid:
        raise ValueError("Invalid footprint")
    # A shared courtyard vertex would cause a zero-time skeleton event.
    # Separate the copies by moving each 0.1 mm inside its own courtyard
    # for the solver only. Both must snap back to the exact original vertex.
    contacts = {p for p, n in Counter(boundary).items() if n > 1}
    holes = [list(ring) for ring in rings[1:]]
    for hole, ring in zip(holes, mm[1:]):
        for i, point in enumerate(ring):
            if point not in contacts:
                continue
            courtyard = Polygon(hole)
            x, y = hole[i]
            dx, dy = courtyard.centroid.x - x, courtyard.centroid.y - y
            scale = 0.0001 / math.hypot(dx, dy)
            hole[i] = (x + dx * scale, y + dy * scale)
            if not courtyard.contains(Point(hole[i])):
                raise ValueError("Invalid courtyard contact")
    graph = compute_skeleton(exterior=rings[0], holes=holes)
    nodes = [(round(n.position.x * 1000), round(n.position.y * 1000),
              round(n.time * 1000)) for n in graph.nodes]
    count = len(boundary)
    if nodes[:count] != [(x, y, 0) for x, y in boundary]:
        raise ValueError("Unexpected skeleton boundary order")
    # Merge sub-mm ridge segments whose ends round to the same (x, y, t).
    interior = sorted(set(nodes[count:]) - set(nodes[:count]))
    if (not 1 <= len(interior) <= 400 or any(t <= 0 for x, y, t in interior)
            or len({(x, y) for x, y, t in interior}) != len(interior)):
        raise ValueError("Invalid skeleton nodes")
    index = {node: i for i, node in enumerate(interior)}
    faces = graph.get_faces()
    if len(faces) != count:
        raise ValueError("Missing roof planes")
    planes, polygons = [], []
    start = 0
    for ring in rings:
        for i in range(len(ring)):
            a, b = start + i, start + (i + 1) % len(ring)
            face = faces[a]
            if face[:2] != [a, b] or face[-1] != a:
                raise ValueError("Unexpected eave order")
            chain = [node for node, _ in groupby(nodes[k] for k in face)]
            ridge = [index[node] for node in chain[2:-1]]
            if not 1 <= len(ridge) <= 62 or len(set(ridge)) != len(ridge):
                raise ValueError("Invalid ridge chain")
            x, y = boundary[a]
            dx, dy = boundary[b][0] - x, boundary[b][1] - y
            length = math.hypot(dx, dy)
            points = [boundary[a], boundary[b]]
            for k in ridge:
                u, v, t = interior[k]
                # The perpendicular eave distance equals the skeleton time.
                # Rounding XY and time costs up to (sqrt(2) + 1) / 2 mm.
                if abs((dx * (v - y) - dy * (u - x)) / length - t) > 1.25:
                    raise ValueError("Non-planar roof")
                points.append((u, v))
            polygon = Polygon(points)
            if not polygon.is_valid or not polygon.exterior.is_ccw:
                raise ValueError("Invalid roof plane")
            polygons.append(polygon)
            planes.append(ridge)
        start += len(ring)
    # Verify the rounded geometry that is actually shipped, including holes.
    if (not coverage_is_valid(polygons)
            or not coverage_union_all(polygons).equals(shape)):
        raise ValueError("Roof coverage mismatch")
    return interior, planes


def generate(layer):
    data = bytearray(b"ROF1")
    counts = dict(roofs=0, courtyards=0, faces=0, nodes=0)
    parts = "parts" in layer
    for building in layer["parts" if parts else "buildings"]:
        rings = building["rings"]
        nodes, planes = roof(rings)
        prefix, feature, part = building["id"].split("-")
        # Only the first area takes its outlines from the regional survey.
        namespace = "ven" if layer.get("area", "monte-baldo") == "monte-baldo" else "osm"
        if prefix != ("vol" if parts else namespace):
            raise ValueError("Unexpected roof namespace")
        # Records follow the source order. Eaves are implicit in the rings.
        data.extend(pack("<IHH", int(feature), int(part), len(nodes)))
        for node in nodes:
            data.extend(pack("<iiH", *node))
        for ridge in planes:
            data.extend(pack(f"<B{len(ridge)}H", len(ridge), *ridge))
        counts["roofs"] += 1
        counts["courtyards"] += len(rings) - 1
        counts["faces"] += len(planes)
        counts["nodes"] += len(nodes)
    return data, dict(**counts, bytes=len(data))


def build(manifest, source, output):
    payload = source.read_bytes()
    if sha256(payload).hexdigest() != manifest["sourceSha256"]:
        raise ValueError("Unexpected building package")
    layer = json.loads(payload)
    if (layer["area"] != manifest["area"] or layer["schema"] != 1
            or ("parts" in layer) == ("buildings" in layer)):
        raise ValueError("Unexpected building layer")
    data, counts = generate(layer)
    digest = sha256(data).hexdigest()
    if counts != manifest["expected"] or digest != manifest["packageSha256"]:
        raise ValueError(f"Unexpected roof package: {counts}, {digest}")
    output.mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory(dir=output) as tmp:
        path = Path(tmp) / ("part-roofs.bin" if "parts" in layer else "roofs.bin")
        path.write_bytes(data)
        path.replace(output / path.name)
    print(json.dumps(dict(source=layer["source"], sourceSha256=manifest["sourceSha256"],
                          counts=counts, sha256=digest), indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("config", "source", "output"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    build(json.loads(args.config.read_text(encoding="utf-8")), args.source, args.output)
