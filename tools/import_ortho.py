"""Reproject the pinned, local AGEA WMTS tiles into south-first WebP layers."""

import argparse
from hashlib import sha256
from io import BytesIO
import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from PIL import Image, ImageFilter


def axes(origin, layer):
    # Inverse of sim/geo.ts, followed by GoogleMapsCompatible. Both grids
    # describe *outer* edges. Integer sample indices refer to pixel centres.
    west, south, east, north = layer["coverage"]
    w, h, step = layer["width"], layer["height"], layer["step"]
    if (step <= 0 or not math.isclose(east - west, w * step, abs_tol=1e-8)
            or not math.isclose(north - south, h * step, abs_tol=1e-8)):
        raise ValueError("Invalid ortho extent")
    lat, lon = math.radians(origin["lat"]), math.radians(origin["lon"])
    x = west + (np.arange(w) + 0.5) * step
    y = south + (np.arange(h) + 0.5) * step
    scale = 128 * 2 ** layer["z"]
    u = (1 + (lon + x / (6371000 * math.cos(lat))) / math.pi) * scale - 0.5
    v = (1 - np.arcsinh(np.tan(lat + y / 6371000)) / math.pi) * scale - 0.5
    return u, v


def bounds(u, v):
    # WMTS rows increase southwards. Include the neighbour across a tile
    # boundary even when only needed by the last bilinear interpolation.
    return (math.floor(u[0]) // 256, math.floor(v[-1]) // 256,
            (math.floor(u[-1]) + 1) // 256, (math.floor(v[0]) + 1) // 256)


def sources(manifest, raw):
    primary = set()
    for layer in manifest["layers"]:
        left, top, right, bottom = bounds(*axes(manifest["origin"], layer))
        primary.update((layer["z"], y, x) for y in range(top, bottom + 1)
                       for x in range(left, right + 1))
    # Pin the few 2023 supplements explicitly so the *whole* input can be
    # authenticated before any image is decoded. Check their use below.
    info = manifest["raw"]
    extra = {tuple(key) for key in info["supplements"]}
    if not extra <= primary or len(primary) != info["primaryTiles"]:
        raise ValueError("Unexpected WMTS selection")
    files = {}
    hashes = []
    for year, keys in [(2024, primary), (2023, extra)]:
        for z, y, x in keys:
            path = f"agea/{year}/{z}/{y}/{x}.tile"
            data = (raw / path).read_bytes()
            files[year, z, y, x] = data
            hashes.append((path, sha256(data).hexdigest()))
    lines = "".join(f"{digest}  {path}\n" for path, digest in sorted(hashes))
    if sha256(lines.encode("ascii")).hexdigest() != info["sha256"]:
        raise ValueError("Unexpected WMTS source version")
    return files


def tile(data):
    with Image.open(BytesIO(data), formats=["JPEG", "PNG"]) as image:
        if image.size != (256, 256):
            raise ValueError("Unexpected WMTS tile dimensions")
        return image.convert("RGBA")


def mosaic(files, z, extent):
    left, top, right, bottom = extent
    image = np.empty(((bottom - top + 1) * 256, (right - left + 1) * 256, 4), np.uint8)
    for y in range(top, bottom + 1):
        for x in range(left, right + 1):
            primary = tile(files[2024, z, y, x])
            extra = files.get((2023, z, y, x))
            if (primary.getchannel("A").getextrema()[0] < 255) != (extra is not None):
                raise ValueError("Unexpected 2024 coverage")
            if extra is not None:
                primary = Image.alpha_composite(tile(extra), primary)
            i, j = (x - left) * 256, (y - top) * 256
            image[j:j+256, i:i+256] = np.asarray(primary)
    return image


def resample(image, u, v, fade_fraction=.05):
    # Interpolate premultiplied samples, then restore straight sRGB so that
    # arbitrary RGB under a NoData pixel cannot tint its neighbours.
    w, h = len(u), len(v)
    result = np.empty((h, w, 4), np.uint8)
    x = u.astype(int)
    dx = (u - x)[None, :, None]
    margin = np.minimum(np.arange(w), np.arange(w)[::-1])
    for start in range(0, h, 64):
        rows = np.arange(start, min(start + 64, h))
        y = v[rows, None].astype(int)
        dy = (v[rows, None] - y)[:, :, None]
        rgba = np.zeros((len(rows), w, 4))
        for i, wx in [(x, 1 - dx), (x + 1, dx)]:
            for j, wy in [(y, 1 - dy), (y + 1, dy)]:
                p = image[j, i].astype(float)
                p[:, :, :3] *= p[:, :, 3:]
                rgba += p * (wx * wy)
        alpha = rgba[:, :, 3:]
        np.divide(rgba[:, :, :3], alpha, out=rgba[:, :, :3], where=alpha > 0)
        edge = np.minimum(margin, np.minimum(rows, h - 1 - rows)[:, None])
        t = np.minimum(1, (edge + 0.5) / (fade_fraction * w))
        rgba[:, :, 3] *= t * t * (3 - 2 * t)
        result[rows] = np.rint(rgba).astype(np.uint8)
    return result


def check_position(origin, layer, pixels):
    # Controls surveyed separately with PROJ eqc (sphere R=6371000) and
    # EPSG:3857. Check the nearest local texel and its pre-compression RGB.
    check = layer["check"]
    col, row = check["pixel"]
    west, south, _, _ = layer["coverage"]
    m = 6371000 * math.pi / 180
    x = (check["lon"] - origin["lon"]) * m * math.cos(math.radians(origin["lat"]))
    y = (check["lat"] - origin["lat"]) * m
    if (not 0 <= col < layer["width"] or not 0 <= row < layer["height"]
            or math.floor((x - west) / layer["step"]) != col
            or math.floor((y - south) / layer["step"]) != row
            or pixels[row, col].tolist() != [*check["rgb"], 255]):
        raise ValueError("Control mismatch " + layer["name"])


def reduce_shadows(pixels, step):
    """Reduce baked-in shade on the resampled mosaic, in AGEA sRGB levels."""
    r, g, b, a = np.moveaxis(pixels.astype(np.float32), -1, 0)

    def ramp(value, start, end):
        return np.clip((value - start) / (end - start), 0, 1)

    # Green varies least with the blue skylight cast. Average premultiplied
    # green and coverage together, excluding NoData from both neighbourhoods.
    field = Image.fromarray(np.stack((g * a / 255, a), axis=-1).round().astype(np.uint8))

    def mean_green(metres):
        blurred = field.filter(ImageFilter.GaussianBlur(metres / step))
        value, weight = np.moveaxis(np.asarray(blurred, np.float32), -1, 0)
        return np.divide(value * 255, weight, out=g.copy(), where=weight > 32)

    # The ridge casts deep, almost neutral shade at launch and distinctly
    # blue shade nearer the lake. Exclude strongly green foliage and other
    # saturated colours, which can be dark even under direct illumination.
    green = np.minimum(g - r, g - b)
    deep = ramp(g, 128, 64) * ramp(b - g, -25, -10) * ramp(green, 18, 10)
    blue = ramp(g, 160, 90) * ramp(b - r, 5, 24) * ramp(b - g, -14, 0)
    shade = np.maximum(deep, blue) * ramp(g, 5, 32) * (a > 0)
    shade *= ramp(r / np.maximum(g, 1), .48, .61) * ramp(b - r, 63, 45) * ramp(r - g, 25, 5)

    # Lift small shadows more against bright surroundings. Retain fine
    # contrast, limiting the detail term at strong edges to avoid halos.
    near, broad = mean_green(10), mean_green(64)
    detail = np.clip(1.25 * (g - near), -6, 9)
    lift = np.clip(.50 * (120 - g) + .15 * (broad - g) + detail, 0, 56)
    warmth = 7 + 19 * ramp(broad, 131, 75)
    r += shade * (lift + .72 * np.clip(g - r - 8, -1, 19))
    b += shade * (lift - .84 * np.maximum(b - g + warmth, 0))
    g += shade * lift
    pixels[:, :, :3] = np.stack((r, g, b), axis=-1).round().clip(0, 255).astype(np.uint8)


def encode(origin, layer, files):
    u, v = axes(origin, layer)
    extent = bounds(u, v)
    image = mosaic(files, layer["z"], extent)
    # Each 3168 m tile extends 105.6 m beyond its cell on all sides.
    # Only taper this overlap so the complete cell remains opaque.
    tiled = layer.get("tile", False)
    pixels = resample(image, u - 256 * extent[0], v - 256 * extent[1],
                      1 / 30 if tiled else .05)
    check_position(origin, layer, pixels)
    reduce_shadows(pixels, layer["step"])
    stream = BytesIO()
    Image.fromarray(pixels).save(stream, "WEBP", quality=layer.get("quality", 91),
                                 alpha_quality=100, method=6)
    return stream.getvalue()


def build(manifest, raw, output):
    source = manifest["source"]
    if (source["license"] != "CC BY 4.0" or not source["title"] or not source["url"]
            or not source["licenseText"] or not source["metadata"]["2024"]
            or not source["metadata"]["2023"]):
        raise ValueError("Require the reviewed licence and provenance")
    files = sources(manifest, raw)
    package = bytearray()
    for layer in manifest["layers"]:
        image = encode(manifest["origin"], layer, files)
        if layer["offset"] != len(package) or layer["bytes"] != len(image):
            raise ValueError("Unexpected WebP layout " + layer["name"])
        package.extend(image)
    digest = sha256(package).hexdigest()
    if len(package) != manifest["bytes"] or digest != manifest["packageSha256"]:
        raise ValueError("Unexpected ortho package")
    output.mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory(dir=output) as temp:
        path = Path(temp) / "ortho.bin"
        path.write_bytes(package)
        path.replace(output / path.name)
    print(json.dumps(dict(source=source, raw=manifest["raw"], layers=manifest["layers"],
                          sha256=digest, bytes=len(package)), indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("config", "raw", "output"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    build(json.loads(args.config.read_text(encoding="utf-8")), args.raw, args.output)
