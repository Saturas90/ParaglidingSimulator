"""Offline tests of the AGEA import and shipped orthophotos."""

from contextlib import redirect_stdout
from hashlib import sha256
from io import BytesIO, StringIO
import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import numpy as np
from PIL import Image
from shapely import box, union_all

from import_ortho import build, encode, reduce_shadows


ROOT = Path(__file__).resolve().parents[1]
MANIFEST = json.loads((ROOT / "tools/ortho.json").read_text(encoding="utf-8"))


def fixture(folder):
    # One WMTS texel per output pixel at the equator. The central output
    # sample sits exactly between the four corner pixels of four tiles.
    step = math.tau * 6371000 / (256 * 2**18)
    radius = 64.5 * step
    origin = dict(lat=0, lon=0)
    layer = dict(name="test", coverage=[-radius, -radius, radius, radius],
                 step=step, width=129, height=129, z=18, offset=0,
                 check=dict(lon=0, lat=0, pixel=[64, 64], rgb=[110, 80, 50]))
    tiles = {}
    lines = []
    for year, dx, dy, color in [
        (2024, -1, -1, (220, 0, 0, 255)),    # NW
        (2024, 0, -1, (0, 0, 200, 255)),     # NE
        (2024, -1, 0, (253, 253, 253, 0)),   # SW
        (2024, 0, 0, (220, 160, 0, 255)),    # SE
        (2023, -1, 0, (0, 160, 0, 255)),
    ]:
        image = Image.new("RGBA", (256, 256), color)
        if year == 2023:
            image.paste((255, 0, 255, 0), (220, 20, 240, 40))
        if color[3] == 0:
            image.paste((190, 190, 190, 255), (200, 40, 218, 58))
        x, y = 131072 + dx, 131072 + dy
        rel = f"agea/{year}/18/{y}/{x}.tile"
        path = folder / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        image.save(path, format="PNG")
        data = tiles[year, 18, y, x] = path.read_bytes()
        lines.append((rel, sha256(data).hexdigest()))
    digest = sha256("".join(f"{h}  {p}\n" for p, h in sorted(lines)).encode()).hexdigest()
    raw = dict(primaryTiles=4, supplements=[[18, 131072, 131071]], sha256=digest)
    package = encode(origin, layer, tiles)
    layer["bytes"] = len(package)
    return dict(MANIFEST, origin=origin, layers=[layer], raw=raw, bytes=len(package),
                packageSha256=sha256(package).hexdigest())


