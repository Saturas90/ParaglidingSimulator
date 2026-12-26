import json
from pathlib import Path
from tempfile import TemporaryDirectory
import numpy as np
import rasterio
from import_area import build


def test_import():
    with TemporaryDirectory() as tmp:
        path = Path(tmp)
        tiles = []
        for i, step in enumerate([5, 15]):
            file = str(i)+'.tif'
            arr = np.full((41,41), 50-i, dtype='float32')
            if i == 0:
                arr[19:22,19:22] = -999
            with rasterio.open(path/file, 'w', driver='GTiff', width=41, height=41,
                               count=1, crs='EPSG:3857', nodata=-999, dtype='float32',
                               transform=rasterio.transform.from_origin(-20.5*step,20.5*step,step,step)) as dst:
                dst.write(arr, 1)
            tiles.append(dict(file=file, title=file, datum='local', offset=i, resolution=str(step),license='fixture'))
        log = build(dict(area=dict(origin=dict(lat=0,lon=0),datum='test'),tiles=tiles,
                         grids=[[-60,-60,60,60,5],[-120,-120,120,120,15]]),path,path)
        assert log[1]['samples']['1.tif'] > 0
        for step in (5,15):
            assert (np.fromfile(path/f'terrain-{step}.bin',dtype='<i2') == 500).all()

        # A peak beyond signed int16 decimetres and a level game landing.
        for tile in tiles:
            tile['offset'] += 3290
        build(dict(area=dict(origin=dict(lat=0,lon=0),datum='test',heightOffset=1000),
                   tiles=tiles,grids=[[-60,-60,60,60,5],[-120,-120,120,120,15]],
                   meadow=dict(halfWidth=10,halfDepth=10,level=3338,fade=20)),path,path)
        grid = np.fromfile(path/'terrain-5.bin',dtype='<i2').reshape(25,25)
        assert grid[0,0] == 23400 and grid[12,12] == 23380


def test_relative_relief():
    with TemporaryDirectory() as tmp:
        path = Path(tmp)
        grid = np.arange(-150, 151, 5)
        x, y = np.meshgrid(grid, grid[::-1])
        spacing = 5 / (np.pi * 6371000 / 180)
        half = len(grid)*spacing/2

        def write(file, z):
            with rasterio.open(path/file, 'w', driver='GTiff', width=len(grid), height=len(grid),
                               count=1, crs='EPSG:4326', nodata=-999, dtype='float32',
                               transform=rasterio.transform.from_origin(-half, half, spacing, spacing)) as dst:
                dst.write(z.astype('float32'), 1)

        def read(step):
            n = {5: 37, 15: 17}[step]
            return np.fromfile(path/f'terrain-{step}.bin', dtype='<i2').reshape(n, n)

        base = 100 + x/10 + y/5
        peak = 12 * np.exp(-((x-20)**2+y**2)/100)
        hole = (x+20)**2+y**2 < 100
        write('base.tif', base)
        source = dict(file='base.tif', title='base', license='fixture',
                      datum='local', offset=0, resolution='5 m')
        extra = dict(file='detail.tif', title='detail', license='fixture',
                     datum='other MSL', resolution='5 m')
        cfg = dict(area=dict(origin=dict(lat=0, lon=0), datum='local'), tiles=[source],
                   grids=[[-90,-90,90,90,5], [-120,-120,120,120,15]],
                   relief=dict(tiles=[extra], sigma=20, fade=15))
        for offset in (0, 48):
            write('detail.tif', np.where(hole, -999, base+peak+offset))
            log = build(cfg, path, path)
            fine, coarse = read(5), read(15)
            if offset == 0:
                reference = fine
            else:
                # A constant shift of the detail datum cannot change the gameplay surface.
                np.testing.assert_array_equal(fine, reference)
        assert fine[18, 22] > 1100
        assert fine[18, 14] == 980
        assert log[1]['relief']['samples']['detail'] < fine.size
        assert log[1]['relief']['transition'] > 0
        assert log[1]['nearest'] == 0
        # All four edges must agree with the parent between parent vertices too.
        for child, parent in ((fine, coarse), (fine.T, coarse.T)):
            for i, j in ((0, 2), (-1, -3)):
                expected = np.interp(np.arange(37), np.arange(0, 37, 3), parent[j, 2:-2])
                np.testing.assert_allclose(child[i], expected, atol=0.5)

        write('detail.tif', np.full_like(base, -999))
        log = build(cfg, path, path)
        assert log[1]['relief']['baseOnly'] == fine.size
        np.testing.assert_array_equal(read(5), np.rint(base[::-1][12:-12, 12:-12]*10))
        assert [s['title'] for s in json.loads((path/'area.json').read_text())['sources']] == ['base']
        extra['sha256'] = '0'*64
        with np.testing.assert_raises_regex(ValueError, 'Unexpected source version'):
            build(cfg, path, path)
        del extra['sha256']
        extra['license'] = ' '
        with np.testing.assert_raises_regex(ValueError, 'rights'):
            build(cfg, path, path)


if __name__ == '__main__':
    test_import()
    test_relative_relief()
