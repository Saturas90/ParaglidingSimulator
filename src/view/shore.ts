import * as T from "three";
import type { Site } from "./piers";
import {
  center,
  contains,
  inside,
  waterThreshold,
  type Terrain,
} from "../sim/area";

// Each layer contributes only its visible triangles. Their signed depth is
// the same piecewise linear function as Terrain.surface, including at a seam.
export function shore(
  scene: T.Scene,
  world: Terrain,
  geometry: T.BufferGeometry,
  step: number,
  sites: Site[],
) {
  const pos = geometry.getAttribute("position");
  const water = geometry.getAttribute("water");
  const indices = geometry.getIndex()!;
  const distance = new Float32Array(pos.count).fill(500);
  if (!world.area.water.length) return distance;
  const target = center(world.area.task.polygon);
  const [startX, startY] = world.area.scenarios.flight.at;
  const placements: number[] = [];
  let seed = 8943;
  const random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;

  function cut(from: number, to: number) {
    const t =
      (waterThreshold - water.getX(from)) / (water.getX(to) - water.getX(from));
    return new T.Vector2(
      T.MathUtils.lerp(pos.getX(from), pos.getX(to), t),
      -T.MathUtils.lerp(pos.getZ(from), pos.getZ(to), t),
    );
  }

  function bank(single: number, other: number, last: number) {
    const a = cut(single, other),
      b = cut(single, last);
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (!length) return;
    for (const k of [single, other, last]) {
      const x = pos.getX(k) - a.x,
        y = -pos.getZ(k) - a.y;
      const t = T.MathUtils.clamp((x * dx + y * dy) / (length * length), 0, 1);
      distance[k] = Math.min(distance[k], Math.hypot(x - dx * t, y - dy * t));
    }
    const near = Math.hypot(target.x - a.x, target.y - a.y);
    if (near > 5900) return;
    const density = near < 400 ? 0.17 : near < 1500 ? 0.62 : 2.9;
    // The cross product tells which side of a contour segment is dry.
    const sign =
      Math.sign(
        dx * (-pos.getZ(single) - a.y) - dy * (pos.getX(single) - a.x),
      ) * (water.getX(single) < waterThreshold ? 1 : -1);
    const nx = (-dy * sign) / length,
      ny = (dx * sign) / length;
    if (near > 460 && near < 3400 && length > 13)
      sites.push({ x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5, nx, ny });
    for (
      let d = density * random();
      d < length;
      d += density * (0.46 + 1.24 * random())
    ) {
      const x = a.x + (dx * d) / length,
        y = a.y + (dy * d) / length;
      const headland =
        0.5 +
        0.24 * Math.cos(x * 0.17 - y * 0.06) +
        0.26 * Math.sin(y * 0.34 + x * 0.15);
      // Cluster outcrops on spurs and leave open stretches of beach. Scatter
      // along the tangent too, so no row of stones traces the triangle edges.
      if (random() > 0.14 + 0.82 * headland) continue;
      const size = 0.065 + random() ** 2 * (0.18 + headland ** 3 * 1.03);
      const r = size * Math.min(3.1, 1 + near / 1600);
      const back = 0.32 * r + random() ** 1.5 * (2.5 + headland * 2.7);
      const along = (random() - 0.5) * Math.min(16, step * 1.65);
      const east = x + nx * back + ny * along,
        north = y + ny * back - nx * along;
      if (
        !contains(world.grids.at(-1)!, east, north) ||
        inside(world.area.task.polygon, east, north) ||
        Math.hypot(startX - east, startY - north) < 80
      )
        continue;
      const s = world.surface(east, north);
      if (s.water || s.depth < (near < 400 ? -1.27 : -3) || s.normal.z < 0.45)
        continue;
      placements.push(
        east,
        s.height,
        -north,
        r,
        Math.atan2(dy, dx) + 0.93 * (random() - 0.5),
        random(),
        random(),
      );
    }
  }

  for (let i = 0; i < indices.count; i += 3) {
    const a = indices.getX(i),
      b = indices.getX(i + 1),
      c = indices.getX(i + 2);
    const wa = water.getX(a) >= waterThreshold,
      wb = water.getX(b) >= waterThreshold,
      wc = water.getX(c) >= waterThreshold;
    if (wa === wb && wb === wc) continue;
    if (wa === wb) bank(c, a, b);
    else if (wb === wc) bank(a, b, c);
    else bank(b, c, a);
  }
  if (placements.length) outcrops(scene, placements);
  return distance;
}

