import json
from pathlib import Path
from struct import unpack_from
from tempfile import TemporaryDirectory
from unittest.mock import patch

import numpy as np
import rasterio
from rasterio.transform import Affine, from_origin

import import_region as region
from import_area import build


def raster(path, data, transform, crs, nodata=None):
    with rasterio.open(path, "w", driver="GTiff", width=data.shape[1], height=data.shape[0],
                       count=1, crs=crs, transform=transform, dtype=data.dtype, nodata=nodata) as out:
        out.write(data, 1)


def test_landing_field_follows_its_heading():
    with TemporaryDirectory() as tmp:
        path = Path(tmp)
        raster(path / "flat.tif", np.full((61, 61), 100, "float32"),
               from_origin(-152.5, 152.5, 5, 5), "EPSG:3857")
        tile = dict(file="flat.tif", title="flat", datum="local", offset=0, resolution="5",
                    license="fixture")
        for heading, long, short in ((0, (0, 40), (40, 0)), (90, (40, 0), (0, 40))):
            build(dict(area=dict(origin=dict(lat=0, lon=0), datum="test"), tiles=[tile],
                       grids=[[-60, -60, 60, 60, 5], [-120, -120, 120, 120, 15]],
                       meadow=dict(halfWidth=10, halfDepth=45, level=90, fade=20, heading=heading)),
                  path, path)
            grid = np.fromfile(path / "terrain-5.bin", dtype="<i2").reshape(25, 25)
            level = {at: grid[at[1] // 5 + 12, at[0] // 5 + 12] for at in (long, short)}
            assert level[long] == 900 and level[short] == 1000


def test_a_cropped_border_sheet_keeps_its_place():
    with TemporaryDirectory() as tmp:
        path = Path(tmp)
        sheets = path / "sheets"
        sheets.mkdir()
        utm = "EPSG:25832"
        raster(sheets / "600_5250.tif", np.full((1000, 1000), 700, "float32"),
               from_origin(600000, 5251000, 1, 1), utm, -9999)
        # Only the south-western quarter of this sheet was published.
        raster(sheets / "601_5250.tif", np.full((500, 500), 800, "float32"),
               from_origin(601000, 5250500, 1, 1), utm, -9999)
        region.merge_sheets(sheets, path / "merged.tif", 5, 25832)
        with rasterio.open(path / "merged.tif") as merged:
            points = [(600500, 5250500), (601250, 5250250), (601250, 5250750), (601750, 5250250)]
            west, south, east, north = merged.bounds
            values = [float(v[0]) for v in merged.sample(points)]
            assert east - west >= 2000 and north - south >= 1000
            assert values[:2] == [700, 800]
            assert values[2] == values[3] == merged.nodata


def test_trees_stay_off_houses_and_below_the_tree_line():
    with TemporaryDirectory() as tmp:
        path = Path(tmp)
        shape = (100, 100)
        trees = np.full(shape, 20, "uint8")
        trees[50, :40] = 255
        raster(path / "canopy.tif", trees, Affine(2, 0, 0, 0, 2, 0),
               "+proj=eqc +R=6371000 +units=m", 255)
        # The ground rises from 1000 m in the south to 2000 m in the north.
        grid = dict(x=0, y=0, step=30, nx=8, ny=8)
        rise = np.repeat(np.linspace(1000, 2000, 8)[:, None], 8, axis=1)
        spec = dict(coverage=[0, 0, 200, 200], canopy=dict(files=["canopy.tif"], treeLine=1700))
        house = dict(rings=[[[40, 20], [60, 20], [60, 40], [40, 40]]])
        with patch.object(region, "surface", lambda *_: (grid, rise)):
            height = region.canopy(spec, path, None, path, [house])
        assert height[15, 25] == 0  # inside the walls
        assert height[15, 60] == 20
        assert height[95, 60] == 0  # above the tree line
        assert height[50, 10] == -1  # unknown, not a tree of 255 m


def test_vegetation_columns_match_the_trees():
    layer = dict(area="demo", origin=dict(lat=1, lon=2), coverage=[0, 0, 100, 100],
                 boundary=[[[[0, 0], [100, 0], [100, 100]]]],
                 parcels=[dict(id="stand-0", kind="wood", rings=[[[1, 2], [3, 4], [5, 6]]])],
                 trees=[dict(id="crown-1", point=[7, 8], height=12.4),
                        dict(id="crown-2", point=[-9, 10], height=5)])
    data = bytes(region.pack_vegetation(layer))
    assert data[:4] == b"VEG2"
    size, = unpack_from("<I", data, 4)
    assert json.loads(data[8:8+size])["area"] == "demo" and (8 + size) % 4 == 0
    assert unpack_from("<IIII", data, 8 + size) == (1, 1, 4, 2)
    assert unpack_from("<4h", data, 8 + size + 16 + 4 * 4 + 6 * 4) == (7, 8, -9, 10)
    assert data[-3:] == bytes([62, 25, region.KINDS.index("wood")])
    layer["trees"][0]["point"] = [7.5, 8]
    with np.testing.assert_raises_regex(ValueError, "metre grid"):
        region.pack_vegetation(layer)


def test_summer_colours_replace_snow_only_on_the_mountain():
    mosaic = dict(above=[1250, 1650], snow=[165, 205], snowAbove=[1000, 1200],
                  saturation=1, gain=[1, 1, 1], offset=[0, 0, 0])
    flight = np.full((60, 90, 4), 255, np.uint8)
    flight[:, 30:, :3] = (90, 100, 70)
    summer = np.full((60, 90, 4), 255, np.uint8)
    summer[:, :, :3] = (60, 120, 50)
    for level, snow, grass in ((700, 255, 100), (1230, 120, 100), (2000, 120, 120)):
        pixels = flight.copy()
        region.melt(pixels, summer, np.full((60, 90), float(level)), 5, mosaic)
        assert abs(int(pixels[30, 10, 1]) - snow) <= 1
        assert abs(int(pixels[30, 80, 1]) - grass) <= 1
        assert (pixels[:, :, 3] == 255).all()


if __name__ == "__main__":
    for name, test in list(globals().items()):
        if name.startswith("test_"):
            test()
            print("passed", name)
