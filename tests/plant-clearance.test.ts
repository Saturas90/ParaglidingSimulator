import * as T from "three";
import { expect, it } from "vitest";
import {
  plantClearance,
  plantLaneRanges,
  plantOpenGround,
} from "../src/view/plant-clearance";

const material = new T.MeshBasicMaterial();

function triangles(points: [number, number, number][]) {
  const geometry = new T.BufferGeometry();
  geometry.setAttribute(
    "position",
    new T.Float32BufferAttribute(
      points.flatMap(([x, y, h]) => [x, h, -y]),
      3,
    ),
  );
  return geometry;
}

it("keeps the rendered road edge, including a bridge and the shoreline clipping", () => {
  const scene = new T.Scene();
  const geometry = triangles([
    [24, 10, 450],
    [30, 10, 450],
    [24, 18, 455],
    [-26, 0, 100],
    [-22, 0, 100],
    [-26, 4, 100],
    [100, 100, 100],
    [106, 100, 100],
    [100, 108, 100],
    [102, 102, 100],
  ]);
  geometry.setIndex([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  geometry.setAttribute(
    "water",
    new T.Float32BufferAttribute([-1, -1, -1, -1, 1, -1, 1, 1, 1, -1], 1),
  );
  const road = new T.Mesh(geometry, material);
  road.name = "Mapped roads and trails";
  scene.add(road);

  const occupied = plantClearance(scene);
  expect(occupied(25, 11, 0)).toBe(true);
  expect(occupied(23, 11, 1)).toBe(true);
  expect(occupied(22.99, 11, 1)).toBe(false);
  expect(occupied(29, 16, 1)).toBe(false);
  expect(occupied(-25, 0.5, 0.1)).toBe(true);
  expect(occupied(-23, 0.5, 0.1)).toBe(false);
  expect(occupied(102, 102, 1)).toBe(false);
});

it("accounts for transformed roof edges in any detail level and leaves open courtyards", () => {
  const scene = new T.Scene();
  const village = new T.Group();
  village.name = "Lake villages";
  village.position.set(70, 500, -30);
  const roof = new T.InstancedMesh(new T.BoxGeometry(2, 0.1, 10), material, 1);
  roof.setMatrixAt(0, new T.Matrix4().makeTranslation(4, 15, 0));
  const lod = new T.LOD();
  lod.addLevel(roof, 0);
  lod.addLevel(new T.Object3D(), 50);
  lod.update(new T.PerspectiveCamera());
  const walls = new T.InstancedMesh(new T.BoxGeometry(), material, 5);
  for (const [i, [x, z, width, depth]] of [
    [-4, 0, 1, 8],
    [4, 0, 1, 8],
    [0, -4, 8, 1],
    [0, 4, 8, 1],
    [0, 0, 8, 8],
  ].entries()) {
    walls.setMatrixAt(
      i,
      new T.Matrix4().makeScale(width, 1, depth).setPosition(x, 0, z),
    );
  }
  plantOpenGround.set(walls, new Set([4]));
  village.add(walls, lod);
  scene.add(village);

  const occupied = plantClearance(scene);
  expect(occupied(75.5, 30, 0.5)).toBe(true);
  expect(occupied(75.5, 30, 0.49)).toBe(false);
  expect(occupied(70, 30, 1)).toBe(false);
  expect(occupied(70, 33, 0.5)).toBe(true);
});

it("indexes fallback lanes without shadows and keeps the finite edges of vertical walls", () => {
  const scene = new T.Scene();
  const village = new T.Group();
  village.name = "Lake villages";
  const ground = triangles([
    [-10, -5, 0],
    [-4, -5, 0],
    [-7, -1, 0],
    [-10, -1, 0],
    [-4, -1, 0],
    [-7, 3, 0],
    [-10, 5, 0],
    [-4, 5, 0],
    [-7, 9, 0],
  ]);
  ground.setIndex([3, 4, 5, 0, 1, 2, 6, 7, 8]);
  ground.setAttribute(
    "opacity",
    new T.Float32BufferAttribute([1, 1, 0, 1, 1, 0, 0, 0, 0], 1),
  );
  plantLaneRanges.set(ground, [[3, 9]]);
  village.add(new T.Mesh(ground, material));
  const buildings = new T.Group();
  buildings.name = "Mapped buildings";
  buildings.add(
    new T.Mesh(
      triangles([
        [1, 1, 0],
        [4, 4, 0],
        [1, 1, 8],
      ]),
      material,
    ),
  );
  scene.add(village, buildings);

  const occupied = plantClearance(scene);
  expect(occupied(-7, -4, 0)).toBe(true);
  expect(occupied(-7, 0, 0)).toBe(false);
  expect(occupied(-7, 6, 0)).toBe(false);
  expect(occupied(2, 2, 0)).toBe(true);
  expect(occupied(5, 5, Math.SQRT2)).toBe(true);
  expect(occupied(5, 5, 1)).toBe(false);
});
