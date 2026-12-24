import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { readBuildings } from "../src/view/building-data";
import { readProfiles } from "../src/view/profile-data";
import { area } from "../tools/areas";
import manifest from "../tools/profiles.json";

const world = await area("monte-baldo");
async function bytes(name: string) {
  return new Uint8Array(await readFile("public/areas/monte-baldo/" + name))
    .buffer;
}
const buildings = readBuildings(await bytes("buildings.bin"), world);
const payload = await bytes("profiles.bin");

it("joins only supported volumes and converts the three control heights to metres", () => {
  expect(
    createHash("sha256").update(new Uint8Array(payload)).digest("hex"),
  ).toBe(manifest.packageSha256);
  const { profiles } = readProfiles(payload, world, buildings);
  expect(profiles.size).toBe(3357);
  expect(manifest.checks.map(({ id }) => profiles.get(id)?.height)).toEqual([
    6.57, 14.74, 3.52,
  ]);
  const excluded = buildings.buildings
    .map((b) => b.id)
    .filter((id) => !profiles.has(id));
  expect(excluded.sort()).toEqual(
    Object.values(manifest.excluded).flat().sort(),
  );
});

it("rejects foreign terrain and malformed or oversized local payloads", async () => {
  const other = await area("test");
  expect(() => readProfiles(payload, other, buildings)).toThrow();
  for (const invalid of [
    new ArrayBuffer(96 * 1024 + 1),
    Uint8Array.of(255).buffer,
  ])
    expect(() => readProfiles(invalid, world, buildings)).toThrow();
});

type Layer = {
  buildingsSha256: string;
  source: { license: string };
  eavesCm: [string, number][];
};
it.each<[string, (layer: Layer) => void]>([
  ["wrong footprint package", (d) => (d.buildingsSha256 = "stale")],
  ["unreviewed licence", (d) => (d.source.license = "unknown")],
  ["incomplete layer", (d) => d.eavesCm.pop()],
  ["duplicate building", (d) => (d.eavesCm[0][0] = d.eavesCm[1][0])],
  ["unknown building", (d) => (d.eavesCm[0][0] = "ven-99999999-1")],
  [
    "excluded volume",
    (d) => (d.eavesCm[0][0] = manifest.excluded.underground[0]),
  ],
  ["zero height", (d) => (d.eavesCm[0][1] = 0)],
  ["fractional centimetres", (d) => (d.eavesCm[0][1] = 340.1)],
  ["excessive height", (d) => (d.eavesCm[0][1] = 10001)],
  [
    "shifted control height",
    (d) => d.eavesCm.find(([id]) => id === manifest.checks[0].id)![1]++,
  ],
])("rejects %s", (_, change) => {
  const layer: Layer = JSON.parse(new TextDecoder().decode(payload));
  change(layer);
  const encoded = new TextEncoder().encode(JSON.stringify(layer));
  expect(() => readProfiles(encoded.buffer, world, buildings)).toThrow();
});
