"""Rebuild the two editable Fassatal layers from the local Overpass snapshot."""

import argparse
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import unquote

from shapely import box

import import_buildings
import import_roads
from import_roads import encode


def buildings(manifest, ways):
    bounds = box(*manifest["coverage"])
    counts = dict(features=len(ways), outside=0, boundary=0, invalid=0,
                  buildings=0, holes=0, vertices=0)
    items = []
    seen = set()
    for way in ways:
        wid, nodes, geometry = way["id"], way["nodes"], way["geometry"]
        if (way["type"] != "way" or type(wid) is not int or wid <= 0 or wid in seen
                or len(nodes) < 4 or nodes[0] != nodes[-1] or len(nodes) != len(geometry)):
            raise ValueError("Unexpected, duplicate or incomplete building way")
        seen.add(wid)
        # The query selects building ways only. Never infer relation members or holes.
        ring = [(p["lon"], p["lat"]) for p in geometry]
        # A few shared walls overlap or roof ridges collapse on the cm grid.
        # Keep all corners and snap connected buildings to the same grid.
        grid = 5 if wid in manifest["buildings"]["fiveCentimetreGrid"] else 1
        rings = import_buildings.footprint([ring], manifest["origin"], bounds, counts,
                                           grid_cm=grid)
        if rings is not None:
            items.append(dict(id=f"osm-{wid}-1", rings=rings))
            counts["vertices"] += len(rings[0])
    counts["buildings"] = len(items)
    layer = {key: manifest[key] for key in ("area", "origin", "coverage", "source")}
    return dict(schema=1, **layer, counts=counts,
                displayOmissions=manifest["buildings"]["displayOmissions"], buildings=items)


def convert(manifest, ways):
    # Omit roofs without walls, bridges, ruins and reviewed duplicate volumes.
    skip = manifest["buildings"]["skipOverlapping"]
    houses = [w for w in ways if "building" in w["tags"]
              and w["tags"]["building"] not in ("roof", "bridge", "collapsed", "ruins")
              and w["id"] not in skip]
    roads = [w for w in ways if w["tags"].get("highway") in import_roads.STYLES]
    return buildings(manifest, houses), import_roads.convert(
        manifest, roads, trails=manifest["roads"]["trailCoverage"])


def build(manifest, raw, output):
    data, source = manifest["raw"], manifest["source"]
    payload = (raw / data["file"]).read_bytes()
    response = json.loads(payload)
    ways = response.get("elements")
    # The server timestamp can change on subsequent historical queries.
    if (response.get("version") != 0.6 or "remark" in response
            or sha256(encode(ways, sort_keys=True)).hexdigest() != data["elementsSha256"]):
        raise ValueError("Unexpected source version or incomplete Overpass response")
    if (source["license"] != "ODbL 1.0" or not source["title"] or not source["url"]
            or not source["licenseText"] or source["notice"] != response["osm3s"]["copyright"]
            or f'[date:"{source["version"]}"]' not in unquote(data["url"])):
        raise ValueError("Require the reviewed licence and provenance")

    houses, roads = convert(manifest, ways)
    report = dict(source=source, raw=data, responseSha256=sha256(payload).hexdigest(),
                  coverage=manifest["coverage"])
    packages = {}
    for name, layer, verify in (("buildings", houses, import_buildings.verify_positions),
                                ("roads", roads, import_roads.verify_positions)):
        config = manifest[name]
        if layer["counts"] != config["expected"]:
            raise ValueError(f'Unexpected {name} counts: {layer["counts"]}')
        encoded = encode(layer)
        checks = verify(json.loads(encoded), config["checks"])
        digest = sha256(encoded).hexdigest()
        if digest != config["packageSha256"]:
            raise ValueError(f"Unexpected {name} content")
        report[name] = dict(counts=layer["counts"], checks=checks, sha256=digest)
        packages[name + ".bin"] = encoded

    # Verify and stage both layers before replacing either installed file.
    output.mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory(dir=output) as tmp:
        for name, encoded in packages.items():
            (Path(tmp) / name).write_bytes(encoded)
        for name in packages:
            (Path(tmp) / name).replace(output / name)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("config", "raw", "output"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    build(json.loads(args.config.read_text(encoding="utf-8")), args.raw, args.output)
