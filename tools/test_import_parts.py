"""Offline tests for shared UN_VOL walls and unchanged parent perimeters."""

import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from shapely import coverage_is_valid, union_all
from shapely.affinity import translate
from shapely.geometry import Polygon

from import_parts import build, partition


FOOTPRINT = [
    [(0, 0), (5, 0), (10, 0), (10, 10), (5, 10), (0, 10)],
    [(3, 3), (3, 7), (5, 7), (7, 7), (7, 3), (5, 3)],
]
REFERENCE = Polygon(FOOTPRINT[0], FOOTPRINT[1:])
TURN = (5.0014, 1.2376)
LEFT = Polygon([(0, 0), (5, 0), TURN, (5, 3), (3, 3), (3, 7), (5, 7), (5, 10), (0, 10)])
RIGHT = Polygon([(5, 0), (10, 0), (10, 10), (5, 10), (5, 7), (7, 7), (7, 3), (5, 3), TURN])


def split(offset=0.012, second=RIGHT, kind="01"):
    units = [(translate(LEFT, xoff=offset), "01", 422, "12", 8312),
             (translate(second, xoff=offset), kind, 891, "42", 7917)]
    return partition("ven-1-1", FOOTPRINT, REFERENCE, units, lambda x, y: (x - offset, y))


class BuildingParts(unittest.TestCase):
    def test_exact_courtyard_and_shared_millimetre_vertex_with_different_bases(self):
        parts, distance = split()
        self.assertAlmostEqual(distance, 0.012)
        self.assertEqual([(p["id"], p["heightCm"], p["baseCm"]) for p in parts],
                         [("vol-12-1", 422, 395), ("vol-42-1", 891, 0)])
        polygons = []
        for part in parts:
            rings = part["rings"]
            self.assertIn((5.001, 1.238), rings[0])
            polygons.append(Polygon(rings[0], rings[1:]))
        self.assertTrue(coverage_is_valid(polygons))
        self.assertTrue(union_all(polygons).equals(REFERENCE))

    def test_rejects_unmatched_overlapping_and_excluded_volumes(self):
        for changes in (dict(offset=0.021), dict(second=LEFT), dict(kind="08")):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                split(**changes)

    def test_changed_profile_package_cannot_replace_the_partition(self):
        config = json.loads(Path(__file__).with_name("parts.json").read_bytes())
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "profiles.bin").write_bytes(b"stale")
            package = root / "parts.bin"
            package.write_bytes(b"previous")
            with self.assertRaisesRegex(ValueError, "Unexpected profiles"):
                build(config, root, root)
            self.assertEqual(package.read_bytes(), b"previous")


if __name__ == "__main__":
    unittest.main()
