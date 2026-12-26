import { expect, it } from "vitest";
import { Scene, Raycaster, Vector3 } from "three";
import { Terrain } from "../src/sim/area";
import { scenery } from "../tools/areas";
import { buildFootprints } from "../src/view/footprints";
import { loadScenery } from "../src/view/scenery";

it("keeps concave outlines and courtyards open, and reserves approach and water", async () => {
  const { terrain, buildings } = await scenery("monte-baldo");
  const scene = new Scene();
  const { near, stats } = buildFootprints(scene, terrain, {
    ...buildings!,
    buildings: [
      {
        id: "ven-1-1",
        rings: [
          [
            [500, 0],
            [535, 0],
            [535, 12],
            [522, 12],
            [522, 28],
            [500, 28],
          ],
          [
            [505, 5],
            [505, 17],
            [515, 17],
            [515, 5],
          ],
        ],
      },
      {
        id: "ven-2-1",
        rings: [
          [
            [-5, -4],
            [5, -4],
            [5, 4],
            [-5, 4],
          ],
        ],
      },
      {
        id: "ven-3-1",
        rings: [
          [
            [-800, -4],
            [-790, -4],
            [-790, 4],
            [-800, 4],
          ],
        ],
      },
    ],
  });
  expect(stats).toEqual({ shown: 1, flight: 1, water: 1 });
  scene.updateMatrixWorld(true);
  for (const [x, y, roof] of [
    [502, 8, true],
    [510, 11, false],
    [528, 5, true],
    [528, 18, false],
    [0, 0, false],
    [-798, 0, false],
  ] as const) {
    const ray = new Raycaster(new Vector3(x, 3000, -y), new Vector3(0, -1, 0));
    const hits = ray.intersectObjects(scene.children, true);
    expect(hits.length > 0).toBe(roof);
    expect(near(x, y, 0)).toBe(roof);
    if (roof)
      expect(hits[0].point.y).toBeGreaterThan(terrain.surface(x, y).height);
  }
  expect(near(537, 4, 3)).toBe(true);
});

it("matches the shipped omission record to buildings excluded by the current terrain and approach", async () => {
  const { terrain, ...layers } = await scenery("monte-baldo");
  const { buildings } = layers;
  const { stats, omissions, details, near } = buildFootprints(
    new Scene(),
    terrain,
    buildings!,
    layers,
  );
  expect(details.mappedHeights).toBe(
    layers.profiles!.profiles.size -
      [...omissions.flight, ...omissions.water].filter((id) =>
        layers.profiles!.profiles.has(id),
      ).length,
  );
  expect(details.divided).toBe(layers.parts!.size);
  expect(details.parts).toBe([...layers.parts!.values()].flat().length);
  expect(details.flat + details.hipped + details.gable + details.shed).toBe(
    stats.shown - details.divided + details.parts,
  );
  expect(omissions).toEqual(buildings!.displayOmissions);
  // BIMA volume 25763 is exclusively underground (UN_VOL_POR 08).
  expect(near(-428, -1170, 0)).toBe(false);
  expect(details.underground).toBe(layers.profiles!.underground.size);
  expect(
    stats.shown +
      details.underground +
      omissions.flight.length +
      omissions.water.length,
  ).toBe(buildings!.counts.buildings);
});

