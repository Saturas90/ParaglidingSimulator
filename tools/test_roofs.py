"""Offline geometry, provenance and reproducibility checks for ROF1."""

import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from generate_roofs import build, roof


ROOT = Path(__file__).resolve().parents[1]
MANIFEST = json.loads((ROOT / "tools/roofs.json").read_text(encoding="utf-8"))
AREA = ROOT / "public/areas/monte-baldo"


class RoofGeneration(unittest.TestCase):
    def test_equal_slopes_meet_at_the_expected_hip_and_ridge(self):
        rectangle = [(0, 0), (12, 0), (12, 8), (0, 8)]
        nodes, faces = roof([rectangle])
        self.assertEqual(nodes, [(4000, 4000, 4000), (8000, 4000, 4000)])
        self.assertEqual(faces, [[1, 0], [1], [0, 1], [0]])

    def test_distinguishes_touching_courtyards_from_invalid_geometry(self):
        outer = [(0, 0), (16, 0), (16, 16), (0, 16)]
        a = [(3, 3), (3, 6), (6, 6), (6, 3)]
        b = [(6, 6), (6, 9), (9, 9), (9, 6)]
        nodes, faces = roof([outer, a, b])
        self.assertEqual(len(faces), 12)
        self.assertTrue(all(t > 0 for x, y, t in nodes))
        self.assertEqual(a[2], b[0])
        with self.assertRaisesRegex(ValueError, "Invalid footprint"):
            roof([outer, a, a])

    def test_foreign_source_cannot_replace_the_package(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)
            package = path / "roofs.bin"
            package.write_bytes(b"previous")
            source = path / "buildings.bin"
            source.write_bytes(b"{}")
            with self.assertRaisesRegex(ValueError, "Unexpected building package"):
                build(MANIFEST, source, path)
            self.assertEqual(package.read_bytes(), b"previous")

    def test_rebuilds_every_plane_and_courtyard_from_the_shipped_footprints(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)
            build(MANIFEST, AREA / "buildings.bin", path)
            self.assertEqual((path / "roofs.bin").read_bytes(),
                             (AREA / "roofs.bin").read_bytes())
            parts = json.loads((ROOT / "tools/part-roofs.json").read_bytes())
            build(parts, AREA / "parts.bin", path)
            self.assertEqual((path / "part-roofs.bin").read_bytes(),
                             (AREA / "part-roofs.bin").read_bytes())
            self.assertEqual((path / "roofs.bin").read_bytes(),
                             (AREA / "roofs.bin").read_bytes())


if __name__ == "__main__":
    unittest.main()
