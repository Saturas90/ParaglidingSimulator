"""Offline tests for the standalone road importer and its packaged controls."""

import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from import_roads import build, convert, verify_positions


ROOT = Path(__file__).resolve().parents[1]
MANIFEST = json.loads((ROOT / "tools/roads.json").read_text(encoding="utf-8"))


def way(wid, points, **tags):
    return dict(type="way", id=wid, nodes=list(range(len(points))), tags=tags,
                geometry=[dict(lon=x / 100000, lat=y / 100000) for x, y in points])


class RoadImport(unittest.TestCase):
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

    def test_independent_wgs84_controls_in_the_shipped_layer(self):
        layer = json.loads((ROOT / "public/areas/monte-baldo/roads.bin").read_bytes())
        results = verify_positions(layer, MANIFEST["checks"])
        self.assertEqual(len(results), 3)
        self.assertLess(max(c["metres"] for c in results), 0.008)


if __name__ == "__main__":
    unittest.main()
