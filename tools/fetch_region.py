"""Download the public source data of a region into a local raw folder.

Only the files named by the region's manifest are requested. Existing files
are kept, so an interrupted run continues where it stopped.
"""

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import math
from pathlib import Path
import threading
import time

import numpy as np
import rasterio
from rasterio.transform import Affine, from_origin
from rasterio.vrt import WarpedVRT
from rasterio.warp import Resampling, transform_bounds

import import_ortho

AGENT = "area-import/1.0"
local = threading.local()


def fetch(url, path, *, missing=False):
    """Return False when the publisher has no such sheet."""
    if path.exists():
        return path.stat().st_size > 0
    # Only downloads need this package, not the importer and its tests.
    import requests
    session = getattr(local, "session", None)
    if session is None:
        session = local.session = requests.Session()
        session.headers["User-Agent"] = AGENT
    for attempt in range(4):
        try:
            reply = session.get(url, timeout=(8, 60))
            if missing and reply.status_code == 404:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(b"")
                return False
            reply.raise_for_status()
            path.parent.mkdir(parents=True, exist_ok=True)
            part = path.with_name(path.name + ".part")
            part.write_bytes(reply.content)
            part.replace(path)
            return True
        except requests.RequestException:
            if attempt == 3:
                raise
            time.sleep(1 + 2 * attempt)


def parallel(jobs, label, workers=8):
    start = time.time()
    with ThreadPoolExecutor(workers) as pool:
        done = list(pool.map(lambda job: fetch(*job[:2], missing=len(job) > 2), jobs))
    print(label, sum(done), "of", len(jobs), "files", round(time.time() - start), "s", flush=True)
    return done


def frame(origin):
    # The spherical local east/north projection of sim/geo.ts.
    return (f"+proj=eqc +lat_ts={origin['lat']} +lat_0={origin['lat']} "
            f"+lon_0={origin['lon']} +R=6371000 +units=m")


def extent(origin, box, crs, margin):
    west, south, east, north = box
    return transform_bounds(frame(origin), crs, west - margin, south - margin,
                            east + margin, north + margin, densify_pts=51)


def tile_keys(origin, layers):
    """Every (z, y, x) that the layers touch."""
    return sorted({(layer["z"], y, x) for layer in layers
                   for left, top, right, bottom in [import_ortho.bounds(
                       *import_ortho.axes(origin, layer))]
                   for y in range(top, bottom + 1) for x in range(left, right + 1)})


def imagery(spec, raw):
    if "summer" in spec:
        mosaic = spec["summer"]
        parallel([(mosaic["tiles"].format(z=z, y=y, x=x),
                   raw / mosaic["id"] / f"{z}/{y}/{x}.tile") for z, y, x in tile_keys(
                       spec["origin"], [dict(layer, z=mosaic["z"]) for layer in spec["layers"]])],
                 "imagery " + mosaic["id"])
    keys = tile_keys(spec["origin"], spec["layers"])
    primary, *others = spec["providers"]
    pending = keys
    for provider in (primary, *others):
        parallel([(provider["tiles"].format(z=z, y=y, x=x),
                   raw / provider["id"] / f"{z}/{y}/{x}.tile", True) for z, y, x in pending],
                 "imagery " + provider["id"])
        pending = [key for key in pending if not opaque(raw / provider["id"], key)]
    if pending:
        print("incomplete imagery", len(pending), pending[:5])


def opaque(root, key):
    path = root / "{}/{}/{}.tile".format(*key)
    data = path.read_bytes()
    return bool(data) and import_ortho.tile(data).getchannel("A").getextrema()[0] == 255


def window(url, path, crs, transform, width, height, dtype, nodata, resampling, whole):
    """Save only the part of a large cloud-optimised raster that is needed."""
    if path.exists():
        return
    start = time.time()
    source = "/vsicurl/" + url
    if whole:
        # Many single range requests are unreliable. Fetch a small file once.
        source = path.parent / "whole" / url.rsplit("/", 1)[-1]
        fetch(url, source)
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_TIMEOUT="60",
                      GDAL_HTTP_CONNECTTIMEOUT="8", GDAL_HTTP_MAX_RETRY="3",
                      GDAL_HTTP_USERAGENT=AGENT, GDAL_NUM_THREADS="4",
                      CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif"):
        with rasterio.open(source) as src, WarpedVRT(
                src, crs=crs, transform=transform, width=width, height=height,
                nodata=nodata, resampling=resampling) as view:
            data = view.read(1).astype(dtype)
    part = path.with_suffix(".part")
    with rasterio.open(part, "w", driver="GTiff", width=width, height=height, count=1,
                       dtype=dtype, crs=crs, transform=transform, nodata=nodata,
                       compress="deflate", tiled=True) as out:
        out.write(data, 1)
    part.replace(path)
    print(path.name, round(100 * float(np.mean(data != nodata)), 1), "% covered",
          round(time.time() - start), "s", flush=True)


def rasters(spec, raw):
    origin = spec["origin"]
    jobs = []
    for item in spec.get("windows", []):
        if item["frame"] == "local":
            # South-first cells of the canopy layer, aligned with the game.
            west, south, east, north = item["box"]
            step = item["step"]
            crs, transform = frame(origin), Affine(step, 0, west, 0, step, south)
            size = ((east - west) // step, (north - south) // step)
        else:
            crs, step = item["frame"], item["step"]
            left, bottom, right, top = extent(origin, item["box"], crs, 3 * step)
            left, top = math.floor(left / step) * step, math.ceil(top / step) * step
            transform = from_origin(left, top, step, step)
            size = (math.ceil((right - left) / step), math.ceil((top - bottom) / step))
        jobs.append((item["url"], raw / item["file"], crs, transform, *size, item["dtype"],
                     item["nodata"], Resampling[item["resampling"]], item.get("whole", False)))
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(lambda job: window(*job), jobs))


def sheets(spec, raw):
    for item in spec.get("sheets", []):
        left, bottom, right, top = extent(spec["origin"], item["box"], item["crs"], 40)
        size = item["size"]
        parallel([(item["url"].format(e=e, n=n), raw / item["folder"] / f"{e}_{n}{item['suffix']}", True)
                  for e in range(int(left // 1000) // size * size, int(right // 1000) + 1, size)
                  for n in range(int(bottom // 1000) // size * size, int(top // 1000) + 1, size)],
                 item["folder"], 6)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("config", type=Path)
    parser.add_argument("raw", type=Path)
    parser.add_argument("parts", nargs="*", default=["map", "sheets", "rasters", "imagery"])
    args = parser.parse_args()
    spec = json.loads(args.config.read_text(encoding="utf-8"))
    args.raw.mkdir(parents=True, exist_ok=True)
    for part in args.parts:
        if part == "map":
            print("map", fetch(spec["osm"]["url"], args.raw / spec["osm"]["file"]), flush=True)
        else:
            dict(sheets=sheets, rasters=rasters, imagery=imagery)[part](spec, args.raw)


if __name__ == "__main__":
    main()
