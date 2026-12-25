import { expect, it } from "vitest";
import testArea from "../public/areas/test/area.json";
import { inside, schema, Terrain, type Point } from "../src/sim/area";
import { groveRows } from "../src/view/groves";

type Parcel = Parameters<typeof groveRows>[1];
type Plant = Parameters<Parameters<typeof groveRows>[2]>[0];
const base = schema.parse(testArea);

function plane(east: number, north: number) {
  return new Terrain(base, [
    {
      x: -100,
      y: -100,
      step: 200,
      nx: 2,
      ny: 2,
      data: new Int16Array([0, east, north, east + north]),
    },
  ]);
}

function plant(
  rings: Point[][],
  kind: Parcel["kind"],
  world = plane(0, 0),
  id = "terrace-1",
) {
  const plants: Plant[] = [];
  groveRows(world, { id, kind, rings }, (p) => plants.push(p));
  return plants;
}

function rectangle(s: number, w: number, n: number, e: number): Point[] {
  return [
    [w, s],
    [e, s],
    [e, n],
    [w, n],
  ];
}

function expectFootprintsInside(plants: Plant[], [outer, ...holes]: Point[][]) {
  expect(plants.length).toBeGreaterThan(0);
  for (const { x, y, angle, width, depth } of plants) {
    const u = Math.cos(angle);
    const v = Math.sin(angle);
    for (const a of [-0.5, -0.25, 0, 0.25, 0.5]) {
      for (const b of [-0.5, -0.25, 0, 0.25, 0.5]) {
        const px = x + a * width * u - b * depth * v;
        const py = y + a * width * v + b * depth * u;
        expect(inside(outer, px, py)).toBe(true);
        expect(holes.some((hole) => inside(hole, px, py))).toBe(false);
      }
    }
  }
}

it("forms stable rows along the terrain contour where the parcel permits it", () => {
  const rings = [rectangle(0, 0, 39, 43)];
  const slope = plane(640, 0);
  const plants = plant(rings, "olive", slope);
  expect(plants).toEqual(plant(rings, "olive", slope));
  const xs = new Set(plants.map((p) => p.x.toFixed(5)));
  expect(xs.size).toBeGreaterThan(1);
  expect(xs.size).toBeLessThan(plants.length / 2);
  expect(
    plants.every(
      ({ angle, variation }) =>
        Math.abs(Math.cos(angle)) < 0.001 && variation >= 0 && variation <= 1,
    ),
  ).toBe(true);
  expectFootprintsInside(plants, rings);
});

it.each(["olive", "vine"] as const)(
  "fits a single row of %s plants into a narrow terrace across the preferred contour",
  (kind) => {
    const angle = Math.PI / 7;
    const u = Math.cos(angle);
    const v = Math.sin(angle);
    const rings = [
      rectangle(-1.7, -24, 1.7, 24).map(([x, y]): Point => [
        x * u - y * v,
        x * v + y * u,
      ]),
    ];
    const plants = plant(rings, kind, plane(670, 0));
    expect(plants.length).toBeGreaterThan(3);
    expect(
      plants.every(
        (p) =>
          Math.abs(Math.sin(p.angle - angle)) < 0.001 &&
          Math.abs(p.y * u - p.x * v) < 0.001,
      ),
    ).toBe(true);
    expectFootprintsInside(plants, rings);
  },
);

it("keeps the edges of vine sections clear of an irregular outline and enclosed holes", () => {
  const rings: Point[][] = [
    [
      [0, 0],
      [43, 0],
      [36, 25],
      [28, 25],
      [28, 12],
      [25, 12],
      [25, 25],
      [0, 25],
    ],
    rectangle(3.2, 9.5, 5.2, 17.5),
    rectangle(14, 3, 21, 12),
  ];
  const plants = plant(rings, "vine", plane(0, 520));
  expect(plants.some((p) => p.x < 9 && p.y < 7)).toBe(true);
  expect(plants.some((p) => p.x > 29 && p.y > 14)).toBe(true);
  expect(plants.some((p) => p.width < 3.4)).toBe(true);
  expectFootprintsInside(plants, rings);
});

it("ignores forest parcels and bounds the number of plants on exceptional parcels", () => {
  const rings = [rectangle(-100_000, -100_000, 100_000, 100_000)];
  for (const kind of ["fir", "wood"] as const)
    expect(plant(rings, kind)).toEqual([]);
  const plants = plant(rings, "vine");
  expect(plants.length).toBeLessThanOrEqual(24_000);
  expect(plants.some((p) => p.x < -90_000 && p.y < -90_000)).toBe(true);
  expect(plants.some((p) => p.x > 90_000 && p.y > 90_000)).toBe(true);
});

it("fits inferred olives to foliage in a detailed photo, keeping the slot when evidence is missing", () => {
  const rings = [rectangle(-4, -6, 4, 6)];
  const world = plane(0, 0);
  const parcel = { id: "terrace-1", kind: "olive" as const, rings };
  const initial = plant(rings, "olive", world);
  expect(initial).toHaveLength(1);
  const photo = {
    width: 64,
    height: 64,
    coverage: [-16, -16, 16, 16],
    pixels: new Uint8Array(64 * 64 * 4),
  };
  function row() {
    const plants: Plant[] = [];
    groveRows(world, parcel, (p) => plants.push(p), [photo]);
    return plants;
  }
  for (let i = 0; i < 64 * 64; i++)
    photo.pixels.set([160, 163, 120, 255], 4 * i);
  // A darker blue-grey shadow west of the tree must not attract the trunk.
  for (let i = 27; i < 32; i++)
    for (let j = 29; j < 35; j++)
      photo.pixels.set([54, 72, 83, 255], 4 * (i + j * 64));
  expect(row()).toEqual(initial);
  for (let i = 34; i < 39; i++)
    for (let j = 31; j < 33; j++)
      photo.pixels.set([76, 104, 72, 255], 4 * (i + j * 64));
  const aligned = row();
  expect(aligned[0].x).toBeGreaterThan(initial[0].x + 0.6);
  expectFootprintsInside(aligned, rings);
  for (let i = 3; i < photo.pixels.length; i += 4) photo.pixels[i] = 0;
  expect(row()).toEqual(initial);
});
