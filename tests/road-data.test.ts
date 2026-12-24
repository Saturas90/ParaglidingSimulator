import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { area } from "../tools/areas";
import manifest from "../tools/roads.json";
import { readRoads, type RoadData } from "../src/view/road-data";

const world = await area("monte-baldo");
const bytes = new Uint8Array(
  await readFile("public/areas/monte-baldo/roads.bin"),
).buffer;
const text = new TextDecoder().decode(bytes);

it("loads the pinned road database with its attribution and trail network", () => {
  expect(createHash("sha256").update(new Uint8Array(bytes)).digest("hex")).toBe(
    manifest.packageSha256,
  );
  const { roads, source, counts } = readRoads(bytes, world);
  expect(source).toEqual(manifest.source);
  expect(roads).toHaveLength(968);
  expect(counts.metres).toBe(186031);
  expect(roads.find((r) => r.id === "osm-42425823-1")?.kind).toBe("main");
  expect(roads.find((r) => r.id === "osm-834916802-1")).toMatchObject({
    kind: "path",
    bridge: false,
    tunnel: false,
  });
});

it("rejects foreign terrain, oversized payloads and malformed UTF-8", async () => {
  const other = await area("test");
  expect(() => readRoads(bytes, other)).toThrow();
  for (const invalid of [
    new ArrayBuffer(384 * 1024 + 1),
    Uint8Array.of(255).buffer,
  ])
    expect(() => readRoads(invalid, world)).toThrow();
});

it.each<[string, (d: RoadData) => void]>([
  ["wrong origin", (d) => (d.origin.lon += 0.01)],
  ["missing attribution", (d) => (d.source.title = "")],
  ["incomplete layer", (d) => d.roads.pop()],
  ["duplicate way part", (d) => (d.roads[0].id = d.roads[1].id)],
  ["sub-centimetre coordinates", (d) => (d.roads[0].points[0][0] += 0.001)],
  ["out-of-bounds coordinate", (d) => (d.roads[0].points[0][0] = 9000)],
  ["zero-length segment", (d) => (d.roads[0].points[1] = d.roads[0].points[0])],
  ["invalid width", (d) => (d.roads[0].width = 50)],
  ["unreported bridge", (d) => (d.roads[0].bridge = !d.roads[0].bridge)],
  [
    "misplaced control point",
    (d) => {
      const [a, b] = manifest.checks.map((check) =>
        d.roads.find((r) => r.id === check.id)!,
      );
      [a.id, b.id] = [b.id, a.id];
    },
  ],
])("rejects %s", (_, change) => {
  const fixture: RoadData = JSON.parse(text);
  change(fixture);
  const encoded = new TextEncoder().encode(JSON.stringify(fixture));
  expect(() => readRoads(encoded.buffer, world)).toThrow();
});
