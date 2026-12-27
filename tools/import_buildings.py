"""Convert the pinned Edifici del Veneto WFS response to a local visual layer."""

import argparse
from hashlib import sha256
import json
import math
from pathlib import Path
import re
from tempfile import TemporaryDirectory

from pyproj import Geod, Proj
from shapely.geometry import Polygon, box
from shapely.geometry.polygon import orient


def project(point, origin):
    lon, lat, *_ = point  # The WFS third ordinate is not a building height.
    if not (-180 <= lon <= 180 and -90 <= lat <= 90):
        raise ValueError("Invalid WGS84 position")
    metres = 6371000 * math.pi / 180
    return ((lon - origin["lon"]) * metres * math.cos(math.radians(origin["lat"])),
            (lat - origin["lat"]) * metres)


def footprint(part, origin, bounds, counts, *, grid_cm=1):
    if not part or any(len(r) < 4 or r[0] != r[-1] for r in part):
        raise ValueError("Incomplete source ring")
    rings = [[project(point, origin) for point in r] for r in part]
    original = Polygon(rings[0], rings[1:])
    if not original.is_valid:
        counts["invalid"] += 1
        return None
    if not bounds.covers(original):
        # Never cut through a building or close a courtyard at the package edge.
        counts["boundary" if bounds.intersects(original) else "outside"] += 1
        return None
    def snap(value):
        if grid_cm == 1:
            return round(value, 2)
        return grid_cm * round(value * 100 / grid_cm) / 100

    rounded = [[(snap(x), snap(y)) for x, y in r] for r in rings]
    polygon = Polygon(rounded[0], rounded[1:])
    # OGC-valid courtyards can touch one another at a single vertex.
    if (not polygon.is_valid or any(len(set(r)) != len(r) - 1 for r in rounded)
            or any(not polygon.exterior.disjoint(r) for r in polygon.interiors)):
        counts["invalid"] += 1
        return None
    oriented = orient(polygon, sign=1)
    return [ring.coords[:-1] for ring in [oriented.exterior, *oriented.interiors]]


def convert(manifest, collection):
    features = collection["features"]
    if (collection["type"] != "FeatureCollection" or collection["totalFeatures"] != len(features)
            or collection["crs"]["properties"]["name"] != "urn:ogc:def:crs:EPSG::4326"):
        raise ValueError("Incomplete or unexpected WFS response")
    bounds = box(*manifest["coverage"])
    counts = dict(features=len(features), outside=0, boundary=0, invalid=0,
                  buildings=0, holes=0, vertices=0)
    buildings = []
    seen = set()
    for feature in features:
        match = re.fullmatch(r"edifici_veneto_feb2022\.([1-9][0-9]*)", feature["id"])
        geom = feature["geometry"]
        if (not match or feature["id"] in seen or geom["type"] != "MultiPolygon"
                or not geom["coordinates"]):
            raise ValueError("Unexpected or duplicate source feature")
        seen.add(feature["id"])
        for i, part in enumerate(geom["coordinates"], 1):
            rings = footprint(part, manifest["origin"], bounds, counts)
            if rings is None:
                continue
            if feature["properties"]["anno_agg"] != "2009-01-01":
                raise ValueError("Recheck the source date in the attribution")
            buildings.append(dict(id=f"ven-{match[1]}-{i}", rings=rings))
            counts["buildings"] += 1
            counts["holes"] += len(rings) - 1
            counts["vertices"] += sum(map(len, rings))
    buildings.sort(key=lambda item: item["id"])
    omissions = manifest["displayOmissions"]
    if set(omissions) != {"flight", "water"} or not all(isinstance(v, list) for v in omissions.values()):
        raise ValueError("Unexpected display omission categories")
    hidden = omissions["flight"] + omissions["water"]
    if len(set(hidden)) != len(hidden) or not set(hidden) <= {b["id"] for b in buildings}:
        raise ValueError("Unknown or duplicate display omission")
    layer = {key: manifest[key] for key in ("area", "origin", "coverage", "source")}
    return dict(schema=1, **layer, counts=counts, displayOmissions=omissions,
                buildings=buildings), counts


def verify_positions(layer, checks):
    # Independent inverse projection in PROJ, then ellipsoidal ground distance.
    origin = layer["origin"]
    eqc = Proj(proj="eqc", lat_ts=origin["lat"], lat_0=origin["lat"],
               lon_0=origin["lon"], R=6371000, units="m")
    earth = Geod(ellps="WGS84")
    first = {b["id"]: b["rings"][0][0] for b in layer["buildings"]}
    if len({c["id"] for c in checks}) < 3:
        raise ValueError("Require three distinct WFS control points")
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
    source = manifest["source"]
    if (source["license"] != "IODL 2.0" or not source["title"] or not source["version"]
            or not source["url"] or not manifest["terms"] or not manifest["licenseText"]):
        raise ValueError("Require the reviewed licence and provenance")
    data = manifest["raw"]
    payload = (raw / data["file"]).read_bytes()
    if sha256(payload).hexdigest() != data["sha256"]:
        raise ValueError("Unexpected source version")
    layer, counts = convert(manifest, json.loads(payload))
    if counts != manifest["expected"]:
        raise ValueError(f"Unexpected extraction counts: {counts}")
    encoded = json.dumps(layer, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()
    checks = verify_positions(json.loads(encoded), manifest["checks"])
    digest = sha256(encoded).hexdigest()
    if digest != manifest["packageSha256"]:
        raise ValueError("Unexpected package content")
    output.mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory(dir=output) as tmp:
        path = Path(tmp) / "buildings.bin"
        path.write_bytes(encoded)
        path.replace(output / path.name)
    print(json.dumps(dict(source=source, raw=data, coverage=layer["coverage"],
                          counts=counts, displayOmissions=layer["displayOmissions"],
                          checks=checks, sha256=digest), indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("config", "raw", "output"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    build(json.loads(args.config.read_text(encoding="utf-8")), args.raw, args.output)