class OrthoImport(unittest.TestCase):
    def test_shadows_lose_contrast_and_blue_cast_but_keep_fine_detail(self):
        # A narrow cast shadow on grass and a broad blue hillside shadow.
        pixels = np.full((16, 600, 4), [156, 162, 98, 255], np.uint8)
        pixels[:, 100:104, :3] = [44, 54, 46]
        pixels[:, 200:, :3] = [47, 70, 92]
        pixels[:, 400, :3] += 4
        pixels[:, :3, :3] = [[32, 54, 31], [163, 96, 68], [62, 119, 130]]
        original = pixels.copy()
        reduce_shadows(pixels, 1)
        np.testing.assert_array_equal(pixels[:, :100], original[:, :100])
        self.assertTrue(74 < pixels[8, 102, 1] < pixels[8, 99, 1])
        r, g, b = pixels[8, 399, :3].astype(int)
        self.assertGreater(g, 85)
        self.assertLess(abs(b - r), 16)
        self.assertGreater(pixels[8, 400, 1], g)

    def test_shadow_neighbourhoods_ignore_hidden_colours_and_preserve_coverage(self):
        pixels = np.full((32, 96, 4), [47, 70, 92, 255], np.uint8)
        pixels[:, :32] = [0, 0, 0, 0]
        pixels[:, 32, 3] = 128
        alpha = pixels[:, :, 3].copy()
        other = pixels.copy()
        other[:, :32, :3] = 255
        for image in (pixels, other):
            reduce_shadows(image, 2.4)
            np.testing.assert_array_equal(image[:, :, 3], alpha)
        np.testing.assert_array_equal(pixels[:, 32:], other[:, 32:])

    def test_south_first_bilinear_join_and_nodata_in_both_years(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            with redirect_stdout(StringIO()):
                build(fixture(folder), folder, folder)
            with Image.open(folder / "ortho.bin") as image:
                pixels = np.asarray(image)
        for col, row, rgb in [
            (30, 95, [220, 0, 0]), (95, 95, [0, 0, 200]), (95, 30, [220, 160, 0]),
            (45, 50, [0, 160, 0]), (16, 16, [190, 190, 190]),
        ]:
            np.testing.assert_allclose(pixels[row, col], [*rgb, 255], atol=8)
        self.assertEqual(pixels[32, 32, 3], 0)
        self.assertEqual(pixels[32, 28, 3], 128)

    def test_invalid_input_or_output_leaves_previous_package_intact(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            previous = folder / "ortho.bin"
            previous.write_bytes(b"previous")
            for change, reason in [
                ("license", "licence"), ("swap", "source version"),
                ("control", "Control mismatch"), ("output", "Unexpected ortho package"),
            ]:
                with self.subTest(change=change):
                    config = fixture(folder)
                    if change == "license":
                        config["source"] = dict(config["source"], license="")
                    elif change == "swap":
                        a, b = sorted((folder / "agea/2024/18/131071").iterdir())
                        left, right = a.read_bytes(), b.read_bytes()
                        a.write_bytes(right)
                        b.write_bytes(left)
                    elif change == "control":
                        config["layers"][0]["check"]["lat"] += 0.0001
                    else:
                        config["packageSha256"] = "stale"
                    with self.assertRaisesRegex(ValueError, reason):
                        build(config, folder, folder)
                    self.assertEqual(previous.read_bytes(), b"previous")

    def test_fassa_detail_interiors_cover_the_flight_grid_without_holes(self):
        manifest = json.loads((ROOT / "tools/fassa-ortho.json").read_bytes())
        area = ROOT / "public/areas/fassatal"
        grid = next(g for g in json.loads((area / "area.json").read_bytes())["grids"]
                    if g["file"] == "terrain-30.bin")
        extent = box(grid["x"], grid["y"], grid["x"] + (grid["nx"]-1)*grid["step"],
                     grid["y"] + (grid["ny"]-1)*grid["step"])
        cells = []
        with (area / "ortho.bin").open("rb") as package:
            for layer in manifest["layers"]:
                if not layer.get("tile"):
                    continue
                self.assertLessEqual(layer["step"], 1.65)
                package.seek(layer["offset"])
                with Image.open(BytesIO(package.read(layer["bytes"]))) as image:
                    self.assertEqual(image.size, (layer["width"], layer["height"]))
                    margin = image.width // 30
                    core = image.getchannel("A").crop((margin, margin, image.width-margin, image.height-margin))
                    self.assertEqual(core.getextrema(), (255, 255), layer["name"])
                w, s, e, n = layer["coverage"]
                edge = margin * layer["step"]
                cells.append(box(w+edge, s+edge, e-edge, n-edge))
        self.assertTrue(union_all(cells, grid_size=.001).covers(extent))

    def test_shipped_layers_cover_every_control_and_fade_only_at_the_edge(self):
        package = (ROOT / "public/areas/monte-baldo/ortho.bin").read_bytes()
        self.assertEqual(sha256(package).hexdigest(), MANIFEST["packageSha256"])
        for layer in MANIFEST["layers"]:
            start = layer["offset"]
            with Image.open(BytesIO(package[start:start + layer["bytes"]])) as image:
                self.assertEqual(image.size, (layer["width"], layer["height"]))
                self.assertEqual((image.format, image.mode), ("WEBP", "RGBA"))
                pixels = np.asarray(image)
            control = layer["check"]
            x, y = control["pixel"]
            # The importer checks the original RGB before reducing shadows.
            expected = control.get("correctedRgb", control["rgb"])
            np.testing.assert_allclose(pixels[y, x], [*expected, 255], atol=10)
            width = layer["width"]
            edge = math.ceil(width * 0.05)
            alpha = pixels[:, :, 3]
            self.assertTrue(np.all(alpha[edge:-edge, edge:-edge] == 255))
            for band in [alpha[0], alpha[-1], alpha[:, 0], alpha[:, -1]]:
                self.assertEqual(band.max(), 0)
            self.assertTrue(120 < alpha[edge // 2, width // 2] < 140)


if __name__ == "__main__":
    unittest.main()
