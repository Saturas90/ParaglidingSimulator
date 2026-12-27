"""Merge local canopy and building observations in the simulator's east/north frame."""

from contextlib import ExitStack
from hashlib import file_digest
import math

import numpy as np
import rasterio
from rasterio.transform import Affine
from rasterio.warp import reproject, Resampling, transform_bounds
from rasterio.windows import Window
from shapely import Polygon, contains_xy


def verified(path, digest):
    with path.open("rb") as stream:
        if file_digest(stream, "sha256").hexdigest() != digest:
            raise ValueError(f"Unexpected raster: {path.name}")
    return path


def elevation_pair(ground, surface):
    if (surface.crs.to_epsg() != 25832 or ground.crs != surface.crs
            or surface.shape != ground.shape or surface.transform != ground.transform
            or surface.res != (2.5, 2.5)):
        raise ValueError("Misaligned South Tyrol elevation models")


def south_tyrol_profiles(config, raw, houses, project):
    # A surface model also returns trees. Sample only native pixel centres
    # inside an outline, and require consistent returns over most of it.
    result = {}
    with ExitStack() as stack:
        pairs = []
        for name in config["raw"]["rasters"]:
            if not name.startswith("bz-Terrain-"):
                continue
            pair = [stack.enter_context(rasterio.open(raw / name.replace("Terrain", kind)))
                    for kind in ("Terrain", "Elevation")]
            elevation_pair(*pair)
            pairs.append(pair)
        for house in houses:
            ring = np.asarray(house["rings"][0])
            polygon = Polygon(np.column_stack(project(*ring.T)))
            west, south, east, north = polygon.bounds
            for ground, surface in pairs:
                # Do not extrapolate partial buildings across sheet edges.
                b = ground.bounds
                if west < b.left or east > b.right or south < b.bottom or north > b.top:
                    continue
                x, y = ~ground.transform @ (west, north)
                u, v = ~ground.transform @ (east, south)
                i, j = math.floor(x), math.floor(y)
                window = Window(i, j, math.ceil(u) - i, math.ceil(v) - j)
                row, col = np.indices((window.height, window.width))
                centres = ground.transform @ (col+i+.5, row+j+.5)
                inside = contains_xy(polygon, *centres)
                low = ground.read(1, window=window)[inside]
                high = surface.read(1, window=window)[inside]
                rise = high - low
                keep = (low > 0) & (rise >= 1.8) & (rise < 45)
                if keep.sum() >= max(6, .65 * low.size):
                    bottom, top = np.percentile(rise[keep], [20, 80])
                    if top - bottom < 6:
                        result[house["id"]] = round(float(bottom) * 100)
                break
    return result


def regional_canopy(config, raw, area):
    """Two-metre, south-first cells. Use CHM to distinguish trees from roofs and rock."""
    spec = config["raw"]
    for name, raster in spec["rasters"].items():
        verified(raw / name, raster["sha256"])
    west, south, east, north = config["coverage"]
    shape = ((north-south)//2, (east-west)//2)
    origin = config["origin"]
    frame = (f"+proj=eqc +lat_ts={origin['lat']} +lat_0={origin['lat']} "
             f"+lon_0={origin['lon']} +R=6371000 +units=m")
    transform = Affine(2, 0, west, 0, 2, south)
    heights = np.full(shape, -1, dtype=np.float32)
    for name in spec["rasters"]:
        if name.startswith("bz-"):
            continue
        with rasterio.open(raw / name) as src:
            # The adjacent Mercator sheets have vertical edges in this frame.
            # GDAL's average can spill into a neighbour's last column even
            # on an exact edge. Assign each cell to the sheet under its centre.
            left, _, right, _ = transform_bounds(src.crs, frame, *src.bounds)
            lo, hi = (max(0, min(shape[1], math.ceil((x-west-1)/2))) for x in (left, right))
            if lo >= hi:
                continue
            reproject(rasterio.band(src, 1), heights[:, lo:hi],
                      dst_crs=frame, dst_transform=transform @ Affine.translation(lo, 0),
                      src_nodata=255, init_dest_nodata=False, resampling=Resampling.average)
    if np.count_nonzero(heights < 0) > heights.size * .001:
        raise ValueError("Incomplete canopy mosaic")
    # The two South Tyrol models are co-registered. Their difference alone
    # includes roofs and rock edges. Only blend confirmed crowns below tree line.
    local = np.zeros(shape, dtype=np.uint8)
    for name in spec["rasters"]:
        if not name.startswith("bz-Terrain-"):
            continue
        with rasterio.open(raw / name) as g, rasterio.open(raw / name.replace("Terrain", "Elevation")) as s:
            elevation_pair(g, s)
            terrain = g.read(1)
            rise = s.read(1) - terrain
            valid = (terrain > 0) & (terrain < 2180) & (rise >= 3) & (rise < 42)
            crowns = np.where(valid, rise + .5, 0).astype(np.uint8)
            reproject(crowns, local, src_crs=g.crs, src_transform=g.transform,
                      dst_crs=frame, dst_transform=transform, init_dest_nodata=False)
            del rise, terrain, valid, crowns
    # Apply the same altitude limit as the scenery, even in CHM-only areas.
    source = verified(area / "terrain-30.bin", spec["terrainSha256"])
    grid = np.fromfile(source, "<i2").reshape((north-south)//30+1, (east-west)//30+1)
    x = (2*np.arange(shape[1])+16)//30
    for j in range(0, len(heights), 128):
        block = heights[j:j+128]
        scan = local[j:j+128]
        matched = (scan >= 3) & (block >= 3)
        block[matched] = (block[matched] + scan[matched]) / 2
        rows = (2*(j+np.arange(len(block)))+16)//30
        # The TINITALY package stores decimetres above 1,000 m.
        block[(grid[np.ix_(rows, x)] >= 11800) | (block >= 42)] = 0
    return heights
