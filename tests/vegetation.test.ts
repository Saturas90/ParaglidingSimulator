import {
  BoxGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  Scene,
} from "three";
import { expect, it } from "vitest";
import { scenery } from "../tools/areas";
import { atmosphere } from "../src/view/atmosphere";
import { Terrain, type Point } from "../src/sim/area";
import { landCover } from "../src/view/land-cover";
import type { VegetationData } from "../src/view/vegetation-data";
import { plantTrees } from "../src/view/vegetation";

it("keeps whole crowns clear of built strips while retaining nearby vegetation at both mesh resolutions", async () => {
  const { terrain } = await scenery("test");
  const scene = new Scene();
  const buildings = new Group();
  buildings.name = "Mapped buildings";
  const block = new BoxGeometry(18, 30, 4100);
  for (let x = -2000; x <= 2000; x += 100) {
    const house = new Mesh(block);
    house.position.set(x, 2015, 0);
    buildings.add(house);
  }
  scene.add(buildings);
  const { update } = plantTrees(scene, terrain, () => false, atmosphere());
  const camera = new PerspectiveCamera();
  camera.position.set(0, 10000, 0);
  for (const distant of [false, true]) {
    if (distant) update(camera);
    let alongside = 0;
    let nearest = Infinity;
    const matrix = new Matrix4();
    scene.traverse((mesh) => {
      if (
        !(mesh instanceof InstancedMesh) ||
        !mesh.geometry.hasAttribute("surfaceTone")
      )
        return;
      const points = mesh.geometry.getAttribute("position");
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        const m = matrix.elements;
        const dx = m[12] - Math.round(m[12] / 100) * 100;
        if (Math.abs(dx) > 24) continue;
        alongside++;
        for (let j = 0; j < points.count; j++) {
          const x = dx + m[0] * points.getX(j) + m[8] * points.getZ(j);
          nearest = Math.min(nearest, Math.sign(dx) * x - 9);
        }
      }
    });
    expect(alongside).toBeGreaterThan(0);
    expect(nearest).toBeGreaterThan(0);
  }
}, 20_000);

function square(x: number, y: number, size: number): Point[] {
  return [
    [x, y],
    [x + size, y],
    [x + size, y + size],
    [x, y + size],
  ];
}

it("uses the same forest edges, clearings and farm overrides for planting and distant ground", () => {
  const cover = landCover({
    coverage: [0, 0, 1000, 1000],
    boundary: [[square(0, 0, 900), square(100, 50, 40)]],
    parcels: [
      { id: "1", kind: "olive", rings: [square(100, 300, 120)] },
      {
        id: "2",
        kind: "wood",
        rings: [square(100, 200, 600), square(300, 300, 200)],
      },
      { id: "3", kind: "vine", rings: [square(750, 300, 100)] },
      { id: "4", kind: "fir", rings: [square(750, 500, 130)] },
    ],
    trees: [],
  });
  const { image } = cover.texture();
  for (const [x, y, kind, rgba] of [
    [30, 200, "open", [255, 0, 0, 0]],
    [180, 380, "olive", [255, 0, 255, 0]],
    [200, 570, "wood", [255, 255, 0, 0]],
    [430, 405, "open", [255, 0, 0, 0]],
    [800, 330, "vine", [255, 0, 0, 255]],
    [800, 550, "fir", [255, 255, 0, 0]],
    [120, 70, undefined, [0, 0, 0, 0]],
    [980, 600, undefined, [0, 0, 0, 0]],
  ] as const) {
    expect(cover.at(x, y)).toBe(kind);
    const offset =
      4 *
      (Math.floor((y * image.height) / 1000) * image.width +
        Math.floor((x * image.width) / 1000));
    expect(Array.from(image.data!.slice(offset, offset + 4))).toEqual(rgba);
  }
});