it("finishes the castle keep in stone on its surveyed outline and height", async () => {
  const { terrain, buildings, profiles } = await scenery("monte-baldo");
  const keep = buildings!.buildings.find(({ id }) => id === "ven-848545-1")!;
  // The survey itself describes the pentagonal plan of the tower.
  expect(keep.rings[0]).toHaveLength(5);
  const scene = new Scene();
  const { stats, details } = buildFootprints(
    scene,
    terrain,
    { ...buildings!, buildings: [keep] },
    { profiles },
  );
  expect(stats.shown).toBe(1);
  expect(details).toMatchObject({ flat: 1, hipped: 0, gable: 0 });
  scene.updateMatrixWorld(true);
  const ring = keep.rings[0];
  const x = ring.reduce((sum, p) => sum + p[0], 0) / ring.length;
  const y = ring.reduce((sum, p) => sum + p[1], 0) / ring.length;
  const low = Math.min(
    ...ring.flatMap((a, i) => {
      const b = ring[(i + 1) % ring.length];
      return Array.from({ length: 12 }, (_, k) => {
        const t = k / 12;
        return terrain.surface(
          a[0] + (b[0] - a[0]) * t,
          a[1] + (b[1] - a[1]) * t,
        ).height;
      });
    }),
  );
  const down = (px: number, py: number) =>
    new Raycaster(
      new Vector3(px, 3000, -py),
      new Vector3(0, -1, 0),
    ).intersectObjects(scene.children, true)[0]?.point.y;
  const deck = down(x, y);
  const measured = profiles!.profiles.get(keep.id)!.height!;
  expect(Math.abs(deck - low - measured)).toBeLessThan(0.25);
  // The parapet rises from the deck and stays inside the surveyed outline.
  for (const [i, a] of ring.entries()) {
    const b = ring[(i + 1) % ring.length];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const inward = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
    const at = (offset: number) =>
      down(
        (a[0] + b[0]) / 2 + inward[0] * offset,
        (a[1] + b[1]) / 2 + inward[1] * offset,
      );
    expect(at(0.2) - deck).toBeGreaterThan(0.85);
    expect(at(0.2) - deck).toBeLessThan(2.3);
    expect(at(0.8)).toBeCloseTo(deck, 3);
    expect(at(-0.2)).toBeUndefined();
  }
});

it("leaves out the castle parapet where a lower part meets a higher one", async () => {
  const { terrain, buildings, profiles, parts } = await scenery("monte-baldo");
  const id = "ven-81186-1";
  const units = parts!.get(id)!;
  expect(units).toHaveLength(2);
  const scene = new Scene();
  buildFootprints(
    scene,
    terrain,
    {
      ...buildings!,
      buildings: buildings!.buildings.filter((b) => b.id === id),
    },
    { profiles, parts },
  );
  scene.updateMatrixWorld(true);
  const down = (x: number, y: number) =>
    new Raycaster(
      new Vector3(x, 3000, -y),
      new Vector3(0, -1, 0),
    ).intersectObjects(scene.children, true)[0].point.y;
  // Sample both sides of the longest wall shared by the two parts.
  const edges = units.map(({ rings: [ring] }) =>
    ring.map((a, i) => [a, ring[(i + 1) % ring.length]] as const),
  );
  const same = (p: readonly number[], q: readonly number[]) =>
    p[0] === q[0] && p[1] === q[1];
  const shared = edges[0]
    .filter(([a, b]) => edges[1].some(([c, d]) => same(a, d) && same(b, c)))
    .sort(
      ([a, b], [c, d]) =>
        Math.hypot(d[0] - c[0], d[1] - c[1]) -
        Math.hypot(b[0] - a[0], b[1] - a[1]),
    );
  expect(shared.length).toBeGreaterThan(0);
  const [[a, b]] = shared;
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const at = (offset: number) =>
    down(
      (a[0] + b[0]) / 2 - ((b[1] - a[1]) / length) * offset,
      (a[1] + b[1]) / 2 + ((b[0] - a[0]) / length) * offset,
    );
  const [low, high] = at(0.8) < at(-0.8) ? [1, -1] : [-1, 1];
  expect(at(high * 0.8) - at(low * 0.8)).toBeGreaterThan(1);
  expect(at(low * 0.2)).toBeCloseTo(at(low * 0.8), 3);
  expect(at(high * 0.2) - at(high * 0.8)).toBeGreaterThan(0.85);
});

it("keeps a terrain-only area independent of the building layer and rejects other asset paths", async () => {
  const { terrain, buildings } = await scenery("test");
  expect(buildings).toBeUndefined();
  await expect(
    loadScenery({ ...terrain.area, buildings: "../other.bin" }, async () => {
      throw Error("Unexpected read");
    }),
  ).rejects.toThrow("Invalid building asset");
});

