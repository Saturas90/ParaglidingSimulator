import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { inside, Terrain } from "../src/sim/area";
import { readVegetation } from "../src/view/vegetation-data";
import { area } from "../tools/areas";

const world = await area("monte-baldo");
const payload = new Uint8Array(
  await readFile("public/areas/monte-baldo/vegetation.bin"),
).buffer;

it("loads the mapped part of Malcesine and keeps a stable snapshot of the caller's buffer", async () => {
  const copy = payload.slice(0);
  const pending = readVegetation(copy, world);
  new Uint8Array(copy).fill(0);
  const { coverage, boundary, parcels, trees } = await pending;
  expect(coverage).toEqual([-2000, -4500, 6000, 3500]);
  expect(inside(boundary[0][0], 0, 0)).toBe(true);
  expect(inside(boundary[0][0], 5600, 0)).toBe(false);
  expect(trees).toHaveLength(5622);
  expect(trees.find((t) => t.id === "albero-70972")?.point).toEqual([
    175.86, 63.4,
  ]);
  expect(parcels).toHaveLength(1065);
  expect(parcels.filter((p) => p.kind === "vine")).toHaveLength(5);
  expect(parcels.find((p) => p.id === "bosco-3125-1")?.kind).toBe("fir");
});

it("rejects a changed coordinate even when the file size and feature counts agree", async () => {
  const text = new TextDecoder().decode(payload);
  const changed = new TextEncoder().encode(
    text.replace("[175.86,63.4]", "[175.87,63.4]"),
  );
  await expect(readVegetation(changed.buffer, world)).rejects.toThrow();
  await expect(readVegetation(payload.slice(0, -1), world)).rejects.toThrow();
});

it("rejects a different area, shifted origin or insufficient terrain coverage", async () => {
  const outer = [world.grids.at(-1)!];
  const shifted = { ...world.area.origin, lon: world.area.origin.lon + 0.01 };
  for (const terrain of [
    new Terrain({ ...world.area, id: "another" }, outer),
    new Terrain({ ...world.area, origin: shifted }, outer),
    new Terrain(world.area, [world.grids[0]]),
  ])
    await expect(readVegetation(payload, terrain)).rejects.toThrow();
});
