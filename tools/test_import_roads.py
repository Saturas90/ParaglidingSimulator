"""Offline tests for the standalone road importer and its packaged controls."""

import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import import_fassa_osm
from import_roads import build, convert, verify_positions


ROOT = Path(__file__).resolve().parents[1]
MANIFEST = json.loads((ROOT / "tools/roads.json").read_text(encoding="utf-8"))
FASSA = json.loads((ROOT / "tools/fassa-osm.json").read_text(encoding="utf-8"))


def way(wid, points, **tags):
    return dict(type="way", id=wid, nodes=list(range(len(points))), tags=tags,
                geometry=[dict(lon=x / 100000, lat=y / 100000) for x, y in points])


class RoadImport(unittest.TestCase):
    def test_fassa_separates_closed_houses_from_paths_and_omits_non_buildings(self):
        manifest = dict(FASSA, origin=dict(lat=0, lon=0), coverage=[-10, -10, 10, 10])
        house = way(1, [(1, 1), (2, 1), (2, 2), (1, 1)], building="yes", name="private")
        house["nodes"][-1] = house["nodes"][0]
        buildings, roads = import_fassa_osm.convert(manifest, [
            house, dict(house, id=2, tags=dict(building="ruins")),
            way(3, [(-15, 0), (15, 0)], highway="path"),
            way(4, [(0, 0), (1, 1)], highway="proposed"),
        ])
        self.assertEqual(buildings["buildings"], [
            dict(id="osm-1-1", rings=[[(1.11, 1.11), (2.22, 1.11), (2.22, 2.22)]])
        ])
        self.assertEqual([r["id"] for r in roads["roads"]], ["osm-3-1"])
        # A long access road reaches an outlying settlement. Local trails
        # stay within the existing detail window.
        _, outer = import_fassa_osm.convert(dict(FASSA, origin=manifest["origin"]), [
            way(5, [(4000, 0), (4400, 0)], highway="service", width="3,5 m"),
            way(6, [(4000, 0), (4400, 0)], highway="path"),
        ])
        road, = outer["roads"]
        self.assertEqual(road["width"], 3.5)
        points = road["points"]
        self.assertEqual((points[0], points[-1]), ((4447.8, 0), (4892.58, 0)))
        self.assertTrue(all(y == 0 for x, y in points))
        self.assertTrue(all(0 < b[0]-a[0] <= 250 for a, b in zip(points, points[1:])))
        for invalid in [[house, house], [dict(house, nodes=[1, 2, 3, 4])]]:
            with self.assertRaises(ValueError):
                import_fassa_osm.convert(manifest, invalid)

    def test_clips_without_chords_and_exports_only_visual_attributes(self):
        manifest = dict(MANIFEST, origin=dict(lat=0, lon=0), coverage=[-10, -10, 10, 10])
        line = [(0, 0), (0.001, 0), (1, 0)]
        ways = [
            way(1, [(-15, 2), (15, 2), (15, -2), (-15, -2)], highway="primary",
                bridge="yes", width="5.8", name="not exported"),
            way(2, line, highway="path", width="50", tunnel="building_passage"),
            way(3, line, highway="pedestrian", area="yes"),
            way(4, line, highway="service", access="private"),
            way(5, line, highway="track", access="no"),
            way(6, [(15, 0), (20, 0)], highway="steps"),
        ]
        layer = convert(manifest, ways)
        self.assertEqual(layer["roads"], [
            dict(id="osm-1-1", kind="main", points=[(-10, 2.22), (10, 2.22)],
                 width=5.8, bridge=True, tunnel=False),
            dict(id="osm-1-2", kind="main", points=[(10, -2.22), (-10, -2.22)],
                 width=5.8, bridge=True, tunnel=False),
            dict(id="osm-2-1", kind="path", points=[(0, 0), (1.11, 0)],
                 width=1.0, bridge=False, tunnel=True),
        ])
        self.assertEqual(layer["counts"], dict(
            ways=6, areas=1, restricted=2, outside=1, clipped=1, roads=3, vertices=6,
            metres=41, taggedWidths=2, bridges=2, tunnels=1, main=2, local=0,
            service=0, track=0, path=1, steps=0))
        for invalid in [[ways[0], ways[0]], [dict(ways[0], nodes=[1, 2])]]:
            with self.assertRaises(ValueError):
                convert(manifest, invalid)

    def test_refuses_unreviewed_overpass_data_without_overwriting_the_package(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)
            package = path / "roads.bin"
            package.write_bytes(b"previous")
            (path / MANIFEST["raw"]["file"]).write_bytes(b'{"version":0.6,"elements":[]}')
            with self.assertRaisesRegex(ValueError, "source version"):
                build(MANIFEST, path, path)
            self.assertEqual(package.read_bytes(), b"previous")
            houses = path / "buildings.bin"
            houses.write_bytes(b"houses")
            (path / FASSA["raw"]["file"]).write_bytes(b'{"version":0.6,"elements":[]}')
            with self.assertRaises(ValueError):
                import_fassa_osm.build(FASSA, path, path)
            self.assertEqual(houses.read_bytes(), b"houses")
            self.assertEqual(package.read_bytes(), b"previous")

    def test_independent_wgs84_controls_in_the_shipped_layer(self):
        layer = json.loads((ROOT / "public/areas/monte-baldo/roads.bin").read_bytes())
        results = verify_positions(layer, MANIFEST["checks"])
        self.assertEqual(len(results), 3)
        self.assertLess(max(c["metres"] for c in results), 0.008)


if __name__ == "__main__":
    unittest.main()
