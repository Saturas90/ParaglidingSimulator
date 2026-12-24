"""Join regional UN_VOL eaves heights to the pinned Monte Baldo footprints."""

import argparse
from hashlib import file_digest, sha256
from io import BytesIO
import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from pyproj import CRS, Proj, Transformer
import shapefile
from shapely import STRtree, total_bounds, union_all
from shapely.geometry import Polygon, shape
from shapely.ops import transform


def projections(layer):
    origin = layer["origin"]
    local = Proj(proj="eqc", lat_ts=origin["lat"], lat_0=origin["lat"],
                 lon_0=origin["lon"], R=6371000, units="m")
    # The FUSO12 .prj labels EPSG:6876 (N,E), but the stored axes are
    # easting, northing, i.e. RDN2008 / Zone 12 (E-N), EPSG:7795.
    zone = Transformer.from_crs(4326, 7795, always_xy=True)
    return local, zone


def project(layer):
    local, zone = projections(layer)

    def convert(x, y):
        return zone.transform(*local(x, y, inverse=True))

    footprints = {}
    for building in layer["buildings"]:
        rings = building["rings"]
        polygon = transform(convert, Polygon(rings[0], rings[1:]))
        if not polygon.is_valid or polygon.is_empty or building["id"] in footprints:
            raise ValueError("Invalid reference footprint")
        footprints[building["id"]] = polygon
    return footprints


def volumes(archive, bounds):
    prefix = "BimAdige_aree/verona_bim_adige_aree/UN_VOL."
    with ZipFile(archive) as source:
        crs = CRS.from_wkt(source.read(prefix + "prj").decode("ascii"))
        if crs != CRS.from_epsg(7795):
            raise ValueError("Unexpected FUSO12 projection")
        parts = {ext: BytesIO(source.read(prefix + ext)) for ext in ("dbf", "shp", "shx")}
    with shapefile.Reader(**parts) as reader:
        if reader.shapeType != shapefile.POLYGONZ:
            raise ValueError("Expected UN_VOL polygonZ")
        seen = set()
        for item in reader.iterShapeRecords(bbox=bounds):
            row = item.record
            geometry = shape(item.shape)
            if (row.ID in seen or row.DATA_CRE != 20091119 or row.CODICE != "020101"
                    or row.UN_VOL_EX != "01" or row.UN_VOL_POR not in {"01", "03", "08"}
                    or not geometry.is_valid or geometry.is_empty):
                raise ValueError("Unexpected volume " + row.ID)
            seen.add(row.ID)
            # DB Topografico 2.6, pp. 39–40. The base, eaves and height
            # attributes were rounded separately. Vertex Z is not height.
            metres = row.UN_VOL_AV
            cm = round(metres * 100)
            if (not 0 < metres <= 100 or metres != cm / 100
                    or not math.isclose(row.UN_VOL_QG - row.UN_VOL_QB, metres, abs_tol=0.010001)):
                raise ValueError("Inconsistent eaves height " + row.ID)
            base = round(row.UN_VOL_QB * 100)
            if row.UN_VOL_QB != base / 100:
                raise ValueError("Inconsistent base elevation " + row.ID)
            yield geometry, row.UN_VOL_POR, cm, row.ID, base


def match(footprints, units, *, groups=None):
    tree = STRtree([unit[0] for unit in units])
    skipped = dict(missing=[], portico=[], underground=[], ambiguous=[])
    profiles = []
    chosen = {}
    counts = dict(candidates=len(units), volumes=0, multiple=0, profiles=0)
    for key, polygon in sorted(footprints.items()):
        parts = []
        selected = []
        for index in tree.query(polygon):
            geometry, kind, height, identifier = units[index][:4]
            clip = geometry.intersection(polygon)
            # A sliver along a shared boundary must never borrow a neighbour's height.
            if clip.area >= 0.98 * geometry.area:
                parts.append((clip, kind, height, identifier))
                selected.append(units[index])
        if not parts:
            skipped["missing"].append(key)
            continue
        kinds = {part[1] for part in parts}
        if kinds == {"03"} or kinds == {"08"}:
            skipped["portico" if kinds == {"03"} else "underground"].append(key)
            continue
        area = math.fsum(part[0].area for part in parts)
        coverage = union_all([part[0] for part in parts]).area
        if kinds != {"01"} or coverage < 0.98 * polygon.area or area - coverage > 0.001:
            skipped["ambiguous"].append(key)
            continue
        # Use the lower area-weighted median. A small wing or tower should
        # not set the eaves height of an entire block.
        remaining = area / 2
        for part, _, cm, identifier in sorted(parts, key=lambda p: (p[2], p[3])):
            remaining -= part.area
            if remaining <= 0:
                profiles.append([key, cm])
                chosen[key] = identifier
                break
        counts["volumes"] += len(parts)
        counts["multiple"] += len(parts) > 1
        if groups is not None and len(selected) > 1:
            groups[key] = selected
    counts["profiles"] = len(profiles)
    return profiles, chosen, skipped, counts


def inputs(manifest, raw, output):
    data = manifest["raw"]
    buildings = (output / "buildings.bin").read_bytes()
    if sha256(buildings).hexdigest() != manifest["buildingsSha256"]:
        raise ValueError("Unexpected footprint package")
    layer = json.loads(buildings)
    if layer["area"] != manifest["area"]:
        raise ValueError("Unexpected area")
    footprints = project(layer)
    with (raw / data["file"]).open("rb") as archive:
        if file_digest(archive, "sha256").hexdigest() != data["sha256"]:
            raise ValueError("Unexpected source version")
        archive.seek(0)
        units = list(volumes(archive, total_bounds(list(footprints.values()))))
    return layer, footprints, units


def derive(manifest, raw, output):
    layer, footprints, units = inputs(manifest, raw, output)
    rows, chosen, skipped, counts = match(footprints, units)
    package = dict(schema=1, area=layer["area"], buildingsSha256=manifest["buildingsSha256"],
                   source=manifest["source"], eavesCm=rows)
    encoded = json.dumps(package, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()
    return encoded, chosen, skipped, counts


def build(manifest, raw, output):
    source = manifest["source"]
    if (source["license"] != "IODL 2.0" or not source["title"] or not source["version"]
            or not source["url"] or not manifest["terms"] or not manifest["licenseText"]
            or not manifest["raw"]["url"] or not manifest["specification"]):
        raise ValueError("Require the reviewed licence and provenance")
    encoded, chosen, skipped, counts = derive(manifest, raw, output)
    if counts != manifest["expected"] or skipped != manifest["excluded"]:
        raise ValueError(f"Unexpected match results: {counts}, {skipped}")
    heights = dict(json.loads(encoded)["eavesCm"])
    if len({check["id"] for check in manifest["checks"]}) < 3:
        raise ValueError("Require three different control buildings")
    for check in manifest["checks"]:
        key = check["id"]
        if chosen.get(key) != check["volume"] or heights.get(key) != check["cm"]:
            raise ValueError("Control mismatch " + key)
    digest = sha256(encoded).hexdigest()
    if digest != manifest["packageSha256"]:
        raise ValueError("Unexpected profile package")
    with TemporaryDirectory(dir=output) as tmp:
        path = Path(tmp) / "profiles.bin"
        path.write_bytes(encoded)
        path.replace(output / path.name)
    print(json.dumps(dict(source=source, raw=manifest["raw"], counts=counts, excluded=skipped,
                          minCm=min(heights.values()), maxCm=max(heights.values()),
                          checks=manifest["checks"], sha256=digest), indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("config", "raw", "output"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    build(json.loads(args.config.read_text(encoding="utf-8")), args.raw, args.output)
