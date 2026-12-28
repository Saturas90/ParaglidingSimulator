import baldo from "../../tools/ortho.json";
import fassa from "../../tools/fassa-ortho.json";
import { contains, type Terrain } from "../sim/area";

export type PhotoTile = {
  coverage: number[];
  open: () => Promise<ImageBitmap>;
};

export type OrthoData = {
  coverage: number[];
  width: number;
  height: number;
  pixels: Uint8Array<ArrayBuffer>;
}[] & { tiles?: PhotoTile[] };

async function verifiedCopy(bytes: ArrayBuffer, terrain: Terrain) {
  const manifest = terrain.area.id === fassa.area ? fassa : baldo;
  if (bytes.byteLength !== manifest.bytes)
    throw Error("Unexpected ortho package length");
  const grid = terrain.grids.at(-1);
  if (
    terrain.area.id !== manifest.area ||
    terrain.area.origin.lat !== manifest.origin.lat ||
    terrain.area.origin.lon !== manifest.origin.lon ||
    !grid
  )
    throw Error("Ortho does not match terrain");
  // Hold a private snapshot across the digest and the asynchronous decodes.
  const copy = bytes.slice(0);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", copy));
  const hash = Array.from(digest, (n) => n.toString(16).padStart(2, "0")).join(
    "",
  );
  if (hash !== manifest.packageSha256)
    throw Error("Unexpected ortho package content");
  const view = new DataView(copy);
  let end = 0;
  for (const layer of manifest.layers) {
    const { offset, bytes, width, height, step } = layer;
    const [west, south, east, north] = layer.coverage;
    if (
      !contains(grid, west, south) ||
      !contains(grid, east, north) ||
      Math.abs(east - west - width * step) > 1e-8 ||
      Math.abs(north - south - height * step) > 1e-8
    )
      throw Error("Ortho extent does not match terrain");
    // Each WebP is one complete RIFF file with its own little-endian size.
    if (offset !== end || view.getUint32(offset + 4, true) + 8 !== bytes)
      throw Error("Invalid ortho layer boundary");
    end += bytes;
  }
  if (end !== copy.byteLength) throw Error("Incomplete ortho layout");
  return { copy, layers: manifest.layers };
}

// Node validates the same pinned package without allocating a browser canvas.
export async function verifyOrtho(bytes: ArrayBuffer, terrain: Terrain) {
  await verifiedCopy(bytes, terrain);
}

// A phone shares its memory with the browser. Half the resolution of the
// largest sheets saves three quarters of theirs. Finer ones stay complete.
const compactEdge = 2048;
function shrink(width: number, height: number, compact: boolean) {
  const half = compact && Math.max(width, height) > compactEdge;
  const factor = half ? 2 : 1;
  return { width: width / factor, height: height / factor, half };
}

async function bitmapWebP(
  bytes: Uint8Array<ArrayBuffer>,
  width: number,
  height: number,
  premultiplyAlpha: "premultiply" | "none",
  resize = false,
) {
  const bitmap = await createImageBitmap(
    new Blob([bytes], { type: "image/webp" }),
    {
      colorSpaceConversion: "none",
      premultiplyAlpha,
      ...(resize && {
        resizeWidth: width,
        resizeHeight: height,
        resizeQuality: "medium",
      }),
    },
  );
  if (bitmap.width !== width || bitmap.height !== height) {
    bitmap.close();
    throw Error("Unexpected ortho dimensions");
  }
  return bitmap;
}

async function decodeWebP(
  bytes: Uint8Array<ArrayBuffer>,
  width: number,
  height: number,
  resize = false,
) {
  const bitmap = await bitmapWebP(bytes, width, height, "none", resize);
  try {
    const context = new OffscreenCanvas(width, height).getContext("2d", {
      colorSpace: "srgb",
    });
    if (!context) throw Error("Ortho canvas unavailable");
    // Row zero is already south. Preserve that order for the data texture.
    context.drawImage(bitmap, 0, 0);
    return new Uint8Array(
      context.getImageData(0, 0, width, height).data.buffer,
    );
  } finally {
    bitmap.close();
  }
}

export async function readOrtho(
  bytes: ArrayBuffer,
  terrain: Terrain,
  decode = decodeWebP,
  compact = false,
): Promise<OrthoData> {
  const { copy, layers } = await verifiedCopy(bytes, terrain);
  const data: OrthoData = [];
  for (const layer of layers) {
    const { offset, bytes, coverage } = layer;
    const { width, height, half } = shrink(layer.width, layer.height, compact);
    if ("tile" in layer && layer.tile) {
      // Retain only the authenticated WebP until this region is in range.
      // ImageBitmap uploads bypass WebGL's premultiply flag.
      (data.tiles ??= []).push({
        coverage: [...coverage],
        open: () =>
          bitmapWebP(
            new Uint8Array(copy, offset, bytes),
            width,
            height,
            "premultiply",
            half,
          ),
      });
      continue;
    }
    const pixels = await decode(
      new Uint8Array(copy.slice(offset, offset + bytes)),
      width,
      height,
      half,
    );
    if (pixels.byteLength !== width * height * 4)
      throw Error("Invalid ortho RGBA length");
    data.push({ coverage: [...coverage], width, height, pixels });
  }
  return data;
}
