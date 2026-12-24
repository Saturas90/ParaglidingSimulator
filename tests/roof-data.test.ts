import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { ShapeUtils, Vector2 } from "three";
import { expect, it } from "vitest";
import { inside } from "../src/sim/area";
import type { BuildingData } from "../src/view/building-data";
import { readParts } from "../src/view/part-data";
import { readProfiles } from "../src/view/profile-data";
import { readPartRoofs, readRoofs, type Roof } from "../src/view/roof-data";
import { area } from "../tools/areas";
import partManifest from "../tools/part-roofs.json";
import manifest from "../tools/roofs.json";

const dir = "public/areas/monte-baldo/";
const buildings: BuildingData = JSON.parse(
  await readFile(dir + "buildings.bin", "utf8"),
);
const bytes = new Uint8Array(await readFile(dir + "roofs.bin")).buffer;
const profiles = readProfiles(
  new Uint8Array(await readFile(dir + "profiles.bin")).buffer,
  await area("monte-baldo"),
  buildings,
);
const parts = readParts(
  new Uint8Array(await readFile(dir + "parts.bin")).buffer,
  buildings,
  profiles,
);
const partBytes = new Uint8Array(await readFile(dir + "part-roofs.bin")).buffer;

it("triangulates the packaged roof planes over their footprints and around courtyards", () => {
  expect(createHash("sha256").update(new Uint8Array(bytes)).digest("hex")).toBe(
    manifest.packageSha256,
  );
  const roofs = readRoofs(bytes, buildings);
  expect(roofs.size).toBe(buildings.buildings.length);
  verifyPlanes(buildings.buildings, roofs, 20);
});

it("covers every volume with its own planes and leaves its interior rings open", () => {
  expect(
    createHash("sha256").update(new Uint8Array(partBytes)).digest("hex"),
  ).toBe(partManifest.packageSha256);
  const roofs = readPartRoofs(partBytes, parts);
  expect(roofs.size).toBe(2289);
  verifyPlanes([...parts.values()].flat(), roofs, 18);
});

function verifyPlanes(
  footprints: BuildingData["buildings"],
  roofs: Map<string, Roof>,
  holes: number,
) {
  let maxAreaError = 0,
    maxOffsetError = 0,
    courtyards = 0;
  for (const { id, rings } of footprints) {
    const { nodes, faces } = roofs.get(id)!;
    const holes = rings.slice(1);
    courtyards += holes.length;
    const footprint = rings.reduce(
      (sum, ring) =>
        sum + ShapeUtils.area(ring.map(([x, y]) => new Vector2(x, y))),
      0,
    );
    let projected = 0;
    for (const face of faces) {
      const points = face.map((i) => new Vector2(nodes[i][0], nodes[i][1]));
      const [a, b] = points;
      const along = b.clone().sub(a).normalize();
      for (let i = 0; i < points.length; i++) {
        const distance = along.cross(points[i].clone().sub(a));
        maxOffsetError = Math.max(
          maxOffsetError,
          Math.abs(distance - nodes[face[i]][2]),
        );
      }
      for (const [i, j, k] of ShapeUtils.triangulateShape(points, [])) {
        const p = points[i],
          q = points[j],
          r = points[k];
        const area = q.clone().sub(p).cross(r.clone().sub(p)) / 2;
        if (
          area <= 0 ||
          holes.some((h) =>
            inside(h, (p.x + q.x + r.x) / 3, (p.y + q.y + r.y) / 3),
          )
        )
          throw Error("Invalid roof triangle for " + id);
        projected += area;
      }
    }
    maxAreaError = Math.max(maxAreaError, Math.abs(projected - footprint));
  }
  expect(courtyards).toBe(holes);
  expect(maxAreaError).toBeLessThan(0.000001);
  expect(maxOffsetError).toBeLessThan(0.00125);
}

it("rejects incomplete or oversized files and mismatched footprint order", () => {
  for (const invalid of [
    bytes.slice(0, -1),
    new ArrayBuffer(bytes.byteLength + 1),
  ])
    expect(() => readRoofs(invalid, buildings)).toThrow("Invalid roof layer");
  expect(() =>
    readRoofs(bytes, {
      ...buildings,
      buildings: buildings.buildings.toReversed(),
    }),
  ).toThrow("Invalid roof layer");
  expect(() => readPartRoofs(partBytes, new Map([...parts].reverse()))).toThrow(
    "Invalid roof layer",
  );
});

it.each<[string, (view: DataView, chain: number) => void]>([
  ["wrong version", (v) => v.setUint8(3, 0)],
  ["unbounded node count", (v) => v.setUint16(10, 65535, true)],
  ["foreign coordinate", (v) => v.setInt32(12, 0, true)],
  ["non-planar ridge", (v) => v.setUint16(20, 5000, true)],
  ["unbounded face size", (v, p) => v.setUint8(p, 255)],
  ["missing node", (v, p) => v.setUint16(p + 1, 65535, true)],
  [
    "collapsed edge",
    (v, p) => v.setUint16(p + 3, v.getUint16(p + 1, true), true),
  ],
])("rejects %s", (_, change) => {
  const copy = bytes.slice(0);
  const view = new DataView(copy);
  change(view, 12 + 10 * view.getUint16(10, true));
  expect(() => readRoofs(copy, buildings)).toThrow("Invalid roof layer");
});
