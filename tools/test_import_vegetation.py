"""Offline tests of the two DBT inputs and the shipped vegetation coverage."""

from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

from pyproj import CRS
import shapefile
import numpy as np
import shapely as geo

from import_vegetation import build, derive, verify_positions
from import_fassa_lidar import canopy_tile, vegetation


ROOT = Path(__file__).resolve().parents[1]
MANIFEST = json.loads((ROOT / "tools/vegetation.json").read_text(encoding="utf-8"))


def fixture(folder, *, date=20091119, duplicate=False, small_mask=False, overlap=False):
    # Offsets in EPSG:7795 around the origin. Different DBT layers can have
    # the same numeric ID. Neither a source Z nor a crop's name is a height.
    def pos(x, y):
        return (2908066.92 + x, 5072553.74 + y, 2500)

    def square(x, y, size):
        return [(x, y), (x, y + size), (x + size, y + size), (x + size, y)]

    olive = square(2, 2, 8) + [(5, 2), (6, 4), (4, 4), (5, 2)]
    raw = {}
    for group, layers in [
        ("aree", [
            ("COMUNE", "090101", ["COMUNE_IST", "COMUNE_NOM"],
             [(square(-50, -50, 55 if small_mask else 100), "023045", "MALCESINE")]),
            ("BOSCO", "060101", ["BOSCO_ESSZ"],
             [(square(-25, -5, 15), "01"), (square(10, -10, 4), "0201")]),
            ("CL_AGR", "060106", ["CL_AGR_TY"],
             [(olive, "04"), (square(8 if overlap else 13, 1, 4), "01"), (square(1, -8, 3), "05")]),
        ]),
        ("punti", [("ALBERO", "060403", ["ALBERO_TY"],
                    [((0, 0), "02"), ((0, 0) if duplicate else (30, 30), "02")])]),
    ]:
        info = MANIFEST["raw"][group]
        archive = folder / info["file"]
        with ZipFile(archive, "w") as data:
            for layer, code, fields, records in layers:
                files = {ext: BytesIO() for ext in ("dbf", "shx", "shp")}
                with shapefile.Writer(**files) as writer:
                    for field in ("ID", "CODICE", *fields):
                        writer.field(field, "C")
                    for field in ("DATA_CRE", "DATA_MOD"):
                        writer.field(field, "N", 8)
                    for i, (coords, *values) in enumerate(records, 1):
                        writer.record(str(i), code, *values, date, 0)
                        if group == "punti":
                            writer.pointz(*pos(*coords))
                        else:
                            writer.polyz([[pos(*p) for p in coords]])
                prefix = f"BimAdige_{group}/verona_bim_adige_{group}/{layer}."
                for ext, part in files.items():
                    data.writestr(prefix + ext, part.getvalue())
                data.writestr(prefix + "prj", CRS.from_epsg(7795).to_wkt())
        raw[group] = dict(info, sha256=sha256(archive.read_bytes()).hexdigest())
    return dict(MANIFEST, raw=raw, coverage=[-20, -20, 20, 20], repairedOliveIds=["1"])


class VegetationImport(unittest.TestCase):
    def test_selects_classes_clips_to_local_bounds_and_retains_touching_hole(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)
            layer = derive(fixture(path), path)
        parcels = layer["parcels"]
        self.assertEqual([(p["id"], p["kind"]) for p in parcels], [
            ("bosco-1-1", "wood"), ("bosco-2-1", "fir"),
            ("cl-agr-1-1", "olive"), ("cl-agr-2-1", "vine")])
        self.assertEqual(min(x for x, _ in parcels[0]["rings"][0]), -20)
        outer, hole = parcels[2]["rings"]
        self.assertEqual(len(hole), 3)
        polygon = geo.Polygon(outer, [hole])
        self.assertTrue(polygon.is_valid)
        self.assertFalse(polygon.covers(geo.Point(5, 3.5)))
        self.assertEqual(len(layer["trees"]), 1)
        self.assertLess(geo.Point(layer["trees"][0]["point"]).distance(geo.Point(0, 0)), 0.02)

    def test_unverified_or_inconsistent_inputs_cannot_replace_the_package(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)
            package = path / "vegetation.bin"
            package.write_bytes(b"previous")
            for options, change, reason in [
                ({"date": 20100101}, None, "Unexpected DBT record"),
                ({"duplicate": True}, None, "Duplicate or unmapped tree"),
                ({"small_mask": True}, None, "outside municipality"),
                ({"overlap": True}, None, "Changed boundary"),
                ({}, "repair", "Unreviewed invalid"),
                ({}, "aree", "source version"),
                ({}, "punti", "source version"),
                ({}, None, "extraction counts"),
            ]:
                with self.subTest(options=options, change=change):
                    config = fixture(path, **options)
                    if change == "repair":
                        config["repairedOliveIds"] = []
                    elif change:
                        config["raw"][change]["sha256"] = "stale"
                    with self.assertRaisesRegex(ValueError, reason):
                        build(config, path, path)
                    self.assertEqual(package.read_bytes(), b"previous")

    def test_complete_local_coverage_and_source_coordinates(self):
        layer = json.loads((ROOT / "public/areas/monte-baldo/vegetation.bin").read_bytes())
        for key in ("area", "origin", "coverage", "source"):
            self.assertEqual(layer[key], MANIFEST[key])
        self.assertEqual(layer["counts"], MANIFEST["expected"])
        verify_positions(layer, MANIFEST["checks"])
        (boundary,) = layer["boundary"]
        mask = geo.Polygon(boundary[0], boundary[1:])
        self.assertTrue(mask.is_valid and geo.box(*layer["coverage"]).covers(mask))
        shapes = []
        for parcel in layer["parcels"]:
            outer, *holes = parcel["rings"]
            polygon = geo.Polygon(outer, holes)
            self.assertTrue(polygon.is_valid and not polygon.is_empty and mask.covers(polygon))
            self.assertTrue(polygon.exterior.is_ccw)
            self.assertFalse(any(h.is_ccw for h in polygon.interiors))
            shapes.append(polygon)
        self.assertTrue(geo.coverage_is_valid(shapes))
        self.assertEqual(sum(len(p.interiors) for p in shapes), 641)
        trees = [tuple(t["point"]) for t in layer["trees"]]
        self.assertEqual(len(set(trees)), len(trees))
        self.assertTrue(mask.covers(geo.MultiPoint(trees)))


class FassatalCanopy(unittest.TestCase):
    def test_crown_heights_exclude_buildings_outliers_and_unknown_ground(self):
        ground = np.full((1000, 1000), 1450, dtype=np.float32)
        buildings = ground.copy()
        first = ground.copy()
        first[100:120, 100:120] += 18
        first[108:112, 108:112] += 4
        first[320:350, 600:640] += 9
        buildings[320:350, 600:640] += 9
        first[700, 300] += 30
        ground[600:620, 150:170] = buildings[600:620, 150:170] = 2350
        first[600:620, 150:170] = 2375
        ground[400:440, 400:440] = -9999
        config = dict(area="fassatal", coverage=[0, 0, 500, 500], origin={}, source={})
        layer = vegetation(config, canopy_tile(ground, buildings, first))
        self.assertEqual([(t["point"], t["height"]) for t in layer["trees"]], [([55, 55], 22)])
        mask = geo.Polygon(layer["boundary"][0][0], layer["boundary"][0][1:])
        self.assertFalse(mask.covers(geo.Point(210, 210)))


if __name__ == "__main__":
    unittest.main()
