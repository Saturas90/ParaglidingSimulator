"""Build the Monte Baldo vegetation overlay from the two pinned Veneto DBT archives."""

import argparse
from contextlib import contextmanager
from hashlib import file_digest, sha256
from io import BytesIO
import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from pyproj import CRS, Geod
import shapefile
import shapely as geo
from shapely.geometry import shape
from shapely.ops import transform

from import_profiles import projections


@contextmanager
def archive(raw, data):
    with (raw / data["file"]).open("rb") as stream:
        if file_digest(stream, "sha256").hexdigest() != data["sha256"]:
            raise ValueError("Unexpected source version " + data["file"])
        stream.seek(0)
        with ZipFile(stream) as source:
            yield source


def features(source, layer, bounds):
    points = layer == "ALBERO"
    group = "punti" if points else "aree"
    prefix = f"BimAdige_{group}/verona_bim_adige_{group}/{layer}."
    codes = dict(COMUNE="090101", BOSCO="060101", CL_AGR="060106", ALBERO="060403")
    if CRS.from_wkt(source.read(prefix + "prj").decode("ascii")) != CRS.from_epsg(7795):
        raise ValueError("Unexpected FUSO12 projection")
    files = {ext: BytesIO(source.read(prefix + ext)) for ext in ("dbf", "shp", "shx")}
    with shapefile.Reader(**files, encoding="latin1") as reader:
        expected = shapefile.POINTZ if points else shapefile.POLYGONZ
        if reader.shapeType != expected or reader.numRecords != reader.numShapes:
            raise ValueError("Unexpected shapefile " + layer)
        seen = set()
        for item in reader.iterShapes(bbox=bounds):
            if item.shapeType != expected:
                raise ValueError("Unexpected shape type " + layer)
            # pyshp does not apply its bbox filter to PointZ.
            if points:
                x, y = item.points[0]
                if not (bounds[0] <= x <= bounds[2] and bounds[1] <= y <= bounds[3]):
                    continue
            row = reader.record(item.oid)
            if (row is None or not row.ID.isdecimal() or row.ID in seen
                    or row.CODICE != codes[layer] or row.DATA_CRE != 20091119 or row.DATA_MOD != 0):
                raise ValueError("Unexpected DBT record " + layer)
            seen.add(row.ID)
            yield row, geo.force_2d(shape(item))


def repair(polygon):
    # Each reviewed olive grove has one self-touching ring enclosing a hole.
    # Reject any repair that changes the footprint area or splits the parcel.
    fixed = geo.make_valid(polygon)
    if (polygon.geom_type != "Polygon" or fixed.geom_type != "Polygon"
            or not geo.is_valid_reason(polygon).startswith("Ring Self-intersection")
            or not fixed.is_valid or len(fixed.interiors) != len(polygon.interiors) + 1
            or abs(fixed.area - polygon.area) > 1e-6):
        raise ValueError("Unexpected olive grove repair")
    return fixed


def rings(polygon):
    # Canonical start vertex and hole order, CCW exterior, implicit closure.
    oriented = geo.orient_polygons(polygon.normalize())
    return [[(round(x, 2), round(y, 2)) for x, y in r.coords[:-1]]
            for r in (oriented.exterior, *oriented.interiors)]


def rounded(polygon):
    coords = rings(polygon)
    result = geo.Polygon(coords[0], coords[1:])
    if (not result.is_valid or result.is_empty
            or any(len(set(r)) != len(r) for r in coords)):
        raise ValueError("Invalid centimetre polygon")
    return result


def partition(border, polygons):
    # Adjacent DBT records can have different intermediate vertices on a
    # common edge. Node those edges together on the centimetre grid. Leave
    # disputed slivers empty instead of planting both parcels on top.
    lines = geo.union_all([p.boundary for p in [border, *polygons]], grid_size=0.01)
    index = geo.STRtree(polygons)
    mask = []
    groups = [[] for _ in polygons]
    disputed = []
    for face in geo.get_parts(geo.polygonize(geo.get_parts(lines))):
        point = face.representative_point()
        if not border.covers(point):
            continue
        mask.append(face)
        owners = index.query(point, predicate="covered_by")
        if len(owners) == 1:
            groups[owners[0]].append(face)
        elif len(owners) > 1:
            disputed.append(face.area)

    def assemble(reference, faces):
        result = geo.coverage_union_all(faces)
        if result.geom_type != "Polygon" or not result.is_valid or result.is_empty:
            raise ValueError("Invalid vegetation partition")
        result = rounded(result)
        if (len(reference.interiors) != len(result.interiors)
                or reference.hausdorff_distance(result) > 0.1):
            raise ValueError("Changed boundary or lost hole")
        return result

    boundary = assemble(border, mask)
    parcels = [assemble(p, faces) for p, faces in zip(polygons, groups)]
    if (not geo.coverage_is_valid(parcels) or not all(boundary.covers(p) for p in parcels)
            or math.fsum(disputed) > 1):
        raise ValueError("Unexpected coverage or overlap")
    return boundary, parcels, dict(disputed=len(disputed), disputedCm2=round(math.fsum(disputed) * 10000))


