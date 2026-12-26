import * as T from "three";
import type { Terrain } from "../sim/area";
import type { BuildingPart } from "./part-data";

// Directed edges follow the CCW exterior and the clockwise courtyards.
// Matching the opposite edge identifies party walls, including returns.
export function edgeKey(a: T.Vector2, b: T.Vector2) {
  return [a.x, a.y, b.x, b.y].join(",");
}

export function subdivide(world: Terrain, parts: BuildingPart[], base: number) {
  const sides = new Map<string, number>();
  const units = parts.map((part) => {
    const rings = part.rings.map((r) => r.map(([x, y]) => new T.Vector2(x, y)));
    let low = Infinity,
      high = -Infinity;
    for (const ring of rings)
      for (const [i, a] of ring.entries()) {
        const b = ring[(i + 1) % ring.length];
        const count = Math.ceil(a.distanceTo(b) / 2);
        for (let j = 0; j < count; j++) {
          const { height } = world.surface(
            T.MathUtils.lerp(a.x, b.x, j / count),
            T.MathUtils.lerp(a.y, b.y, j / count),
          );
          low = Math.min(low, height);
          high = Math.max(high, height);
        }
      }
    // QB has a common vertical reference within this block. Apply its
    // relative steps to the local game terrain, limiting the mismatch to
    // half a storey where a coarse slope replaces mapped terraces.
    const reference = T.MathUtils.clamp(base + part.base, low - 1.5, low + 1.5);
    const target = reference + part.height;
    const eaves = Math.max(target, high + 0.9);
    for (const ring of rings)
      for (const [i, a] of ring.entries()) {
        sides.set(edgeKey(a, ring[(i + 1) % ring.length]), eaves);
      }
    return {
      id: part.id,
      rings,
      low,
      eaves,
      rise: part.height,
      raised: eaves > target,
    };
  });
  return { units, sides };
}

// A narrow addition can drain toward the street while the high edge
// meets the neighbouring wall below its eaves. Do not span across courts.
export function leanTo(
  rings: T.Vector2[][],
  sides: Map<string, number>,
  eaves: number,
  area: number,
) {
  if (rings.length !== 1 || area > 100) return;
  const outer = rings[0];
  let longest = 0;
  let plane:
    | { height: (p: T.Vector2) => number; direction: T.Vector2; pitch: number }
    | undefined;
  for (const [i, a] of outer.entries()) {
    const b = outer[(i + 1) % outer.length],
      neighbour = sides.get(edgeKey(b, a));
    if (neighbour === undefined || neighbour - eaves < 1.3) continue;
    const length = a.distanceTo(b);
    if (length <= longest || length < 3) continue;
    const across = new T.Vector2(a.y - b.y, b.x - a.x).divideScalar(length);
    const atWall = across.dot(a);
    const offsets = outer.map((p) => across.dot(p) - atWall);
    const run = Math.max(...offsets);
    if (
      Math.min(...offsets) < -0.06 ||
      run > 7 ||
      run < 1 ||
      length * run < area * 0.7
    )
      continue;
    const pitch = Math.min(0.29, (neighbour - eaves - 0.35) / run);
    if (pitch < 0.14) continue;
    longest = length;
    plane = {
      height: (p) => eaves + pitch * (run - (across.dot(p) - atWall)),
      direction: new T.Vector2(across.y, -across.x),
      pitch,
    };
  }
  return plane;
}
