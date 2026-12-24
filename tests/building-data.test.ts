import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { area } from "../tools/areas";
import manifest from "../tools/buildings.json";
import { readBuildings, type BuildingData } from "../src/view/building-data";

const world = await area("monte-baldo");
const bytes = new Uint8Array(
  await readFile("public/areas/monte-baldo/buildings.bin"),
).buffer;
const text = new TextDecoder().decode(bytes);

it("loads the pinned local layer with its courtyards and WFS control points", () => {
  expect(createHash("sha256").update(new Uint8Array(bytes)).digest("hex")).toBe(
    manifest.packageSha256,
  );
  const { buildings, counts, displayOmissions } = readBuildings(bytes, world);
  expect(counts.features).toBe(
    counts.outside + counts.boundary + counts.invalid + buildings.length,
  );
  expect(displayOmissions).toEqual(manifest.displayOmissions);
  expect(buildings).toHaveLength(3438);
  expect(buildings.filter((b) => b.rings.length > 1)).toHaveLength(15);
  expect(buildings.find((b) => b.id === "ven-473237-1")?.rings).toHaveLength(4);
  expect(buildings.find((b) => b.id === "ven-1635274-1")?.rings[0][0]).toEqual([
    47.24, -42.41,
  ]);
});

it("rejects foreign terrain, oversized payloads and malformed UTF-8", async () => {
  const other = await area("test");
  expect(() => readBuildings(bytes, other)).toThrow();
  for (const invalid of [
    new ArrayBuffer(1024 * 1024 + 1),
    Uint8Array.of(255).buffer,
  ])
    expect(() => readBuildings(invalid, world)).toThrow();
});

it.each<[string, (data: BuildingData) => void]>([
  ["wrong origin", (d) => (d.origin.lat += 0.001)],
  ["unreviewed source", (d) => (d.source.version = "new")],
  ["incomplete coverage", (d) => d.buildings.pop()],
  ["wrong import omission count", (d) => d.counts.boundary++],
  ["unreported display omission", (d) => d.displayOmissions.flight.pop()],
  [
    "unknown omitted building",
    (d) => {
      d.buildings.find((b) => b.id === d.displayOmissions.flight[0])!.id =
        "ven-99999999-1";
    },
  ],
  ["duplicate ID", (d) => (d.buildings[0].id = d.buildings[1].id)],
  ["foreign coordinate", (d) => (d.buildings[0].rings[0][0][0] = 9000)],
  ["reversed winding", (d) => d.buildings[0].rings[0].reverse()],
  [
    "self-intersection with positive signed area",
    (d) => {
      const b = d.buildings.find((b) => b.rings[0].length === 4)!;
      b.rings[0] = [
        [0, 0],
        [5, 0],
        [0, 5],
        [2, 5],
      ];
    },
  ],
  [
    "courtyard outside the building",
    (d) => {
      const b = d.buildings.find((b) => b.rings.length > 1)!;
      b.rings[1] = b.rings[1].map(([x, y]) => [x + 250, y]);
    },
  ],
  [
    "shifted control footprint",
    (d) => {
      const b = d.buildings.find((b) => b.id === manifest.checks[0].id)!;
      b.rings[0] = b.rings[0].map(([x, y]) => [
        x,
        Math.round((y + 1) * 100) / 100,
      ]);
    },
  ],
])("rejects %s", (_, change) => {
  const fixture: BuildingData = JSON.parse(text);
  change(fixture);
  const encoded = new TextEncoder().encode(JSON.stringify(fixture));
  expect(() => readBuildings(encoded.buffer, world)).toThrow();
});