it("preserves individual surveyed roots, protects the flight corridor and leaves unmapped ground inside the survey bare", async () => {
  const { terrain } = await scenery("test");
  const scene = new Scene();
  const data: VegetationData = {
    coverage: [-2000, -2000, 2000, 2000],
    boundary: [[square(-2000, -2000, 4000)]],
    parcels: [
      {
        id: "1",
        kind: "wood",
        rings: [square(200, 200, 500), square(300, 300, 250)],
      },
      { id: "2", kind: "olive", rings: [square(550, -390, 110)] },
      { id: "3", kind: "vine", rings: [square(780, -390, 110)] },
    ],
    trees: [
      { id: "1", point: [545.25, -3.5] },
      { id: "2", point: [0, -140] },
      { id: "3", point: [-550, -200] },
      { id: "4", point: [-400, 300] },
      { id: "5", point: [0, 0] },
      { id: "6", point: [315, -215], height: 23.5 },
    ],
  };
  plantTrees(scene, terrain, (x) => x === -400, atmosphere(), data);
  const matrix = new Matrix4();
  const outside: Point[] = [];
  let crownHeight;
  let inForest = 0,
    inOlives = 0,
    inVines = 0;
  scene.traverse((mesh) => {
    if (
      !(mesh instanceof InstancedMesh) ||
      !mesh.geometry.hasAttribute("surfaceTone")
    )
      return;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      const x = matrix.elements[12],
        y = -matrix.elements[14];
      if (
        x >= 200 &&
        x < 700 &&
        y >= 200 &&
        y < 700 &&
        !(x >= 300 && x < 550 && y >= 300 && y < 550)
      )
        inForest++;
      else if (x >= 550 && x < 660 && y >= -390 && y < -280) inOlives++;
      else if (x >= 780 && x < 890 && y >= -390 && y < -280) inVines++;
      else if (x === 315 && y === -215) crownHeight = matrix.elements[5];
      else outside.push([x, y]);
    }
  });
  expect(inForest).toBeGreaterThan(0);
  expect(inOlives).toBeGreaterThan(0);
  expect(inVines).toBeGreaterThan(0);
  expect(outside).toEqual([[545.25, -3.5]]);
  expect(crownHeight).toBe(23.5);
});

it("projects tree shadows near the viewer even beyond the departure and landing areas", async () => {
  const { terrain } = await scenery("test");
  const world = new Terrain({ ...terrain.area, id: "fassatal" }, terrain.grids);
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const { update } = plantTrees(scene, world, () => false, atmosphere(), {
    coverage: [-2000, -2000, 2000, 2000],
    boundary: [[square(-2000, -2000, 4000)]],
    parcels: [],
    trees: [-1750, 1750].map((x) => ({
      id: String(x),
      point: [x, 900],
      height: 14,
    })),
  });
  for (const x of [-1750, 1750]) {
    camera.position.set(x, world.surface(x, 900).height + 45, -900);
    update(camera);
    const roots: number[] = [];
    scene.traverse((mesh) => {
      if (!(mesh instanceof Mesh)) return;
      const { contact, position } = mesh.geometry.attributes;
      if (!contact) return;
      for (let i = 0; i < contact.count; i++) {
        if (contact.getX(i)) roots.push(position.getX(i));
      }
    });
    expect(roots).toContain(x);
    expect(roots).not.toContain(-x);
  }
});

it("keeps a viewer-facing background behind every distant crown", async () => {
  const { terrain } = await scenery("test");
  const scene = new Scene();
  plantTrees(scene, terrain, () => false, atmosphere());
  let atlases = 0;
  scene.traverse((mesh) => {
    if (!(mesh instanceof InstancedMesh)) return;
    const pixels = mesh.material.uniforms?.atlas?.value.image.data;
    if (!pixels) return;
    atlases++;
    let black = 0,
      empty = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (!pixels[i] && !pixels[i + 1] && !pixels[i + 2]) black++;
      if (!pixels[i + 3]) empty++;
    }
    // A black texel would bleed into a dark outline through the mipmaps.
    expect(black).toBe(0);
    // The corner lies outside every crown and must face the viewer.
    expect([...pixels.slice(0, 4)]).toEqual([128, 128, 255, 0]);
    expect(empty).toBeGreaterThan(0);
  });
  expect(atlases).toBeGreaterThan(0);
});