def derive(manifest, raw):
    local, zone = projections(manifest)

    def convert(x, y):
        return local(*zone.transform(x, y, direction="INVERSE", errcheck=True), errcheck=True)

    bounds = geo.box(*manifest["coverage"])
    # Coarse source filter only. Densify long edges before projecting and
    # perform the actual intersection in the same east/north metres as play.
    source_bounds = transform(lambda x, y: zone.transform(*local(x, y, inverse=True)),
                              bounds.segmentize(100)).buffer(10).bounds
    records, polygons, repaired = [], [], []
    counts = dict(wood=0, fir=0, olive=0, vine=0)
    with archive(raw, manifest["raw"]["aree"]) as source:
        (town, region), = features(source, "COMUNE", source_bounds)
        if ((town.ID, town.COMUNE_IST, town.COMUNE_NOM) != ("1", "023045", "MALCESINE")
                or not region.is_valid):
            raise ValueError("Unexpected municipality")
        border = transform(convert, region).intersection(bounds)
        if border.geom_type != "Polygon" or not border.is_valid or border.is_empty:
            raise ValueError("Invalid mapped boundary")
        tolerance = border.buffer(0.01)
        for layer in ("BOSCO", "CL_AGR"):
            for row, geometry in features(source, layer, source_bounds):
                if layer == "BOSCO":
                    kind = {"01": "wood", "0201": "fir"}.get(row.BOSCO_ESSZ)
                    if not kind:
                        raise ValueError("Unexpected forest species")
                else:
                    kind = {"04": "olive", "01": "vine"}.get(row.CL_AGR_TY)
                    if not kind:
                        continue
                if not geometry.is_valid:
                    if kind != "olive" or row.ID not in manifest["repairedOliveIds"]:
                        raise ValueError(f"Unreviewed invalid {layer} {row.ID}")
                    geometry = repair(geometry)
                    repaired.append(row.ID)
                mapped = transform(convert, geometry)
                if not mapped.is_valid or mapped.is_empty:
                    raise ValueError("Invalid projected parcel")
                clipped = mapped.intersection(bounds)
                if clipped.is_empty:
                    continue
                if not tolerance.covers(clipped):
                    raise ValueError("Parcel outside municipality")
                counts[kind] += 1
                prefix = "bosco" if layer == "BOSCO" else "cl-agr"
                for n, part in enumerate(geo.get_parts(clipped.normalize()), 1):
                    if part.geom_type != "Polygon":
                        raise ValueError("Invalid clipped parcel")
                    records.append(dict(id=f"{prefix}-{row.ID}-{n}", kind=kind))
                    polygons.append(rounded(part))
    if sorted(repaired) != sorted(manifest["repairedOliveIds"]):
        raise ValueError("Changed set of olive grove repairs")
    boundary, parcels, overlaps = partition(rounded(border), polygons)
    for record, polygon in zip(records, parcels):
        record["rings"] = rings(polygon)
    trees = []
    positions = set()
    with archive(raw, manifest["raw"]["punti"]) as source:
        for row, point in features(source, "ALBERO", source_bounds):
            if not point.is_valid or point.is_empty or row.ALBERO_TY != "02":
                raise ValueError("Unexpected isolated tree")
            xy = convert(point.x, point.y)
            if not bounds.covers(geo.Point(xy)):
                continue
            position = tuple(round(v, 2) for v in xy)
            if position in positions or not boundary.covers(geo.Point(position)):
                raise ValueError("Duplicate or unmapped tree")
            positions.add(position)
            trees.append(dict(id="albero-" + row.ID, point=position))
    counts.update(overlaps, parcels=len(records), trees=len(trees),
                  holes=sum(len(p.interiors) for p in parcels),
                  vertices=sum(len(r) for p in records for r in p["rings"]),
                  boundaryVertices=sum(map(len, rings(boundary))))
    header = {k: manifest[k] for k in ("area", "origin", "coverage", "source")}
    return dict(schema=1, **header, counts=counts, boundary=[rings(boundary)],
                parcels=records, trees=trees)


def verify_positions(layer, checks):
    local, _ = projections(layer)
    earth = Geod(ellps="WGS84")
    controls = {p["id"]: p["rings"][0] for p in layer["parcels"]}
    controls.update({t["id"]: [t["point"]] for t in layer["trees"]})
    if len({c["id"] for c in checks}) < 3:
        raise ValueError("Require three distinct controls")
    results = []
    for check in checks:
        x, y = local(check["lon"], check["lat"])
        xy = min(controls[check["id"]], key=lambda p: math.dist((x, y), p))
        lon, lat = local(*xy, inverse=True)
        metres = earth.inv(lon, lat, check["lon"], check["lat"])[2]
        if not 0 <= metres < 0.008:
            raise ValueError("Control mismatch " + check["id"])
        results.append(dict(**check, xy=xy, metres=round(metres, 6)))
    return results


def build(manifest, raw, output):
    source = manifest["source"]
    if (source["license"] != "IODL 2.0" or not source["title"] or not source["version"]
            or not source["url"] or not manifest["terms"] or not manifest["licenseText"]
            or not manifest["specification"] or not all(x["url"] for x in manifest["raw"].values())):
        raise ValueError("Require the reviewed licence and provenance")
    layer = derive(manifest, raw)
    if layer["counts"] != manifest["expected"]:
        raise ValueError(f"Unexpected extraction counts: {layer['counts']}")
    encoded = json.dumps(layer, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()
    checks = verify_positions(json.loads(encoded), manifest["checks"])
    digest = sha256(encoded).hexdigest()
    if digest != manifest["packageSha256"] or len(encoded) != manifest["bytes"]:
        raise ValueError("Unexpected vegetation package")
    output.mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory(dir=output) as tmp:
        path = Path(tmp) / "vegetation.bin"
        path.write_bytes(encoded)
        path.replace(output / path.name)
    print(json.dumps(dict(source=source, raw=manifest["raw"], counts=layer["counts"],
                          checks=checks, sha256=digest, bytes=len(encoded)), indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("config", "raw", "output"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    build(json.loads(args.config.read_text(encoding="utf-8")), args.raw, args.output)
