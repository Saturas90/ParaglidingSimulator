import { expect, it } from "vitest";
import { Box3, Mesh, Scene, Raycaster, Triangle, Vector3 } from "three";
import type { Point } from "../src/sim/area";
import { scenery } from "../tools/areas";
import { atmosphere } from "../src/view/atmosphere";
import { buildRoads } from "../src/view/roads";

it("drapes the road over terrain triangles, reserves the verge and hides tunnels and the landing field", async () => {
  const { terrain, roads } = await scenery("monte-baldo");
  const scene = new Scene();
  const common = {
    bridge: false,
    tunnel: false,
    width: 5,
    kind: "local" as const,
  };
  const { near, stats } = buildRoads(
    scene,
    terrain,
    {
      ...roads!,
      roads: [
        {
          ...common,
          id: "through",
          points: [
            [-120, 0],
            [100, 0],
          ],
        },
        {
          ...common,
          id: "hill",
          points: [
            [503, 220],
            [664, 316],
          ],
        },
        {
          ...common,
          id: "below",
          points: [
            [700, 310],
            [800, 310],
          ],
          tunnel: true,
        },
        {
          ...common,
          id: "deck",
          points: [
            [700, 330],
            [800, 330],
          ],
          bridge: true,
        },
      ],
    },
    atmosphere(),
  );
  scene.updateMatrixWorld(true);
  const hits = (x: number, y: number) =>
    new Raycaster(
      new Vector3(x, 3000, -y),
      new Vector3(0, -1, 0),
    ).intersectObjects(scene.children, true);
  expect(stats).toEqual({ lines: 3, tunnels: 1, bridges: 1 });
  for (const t of [0.01, 0.19, 0.405, 0.63, 0.79, 0.96]) {
    const x = 503 + 161 * t,
      y = 220 + 96 * t;
    expect(hits(x, y)[0].point.y).toBeCloseTo(
      terrain.surface(x, y).height + 0.028,
      3,
    );
  }
  expect(hits(0, 0)).toHaveLength(0);
  expect(hits(80, 0).length).toBeGreaterThan(0);
  expect(hits(751, 310)).toHaveLength(0);
  expect(near(751, 310)).toBe(false);
  expect(near(751, 333, 1)).toBe(true);
  expect(near(751, 334, 1)).toBe(false);
  expect(hits(751, 330)[0].point.y).toBeGreaterThan(
    terrain.surface(751, 330).height,
  );
});

it("keeps the full road and bridge outside walls while following a narrow alley and retaining open courtyards", async () => {
  const { terrain, roads, buildings, profiles } = await scenery("monte-baldo");
  const scene = new Scene();
  const road = {
    bridge: false,
    tunnel: false,
    width: 2.5,
    kind: "path" as const,
  };
  function rectangle(x: number, y: number, u: number, v: number): Point[] {
    return [
      [x, y],
      [u, y],
      [u, v],
      [x, v],
    ];
  }
  const walls = [
    rectangle(528, 220.65, 535, 226),
    rectangle(548, 218.6, 561, 229),
    rectangle(548, 210, 561, 217),
    // A narrow feature between sampled cross sections.
    rectangle(570.32, 220.25, 570.36, 220.7),
    // Just the outside tip of the bridge's right-angle bend.
    rectangle(576.5, 246, 580, 249),
  ];
  const { near } = buildRoads(
    scene,
    terrain,
    {
      ...roads!,
      roads: [
        {
          ...road,
          id: "alley",
          points: [
            [500, 220],
            [555, 220],
            [642, 220],
          ],
        },
        {
          ...road,
          id: "deck",
          width: 5,
          bridge: true,
          points: [
            [520, 250],
            [575, 250],
            [575, 280],
          ],
        },
      ],
    },
    atmosphere(),
    {
      buildings: {
        ...buildings!,
        displayOmissions: { flight: ["flight"], water: ["wet"] },
        buildings: [
          ...walls.map((ring, i) => ({ id: String(i), rings: [ring] })),
          {
            id: "court",
            rings: [
              rectangle(600, 210, 630, 230),
              rectangle(609, 215, 621, 225).reverse(),
            ],
          },
          { id: "flight", rings: [rectangle(503, 210, 508, 230)] },
          { id: "wet", rings: [rectangle(510, 210, 515, 230)] },
          { id: "below", rings: [rectangle(517, 210, 522, 230)] },
        ],
      },
      profiles: { ...profiles!, underground: new Set(["below"]) },
    },
  );
  scene.updateMatrixWorld(true);
  const boxes = [
    ...walls,
    rectangle(600, 210, 609, 230),
    rectangle(621, 210, 630, 230),
    rectangle(609, 210, 621, 215),
    rectangle(609, 225, 621, 230),
  ].map(
    ([[x, y], , [u, v]]) =>
      new Box3(new Vector3(x, -10, -v), new Vector3(u, 3000, -y)),
  );
  // Test complete, indexed Float32 triangles, including cases with no
  // road vertex inside a wall and no wall vertex inside the road.
  const geometry = (scene.children[0] as Mesh).geometry;
  const positions = geometry.getAttribute("position"),
    indices = geometry.getIndex()!;
  const triangle = new Triangle();
  let crossings = 0;
  for (let i = 0; i < indices.count; i += 3) {
    triangle.a.fromBufferAttribute(positions, indices.getX(i));
    triangle.b.fromBufferAttribute(positions, indices.getX(i + 1));
    triangle.c.fromBufferAttribute(positions, indices.getX(i + 2));
    if (boxes.some((box) => box.intersectsTriangle(triangle))) crossings++;
  }
  expect(crossings).toBe(0);
  const paved = (x: number, y: number) =>
    new Raycaster(
      new Vector3(x, 3000, -y),
      new Vector3(0, -1, 0),
    ).intersectObjects(scene.children).length > 0;
  for (const x of [505, 512, 519, 531, 580, 615, 639])
    expect(paved(x, 220)).toBe(true);
  for (const x of [549, 553, 555, 558, 560]) expect(paved(x, 217.8)).toBe(true);
  expect(paved(575, 250)).toBe(true);
  expect(paved(580, 217.8)).toBe(false);
  expect(near(555, 217.8, 0)).toBe(true);
  expect(near(580, 217.8, 0)).toBe(false);
});
