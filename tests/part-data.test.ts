import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import type { Point } from "../src/sim/area";
import { readBuildings } from "../src/view/building-data";
import { readParts } from "../src/view/part-data";
import { readProfiles } from "../src/view/profile-data";
import { area } from "../tools/areas";
import manifest from "../tools/parts.json";

async function bytes(name: string) {
  return new Uint8Array(await readFile("public/areas/monte-baldo/" + name))
    .buffer;
}
const world = await area("monte-baldo");
const buildings = readBuildings(await bytes("buildings.bin"), world);
const profiles = readProfiles(await bytes("profiles.bin"), world, buildings);
const payload = await bytes("parts.bin");

it("keeps the complete old town partition and converts the separate source heights and bases", () => {
  expect(
    createHash("sha256").update(new Uint8Array(payload)).digest("hex"),
  ).toBe(manifest.packageSha256);
  const groups = readParts(payload, buildings, profiles);
  expect(groups.size).toBe(645);
  expect([...groups.values()].flat()).toHaveLength(2289);
  expect(groups.get("ven-473237-1")).toHaveLength(67);
  expect(
    groups.get("ven-473237-1")!.find((p) => p.id === "vol-19547-1"),
  ).toMatchObject({ height: 7.7, base: 19.73 });
  expect(groups.get("ven-1001483-1")!.map((p) => [p.height, p.base])).toEqual([
    [7.03, 3.24],
    [10.48, 0],
    [8.19, 0.66],
  ]);
});

type Layer = {
  profilesSha256: string;
  parts: {
    parent: string;
    id: string;
    heightCm: number;
    baseCm: number;
    rings: Point[][];
  }[];
};

it.each<[string, (data: Layer) => void]>([
  ["wrong profile package", (d) => (d.profilesSha256 = "stale")],
  ["missing part", (d) => d.parts.pop()],
  ["duplicate source volume", (d) => (d.parts[1].id = d.parts[0].id)],
  ["wrong parent", (d) => (d.parts[2].parent = d.parts[3].parent)],
  ["non-integral base", (d) => (d.parts[1].baseCm = 0.1)],
  ["non-positive height", (d) => (d.parts[1].heightCm = 0)],
  ["changed median height", (d) => d.parts[2].heightCm++],
  ["no common ground reference", (d) => (d.parts[4].baseCm = 1)],
  ["gap along a shared wall", (d) => (d.parts[1].rings[0][0][0] = -657.339)],
  [
    "shifted courtyard",
    (d) => d.parts.find((p) => p.rings.length > 1)!.rings[1][0][0]++,
  ],
  ["reversed outline", (d) => d.parts[1].rings[0].reverse()],
])("rejects %s", (_, change) => {
  const data: Layer = JSON.parse(new TextDecoder().decode(payload));
  change(data);
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  expect(() => readParts(bytes.buffer, buildings, profiles)).toThrow();
});
