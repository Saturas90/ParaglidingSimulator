"""Offline tests using synthetic WFS features and the shipped package."""

import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from shapely import STRtree
from shapely.geometry import Polygon

from import_buildings import build, convert, verify_positions


ROOT = Path(__file__).resolve().parents[1]
MANIFEST = json.loads((ROOT / "tools/buildings.json").read_text(encoding="utf-8"))


class BuildingImport(unittest.TestCase):
    def test_complete_parts_keep_courtyards_and_record_omissions(self):
        config = dict(MANIFEST, origin=dict(lat=0, lon=0), coverage=[-10, -10, 10, 10],
                      displayOmissions=dict(flight=["ven-77-5"], water=[]))

        def square(lo, hi):
            return [[x / 100000, y / 100000, 0]
                    for x, y in [(lo, lo), (lo, hi), (hi, hi), (hi, lo), (lo, lo)]]

        broken = square(2, 4)
        broken[1], broken[2] = broken[2], broken[1]
        parts = [[square(-4, 4), square(-1, 1)], [square(8, 12)], [square(12, 14)],
                 [broken], [square(5, 7)], [square(7, 7.00001)]]
        feature = dict(id="edifici_veneto_feb2022.77", properties=dict(anno_agg="2009-01-01"),
                       geometry=dict(type="MultiPolygon", coordinates=parts))
        collection = dict(type="FeatureCollection", totalFeatures=1, features=[feature],
                          crs=dict(properties=dict(name="urn:ogc:def:crs:EPSG::4326")))
        layer, counts = convert(config, collection)
        self.assertEqual(counts, dict(features=1, buildings=2, outside=1, boundary=1,
                                      invalid=2, holes=1, vertices=12))
        self.assertEqual(layer["counts"], counts)
        self.assertEqual(layer["displayOmissions"], config["displayOmissions"])
        self.assertEqual([b["id"] for b in layer["buildings"]], ["ven-77-1", "ven-77-5"])
        outer, hole = layer["buildings"][0]["rings"]
        polygon = Polygon(outer, [hole])
        self.assertTrue(polygon.exterior.is_ccw)
        self.assertFalse(polygon.interiors[0].is_ccw)
        self.assertNotEqual(outer[0], outer[-1])
        self.assertEqual(outer[0], (-4.45, -4.45))
        with self.assertRaises(ValueError):
            convert(config, dict(collection, totalFeatures=2))
        for water in [["ven-77-5"], ["ven-77-2"]]:
            with self.subTest(water=water), self.assertRaisesRegex(ValueError, "display omission"):
                convert(dict(config, displayOmissions=dict(flight=["ven-77-5"], water=water)),
                        collection)

    def test_unreviewed_data_cannot_replace_the_offline_package(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)
            (path / MANIFEST["raw"]["file"]).write_bytes(b"{}")
            package = path / "buildings.bin"
            package.write_bytes(b"previous")
            with self.assertRaisesRegex(ValueError, "source version"):
                build(MANIFEST, path, path)
            self.assertEqual(package.read_bytes(), b"previous")

    def test_packaged_geometry_and_independent_wgs84_controls(self):
        fassa = json.loads((ROOT / "tools/fassa-osm.json").read_bytes())
        for area, manifest in [("monte-baldo", MANIFEST), ("fassatal", fassa["buildings"])]:
            with self.subTest(area=area):
                self.check_geometry(ROOT / "public/areas" / area, manifest)

    def check_geometry(self, folder, manifest):
        layer = json.loads((folder / "buildings.bin").read_bytes())
        checks = verify_positions(layer, manifest["checks"])
        self.assertEqual(len(checks), 3 if folder.name == "monte-baldo" else 6)
        self.assertLess(max(c["metres"] for c in checks), 0.008)
        target = Polygon(json.loads((folder / "area.json").read_bytes())["task"]["polygon"])
        shapes = [Polygon(b["rings"][0], b["rings"][1:]) for b in layer["buildings"]]
        index = STRtree(shapes)
        self.assertFalse(index.query(target, predicate="intersects").size)
        for i, shape in enumerate(shapes):
            self.assertTrue(shape.is_valid and not shape.is_empty)
            for j in index.query(shape, predicate="intersects"):
                if j < i:
                    self.assertEqual(shape.intersection(shapes[j]).area, 0)


if __name__ == "__main__":
    unittest.main()