// Propagate metres from the contour into both the shallows and the beach.
// Filter the bed colour across raster corners without smoothing the contact
// surface or moving the physical water boundary.
export function shelf(
  distance: Float32Array,
  depth: number[],
  width: number,
  step: number,
) {
  const diagonal = Math.SQRT2 * step;
  for (const sign of [1, -1]) {
    for (
      let k = sign > 0 ? 0 : distance.length - 1;
      k >= 0 && k < distance.length;
      k += sign
    ) {
      const x = k % width;
      const prev = k - sign * width;
      if (x - sign >= 0 && x - sign < width)
        distance[k] = Math.min(distance[k], distance[k - sign] + step);
      if (prev < 0 || prev >= distance.length) continue;
      distance[k] = Math.min(distance[k], distance[prev] + step);
      if (x > 0)
        distance[k] = Math.min(distance[k], distance[prev - 1] + diagonal);
      if (x < width - 1)
        distance[k] = Math.min(distance[k], distance[prev + 1] + diagonal);
    }
  }
  for (let k = 0; k < distance.length; k++)
    if (depth[k] < waterThreshold) distance[k] *= -1;
  const band = new Float32Array(distance.length * 2);
  // A second pass covers the long diagonal across a corner between two cells.
  for (let pass = 0; pass < 2; pass++) {
    for (let k = 0; k < distance.length; k++) {
      const x = k % width;
      let d = distance[k];
      if (k >= width && k < distance.length - width && x > 0 && x < width - 1) {
        d =
          (4 * d +
            2 *
              (distance[k - 1] +
                distance[k + 1] +
                distance[k - width] +
                distance[k + width]) +
            distance[k - width - 1] +
            distance[k - width + 1] +
            distance[k + width - 1] +
            distance[k + width + 1]) /
          16;
      }
      band[k * 2] = d;
      band[k * 2 + 1] = d / Math.min(50, 5 + step * 0.59);
    }
    if (!pass)
      for (let k = 0; k < distance.length; k++) distance[k] = band[k * 2];
  }
  return new T.BufferAttribute(band, 2);
}

function outcrops(scene: T.Scene, placements: number[]) {
  const stone = new T.IcosahedronGeometry(1, 1);
  const positions = stone.getAttribute("position");
  const tint = [];
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i),
      y = positions.getY(i),
      z = positions.getZ(i);
    const split = 0.95 + 0.128 * Math.sin(x * 5.2 + y * 7.1 + z * 2.8);
    positions.setXYZ(
      i,
      x * split + y * 0.16,
      Math.min(0.81, y * split - 0.16 * z),
      z * split,
    );
    const shade = 0.6 + 0.34 * y;
    tint.push(shade, shade, shade);
  }
  stone.setAttribute("color", new T.Float32BufferAttribute(tint, 3));
  stone.computeVertexNormals();
  const stones = new T.InstancedMesh(
    stone,
    new T.MeshLambertMaterial({ vertexColors: true }),
    placements.length / 7,
  );
  const dummy = new T.Object3D(),
    colour = new T.Color();
  const shale = new T.Color(0x585956),
    limestone = new T.Color(0xcbbca3);
  for (let i = 0; i < placements.length; i += 7) {
    const size = placements[i + 3];
    dummy.position.fromArray(placements, i);
    dummy.rotation.set(0, placements[i + 4], (placements[i + 5] - 0.5) * 0.51);
    dummy.scale.set(
      size,
      0.35 * size + 0.46 * size * placements[i + 5],
      size * 0.64,
    );
    dummy.updateMatrix();
    stones.setMatrixAt(i / 7, dummy.matrix);
    stones.setColorAt(
      i / 7,
      colour.lerpColors(shale, limestone, placements[i + 6]),
    );
  }
  scene.add(stones);
}
