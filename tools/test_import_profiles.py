"""Offline profile checks. No external files or Geoportal access required."""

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
import rasterio
from shapely.geometry import box

from import_profiles import build, derive, match
from import_fassa_lidar import volumes
from fassa_mosaic import south_tyrol_profiles


MANIFEST = json.loads(Path(__file__).with_name("profiles.json").read_text(encoding="utf-8"))


def fixture(folder, eaves):
    buildings = dict(area=MANIFEST["area"], origin=dict(lon=10.817833, lat=45.782167),
                     buildings=[dict(id="ven-1-1", rings=[[[-5, -5], [5, -5], [5, 5], [-5, 5]]])])
    encoded = json.dumps(buildings).encode()
    (folder / "buildings.bin").write_bytes(encoded)
    parts = {ext: BytesIO() for ext in ("dbf", "shx", "shp")}
    with shapefile.Writer(**parts, shapeType=shapefile.POLYGONZ) as writer:
        for field in ("ID", "CODICE", "UN_VOL_POR", "UN_VOL_EX"):
            writer.field(field, "C")
        writer.field("DATA_CRE", "N", 8)
        for field in ("UN_VOL_AV", "UN_VOL_QB", "UN_VOL_QG"):
            writer.field(field, "N", 12, 2)
        writer.record("44", "020101", "01", "01", 20091119, 3.25, 70, eaves)
        # RDN2008, easting first. Ground vertices on a slope have different Z.
        writer.polyz([[[2908061.832, 5072548.811, 70], [2908061.980, 5072558.807, 71],
                       [2908072.009, 5072558.659, 71], [2908071.861, 5072548.663, 70],
                       [2908061.832, 5072548.811, 70]]])
    archive = folder / MANIFEST["raw"]["file"]
    prefix = "BimAdige_aree/verona_bim_adige_aree/UN_VOL."
    with ZipFile(archive, "w") as data:
        for ext, part in parts.items():
            data.writestr(prefix + ext, part.getvalue())
        data.writestr(prefix + "prj", CRS.from_epsg(7795).to_wkt())
    return dict(MANIFEST, buildingsSha256=sha256(encoded).hexdigest(),
                raw=dict(MANIFEST["raw"], sha256=sha256(archive.read_bytes()).hexdigest()))


class ProfileImport(unittest.TestCase):
    def test_projects_to_the_source_and_uses_the_volume_height_with_rounding_tolerance(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)
            encoded, chosen, _, _ = derive(fixture(path, 73.26), path, path)
            self.assertEqual(chosen, {"ven-1-1": "44"})
            self.assertEqual(json.loads(encoded)["eavesCm"], [["ven-1-1", 325]])

    def test_unverified_or_inconsistent_heights_never_replace_a_package(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)
            package = path / "profiles.bin"
            package.write_bytes(b"previous")
            invalid = fixture(path, 73.27)
            for config, reason in [
                (MANIFEST, "footprint package"),
                (dict(invalid, raw=MANIFEST["raw"]), "source version"),
                (invalid, "Inconsistent eaves height"),
            ]:
                with self.subTest(reason=reason), self.assertRaisesRegex(ValueError, reason):
                    build(config, path, path)
                self.assertEqual(package.read_bytes(), b"previous")

    def test_weighted_median_ignores_neighbours_and_excludes_ambiguous_or_partial_blocks(self):
        footprints = {name: box(x, 0, x + 10, 10) for name, x in
                      [("block", 0), ("partial", 20), ("overlap", 40), ("portico", 60),
                       ("underground", 80), ("missing", 100)]}
        units = [(box(lo, 0, hi, 10), kind, height, str(lo)) for lo, hi, kind, height in [
            (0, 3, "01", 310), (3, 5.5, "01", 500), (5.5, 10, "01", 1000),
            (9.99, 14, "01", 300), (20, 29, "01", 600),
            (40, 46, "01", 420), (45, 50, "01", 1000),
            (60, 70, "03", 400), (80, 90, "08", 500)]]
        rows, _, omitted, counts = match(footprints, units)
        self.assertEqual(rows, [["block", 500]])
        self.assertEqual(counts, dict(candidates=9, volumes=3, multiple=1, profiles=1))
        self.assertEqual(omitted, dict(missing=["missing"], portico=["portico"],
                                       underground=["underground"], ambiguous=["overlap", "partial"]))


class FassatalHeights(unittest.TestCase):
    def test_surface_returns_need_consistent_support_inside_the_house(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)
            ground = np.full((4, 12), 1600, dtype=np.float32)
            delta = np.zeros_like(ground)
            delta[:, :4] = 8
            delta[0, 4:8] = 14
            delta[:, 8:] = [5, 6, 18, 20]
            config = {"raw": {"rasters": ["bz-Terrain-0.tif", "bz-Elevation-0.tif"]}}
            for name, grid in zip(config["raw"]["rasters"], (ground, ground+delta)):
                with rasterio.open(path/name, "w", driver="GTiff", width=12, height=4,
                                   count=1, dtype="float32", crs="EPSG:25832",
                                   transform=rasterio.transform.from_origin(0, 10, 2.5, 2.5)) as dst:
                    dst.write(grid, 1)
            houses = [dict(id=str(x), rings=[list(box(x, 0, x+10, 10).exterior.coords)])
                      for x in (0, 10, 20)]
            self.assertEqual(south_tyrol_profiles(config, path, houses, lambda x, y: (x, y)),
                             {"0": 800})

    def test_only_resolved_steps_divide_a_house_and_missing_returns_leave_no_profile(self):
        x, y = np.meshgrid(np.arange(.25, 20, .5), np.arange(.25, 10, .5))
        terrain = np.full_like(x, 1420)
        houses = [dict(id=key, rings=[[(0, 0), (20, 0), (20, 10), (0, 10)]])
                  for key in ("step", "slope", "absent")]
        scans = {name: np.array([x, y, terrain, terrain + h]).reshape(4, -1)
                 for name, h in [("step", np.where(x < 12, 12, 5)),
                                 ("slope", 6 + .4*x), ("absent", np.where(x < 3, 5, 0))]}
        profiles, parts = volumes(houses, scans)
        self.assertEqual(set(dict(profiles)), {"step", "slope"})
        self.assertEqual(dict(profiles)["step"], 1200)
        self.assertEqual([(p["parent"], p["heightCm"]) for p in parts],
                         [("step", 1200), ("step", 500)])
        self.assertEqual(parts[0]["rings"][0][1], [12, 0])


if __name__ == "__main__":
    unittest.main()
