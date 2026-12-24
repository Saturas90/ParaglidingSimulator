import * as T from "three";
import { waterThreshold } from "../sim/area";

type IndexRange = readonly [from: number, to: number];

// Decorative lanes and contact shadows share a draw, as do the castle floor
// and its walls. Keep their placement semantics alongside the drawn meshes.
export const plantLaneRanges = new WeakMap<T.BufferGeometry, IndexRange[]>();
export const plantOpenGround = new WeakMap<T.InstancedMesh, Set<number>>();

const cellSize = 24;
const cell = (coordinate: number) => Math.floor(coordinate / cellSize);

function segmentDistanceSquared(
  x: number,
  y: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
) {
  const u = bx - ax;
  const v = by - ay;
  const t = T.MathUtils.clamp(
    ((x - ax) * u + (y - ay) * v) / (u * u + v * v || 1),
    0,
    1,
  );
  return (x - ax - t * u) ** 2 + (y - ay - t * v) ** 2;
}

function intersects(
  x: number,
  y: number,
  radiusSquared: number,
  triangles: number[],
  i: number,
) {
  const ax = triangles[i],
    ay = triangles[i + 1];
  const bx = triangles[i + 2],
    by = triangles[i + 3];
  const cx = triangles[i + 4],
    cy = triangles[i + 5];
  const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  // Vertical faces still occupy a segment. A collinear projection has no
  // interior, even when the plant centre lies on its infinite extension.
  if (area !== 0) {
    const ab = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    const bc = (cx - bx) * (y - by) - (cy - by) * (x - bx);
    const ca = (ax - cx) * (y - cy) - (ay - cy) * (x - cx);
    if (
      area > 0 ? ab >= 0 && bc >= 0 && ca >= 0 : ab <= 0 && bc <= 0 && ca <= 0
    )
      return true;
  }
  return (
    segmentDistanceSquared(x, y, ax, ay, bx, by) <= radiusSquared ||
    segmentDistanceSquared(x, y, bx, by, cx, cy) <= radiusSquared ||
    segmentDistanceSquared(x, y, cx, cy, ax, ay) <= radiusSquared
  );
}

/** Index the horizontal projections of paved ways and buildings once. */
export function plantClearance(scene: T.Scene) {
  const triangles: number[] = [];
  const rows = new Map<number, Map<number, number[]>>();
  function add(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    cx: number,
    cy: number,
  ) {
    const west = Math.min(ax, bx, cx),
      east = Math.max(ax, bx, cx);
    const south = Math.min(ay, by, cy),
      north = Math.max(ay, by, cy);
    const index = triangles.length;
    triangles.push(ax, ay, bx, by, cx, cy, west, south, east, north);
    for (let j = cell(south); j <= cell(north); j++) {
      let row = rows.get(j);
      if (!row) rows.set(j, (row = new Map()));
      for (let i = cell(west); i <= cell(east); i++) {
        const bucket = row.get(i);
        if (bucket) bucket.push(index);
        else row.set(i, [index]);
      }
    }
  }

  const instance = new T.Matrix4();
  const transform = new T.Matrix4();
  const roadWaterLevel = Math.fround(waterThreshold);
  function addMesh(mesh: T.Mesh, road: boolean) {
    const geometry = mesh.geometry;
    const position = geometry.getAttribute("position");
    const index = geometry.getIndex();
    const water = road ? geometry.getAttribute("water") : undefined;
    const lanes = plantLaneRanges.get(geometry);
    const opacity = lanes && geometry.getAttribute("opacity");
    const ranges = lanes ?? [[0, index?.count ?? position.count]];
    const x = new Float64Array(position.count);
    const y = new Float64Array(position.count);
    const instanced = mesh instanceof T.InstancedMesh ? mesh : undefined;
    const open = instanced && plantOpenGround.get(instanced);

    function triangle(a: number, b: number, c: number) {
      if (
        opacity &&
        opacity.getX(a) === 0 &&
        opacity.getX(b) === 0 &&
        opacity.getX(c) === 0
      )
        return;
      if (water) {
        const dry =
          Number(water.getX(a) < roadWaterLevel) +
          Number(water.getX(b) < roadWaterLevel) +
          Number(water.getX(c) < roadWaterLevel);
        if (dry === 0) return;
        if (dry < 3) {
          // The shader discards the wet part along this interpolated edge.
          const vertices = [a, b, c];
          const polygon: [number, number][] = [];
          for (let edge = 0; edge < 3; edge++) {
            const from = vertices[edge],
              to = vertices[(edge + 1) % 3];
            const d0 = water.getX(from),
              d1 = water.getX(to);
            const fromDry = d0 < roadWaterLevel;
            const toDry = d1 < roadWaterLevel;
            if (fromDry) polygon.push([x[from], y[from]]);
            if (fromDry !== toDry) {
              const t = (roadWaterLevel - d0) / (d1 - d0);
              polygon.push([
                T.MathUtils.lerp(x[from], x[to], t),
                T.MathUtils.lerp(y[from], y[to], t),
              ]);
            }
          }
          for (let j = 2; j < polygon.length; j++)
            add(...polygon[0], ...polygon[j - 1], ...polygon[j]);
          return;
        }
      }
      add(x[a], y[a], x[b], y[b], x[c], y[c]);
    }

    for (let i = 0; i < (instanced?.count ?? 1); i++) {
      if (open?.has(i)) continue;
      let matrix = mesh.matrixWorld;
      if (instanced) {
        instanced.getMatrixAt(i, instance);
        matrix = transform.multiplyMatrices(mesh.matrixWorld, instance);
      }
      const e = matrix.elements;
      for (let j = 0; j < position.count; j++) {
        const px = position.getX(j),
          py = position.getY(j),
          pz = position.getZ(j);
        x[j] = e[0] * px + e[4] * py + e[8] * pz + e[12];
        y[j] = -(e[2] * px + e[6] * py + e[10] * pz + e[14]);
      }
      for (const [from, to] of ranges) {
        for (let j = from; j < to; j += 3) {
          if (index)
            triangle(index.getX(j), index.getX(j + 1), index.getX(j + 2));
          else triangle(j, j + 1, j + 2);
        }
      }
    }
  }

  for (const name of [
    "Mapped roads and trails",
    "Mapped buildings",
    "Lake villages",
  ]) {
    const group = scene.getObjectByName(name);
    if (!group) continue;
    group.updateWorldMatrix(true, true);
    // Include all levels so changing the camera cannot expose an overlap.
    group.traverse((object) => {
      if (object instanceof T.Mesh)
        addMesh(object, name === "Mapped roads and trails");
    });
  }

  return (x: number, y: number, radius: number) => {
    const west = x - radius,
      east = x + radius;
    const south = y - radius,
      north = y + radius;
    const radiusSquared = radius * radius;
    for (let j = cell(south); j <= cell(north); j++) {
      const row = rows.get(j);
      if (!row) continue;
      for (let i = cell(west); i <= cell(east); i++) {
        const bucket = row.get(i);
        if (!bucket) continue;
        for (const offset of bucket) {
          if (
            west <= triangles[offset + 8] &&
            east >= triangles[offset + 6] &&
            south <= triangles[offset + 9] &&
            north >= triangles[offset + 7] &&
            intersects(x, y, radiusSquared, triangles, offset)
          )
            return true;
        }
      }
    }
    return false;
  };
}
