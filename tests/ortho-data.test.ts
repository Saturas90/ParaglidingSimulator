import { readFile } from "node:fs/promises";
import { expect, it, vi } from "vitest";
import { Terrain } from "../src/sim/area";
import { readOrtho, verifyOrtho } from "../src/view/ortho-data";
import { OrthoTiles } from "../src/view/ortho-tiles";
import fassa from "../tools/fassa-ortho.json";
import { area } from "../tools/areas";

const world = await area("monte-baldo");
const payload = new Uint8Array(
  await readFile("public/areas/monte-baldo/ortho.bin"),
).buffer;

it("keeps all sides of a Fassatal crossing sharp and releases distant textures", async () => {
  const tiles = fassa.layers
    .filter((l) => "tile" in l && l.tile)
    .map(({ coverage }) => ({
      coverage,
      open: vi.fn(async () => ({ close: vi.fn() }) as unknown as ImageBitmap),
    }));
  const photos = new OrthoTiles(tiles);
  // A corner between four sheets, then the three requested mountain areas.
  photos.update(-666.0, -939.6);
  await Promise.resolve();
  const first = photos.maps.filter((map) => map !== null);
  expect(first).toHaveLength(4);
  for (const [east, north] of [
    [-9842, -2445],
    [7749, -4625],
    [4033, -185],
  ]) {
    photos.update(east, north);
    await Promise.resolve();
    expect(
      photos.bounds.some(
        ({ x, y, z, w }, i) =>
          photos.maps[i] && x < east && east < z && y < north && north < w,
      ),
    ).toBe(true);
  }
  for (const map of first) expect(map.image.close).toHaveBeenCalledOnce();
});

it("discards a late aerial image after a restart in a different region", async () => {
  const stale = { close: vi.fn() } as unknown as ImageBitmap;
  const current = { close: vi.fn() } as unknown as ImageBitmap;
  const photos = new OrthoTiles([
    { coverage: [0, 0, 3168, 3168], open: async () => stale },
    { coverage: [9000, 0, 12168, 3168], open: async () => current },
  ]);
  photos.update(1500, 1500);
  photos.update(10000, 1500);
  // Both positions were requested before either decode could complete.
  await Promise.resolve();
  await Promise.resolve();
  expect(stale.close).toHaveBeenCalledOnce();
  expect(photos.maps.find((map) => map !== null)?.image).toBe(current);
});

it("hands complete WebPs to the decoder in coverage order from a stable snapshot", async () => {
  const copy = payload.slice(0);
  const pending = readOrtho(copy, world, async (bytes, width, height) => {
    const header = new DataView(
      bytes.buffer,
      bytes.byteOffset,
      bytes.byteLength,
    );
    expect(new TextDecoder().decode(bytes.subarray(8, 16))).toBe("WEBPVP8X");
    expect(header.getUint32(4, true) + 8).toBe(bytes.length);
    // VP8X stores width and height minus one in three little-endian bytes.
    const dimension = (i: number) =>
      header.getUint16(i, true) + bytes[i + 2] * 65536 + 1;
    expect([dimension(24), dimension(27)]).toEqual([width, height]);
    return new Uint8Array(width * height * 4);
  });
  new Uint8Array(copy).fill(0);
  const layers = await pending;
  expect(layers.map((l) => l.coverage)).toEqual([
    [-8250, -7450, 5676.4, 6476.4],
    [-1050, -3070, 3865.2, 1845.2],
    [-1140, -2470, 396, -422],
    [-300, -480, 406.56, 462.08],
    [3070, -792, 3776.56, -85.44],
  ]);
});

it("rejects a short or altered package before decoding and a short RGBA result", async () => {
  const decode = vi.fn(async () => new Uint8Array(4));
  const changed = payload.slice(0);
  new Uint8Array(changed)[changed.byteLength - 1] ^= 1;
  for (const data of [payload.slice(0, -1), changed]) {
    await expect(readOrtho(data, world, decode)).rejects.toThrow();
    await expect(verifyOrtho(data, world)).rejects.toThrow();
  }
  expect(decode).not.toHaveBeenCalled();
  await expect(readOrtho(payload, world, decode)).rejects.toThrow(
    "RGBA length",
  );
});

it("requires the matching terrain, origin and full footprint even without a browser", async () => {
  const outer = [world.grids.at(-1)!];
  const shifted = { ...world.area.origin, lat: world.area.origin.lat + 0.01 };
  for (const terrain of [
    new Terrain({ ...world.area, id: "another" }, outer),
    new Terrain({ ...world.area, origin: shifted }, outer),
    new Terrain(world.area, [world.grids[1]]),
  ])
    await expect(verifyOrtho(payload, terrain)).rejects.toThrow("terrain");
});