it("keeps the surveyed eave, slopes the roof inward and sets windows into the facade", async () => {
  const { terrain, buildings, profiles } = await scenery("monte-baldo");
  const ground = new Terrain(
    terrain.area,
    terrain.grids.map((g) => ({
      ...g,
      data: new Int16Array(g.data.length).fill(1000),
    })),
  );
  const scene = new Scene(),
    id = "ven-1635274-1";
  // Keep the 6.57 m control height on a level test site with a square plan.
  const { stats } = buildFootprints(
    scene,
    ground,
    {
      ...buildings!,
      buildings: [
        {
          id,
          rings: [
            [
              [500, 0],
              [510, 0],
              [510, 10],
              [500, 10],
            ],
          ],
        },
      ],
    },
    {
      profiles,
      roofs: new Map([
        [
          id,
          {
            nodes: [
              [500, 0, 0],
              [510, 0, 0],
              [510, 10, 0],
              [500, 10, 0],
              [505, 5, 5],
            ],
            faces: [
              [0, 1, 4],
              [1, 2, 4],
              [2, 3, 4],
              [3, 0, 4],
            ],
          },
        ],
      ]),
    },
  );
  expect(stats.shown).toBe(1);
  scene.updateMatrixWorld(true);
  const height = (x: number, y: number) =>
    new Raycaster(
      new Vector3(x, 150, -y),
      new Vector3(0, -1, 0),
    ).intersectObjects(scene.children, true)[0].point.y;
  for (const [x, y] of [
    [500.01, 5],
    [509.99, 5],
    [505, 0.01],
    [505, 9.99],
  ])
    expect(height(x, y)).toBeCloseTo(106.57, 1);
  expect(height(505, 4.95)).toBeGreaterThan(108);
  const facade = (x: number, height: number) =>
    new Raycaster(
      new Vector3(x, height, 2),
      new Vector3(0, 0, -1),
    ).intersectObjects(scene.children, true)[0].point.z;
  expect(facade(505, 105)).toBeCloseTo(-0.135, 3);
  expect(facade(506, 105)).toBeCloseTo(0, 3);
  expect(facade(505, 104)).toBeCloseTo(0, 3);
});

it.each(["profiles", "roofs"])(
  "rejects a %s layer without a footprint source",
  async (key) => {
    const { terrain } = await scenery("test");
    await expect(
      loadScenery({ ...terrain.area, [key]: key + ".bin" }, async () => {
        throw Error("Unexpected read");
      }),
    ).rejects.toThrow("Missing building layer");
  },
);

it("steps down from a high wing to an attached sloping roof and a flat extension without a parent roof", async () => {
  const { terrain, buildings, profiles } = await scenery("monte-baldo");
  const ground = new Terrain(
    terrain.area,
    terrain.grids.map((g) => ({
      ...g,
      data: new Int16Array(g.data.length).fill(1000),
    })),
  );
  const scene = new Scene(),
    id = "ven-1635274-1";
  const plan = (a: number, b: number): [number, number][][] => [
    [
      [a, 0],
      [b, 0],
      [b, 10],
      [a, 10],
    ],
  ];
  const { stats, near } = buildFootprints(
    scene,
    ground,
    { ...buildings!, buildings: [{ id, rings: plan(500, 526) }] },
    {
      profiles,
      parts: new Map([
        [
          id,
          [
            { id: "vol-1-1", rings: plan(500, 510), base: 1.2, height: 10 },
            { id: "vol-2-1", rings: plan(510, 516), base: 0.35, height: 4 },
            { id: "vol-3-1", rings: plan(516, 526), base: 0, height: 2 },
          ],
        ],
      ]),
    },
  );
  scene.updateMatrixWorld(true);
  const roof = (x: number, y = 5) =>
    new Raycaster(
      new Vector3(x, 150, -y),
      new Vector3(0, -1, 0),
    ).intersectObjects(scene.children, true)[0].point.y;
  expect(stats.shown).toBe(1);
  expect(near(513, 6, 0)).toBe(true);
  expect(roof(500.01, 0.01)).toBeCloseTo(111.2, 1);
  expect(roof(510.1)).toBeGreaterThan(roof(515.9) + 1);
  expect(roof(515.99)).toBeCloseTo(104.35, 1);
  for (const x of [516.01, 521, 525.99]) expect(roof(x)).toBeCloseTo(102, 3);
});

it.each([
  [{ parts: "parts.bin" }, "Incomplete building parts"],
  [{ "part-roofs": "part-roofs.bin" }, "Incomplete building parts"],
  [
    { parts: "parts.bin", "part-roofs": "part-roofs.bin" },
    "Missing building profiles",
  ],
  [{ parts: "../parts.bin" }, "Invalid parts asset"],
] as const)(
  "rejects an incomplete or invalid part declaration %j",
  async (files, error) => {
    const { terrain } = await scenery("test");
    await expect(
      loadScenery({ ...terrain.area, ...files }, async () => {
        throw Error("Unexpected read");
      }),
    ).rejects.toThrow(error);
  },
);
