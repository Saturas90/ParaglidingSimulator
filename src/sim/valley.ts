import { center, type Terrain } from "./area";
import { clamp, scale, unit, v, type Vec } from "./math";

type Transect = { x: number; floor: number; width: number };
export type Valley = {
  eastward?: boolean;
  speed: number;
  south: number;
  spacing: number;
  sections: Transect[];
};

// Fit one corridor to low ground around the task. This is
// scenario data, sampled once and stored with the weather in snapshots.
export function valleyProfile(world: Terrain, speed: number): Valley {
  const origin = center(world.area.task.polygon);
  // In an east-west valley the longitudinal coordinate is east and the
  // cross sections run south to north. Return wind in world axes below.
  const eastward = world.area.valleyAxis === "east";
  const grid = world.grids.at(-1)!;
  const outer = eastward
    ? { x: grid.y, y: grid.x, nx: grid.ny, ny: grid.nx, step: grid.step }
    : grid;
  if (eastward) [origin.x, origin.y] = [origin.y, origin.x];
  const west = Math.max(outer.x, origin.x - 8500);
  const east = Math.min(outer.x + (outer.nx - 1) * outer.step, origin.x + 8500);
  const south = Math.max(outer.y, origin.y - 9000);
  const north = Math.min(
    outer.y + (outer.ny - 1) * outer.step,
    origin.y + 9000,
  );
  const spacing = (north - south) / 24;
  const sections: Transect[] = [];
  for (let i = 0; i <= 24; i++) {
    const y = south + spacing * i;
    const dx = (east - west) / 128;
    const heights = Array.from({ length: 129 }, (_, j) =>
      eastward
        ? world.surface(y, west + j * dx).height
        : world.surface(west + j * dx, y).height,
    );
    const floor = Math.min(...heights);
    let total = 0,
      weightedX = 0;
    for (const [j, height] of heights.entries()) {
      const weight = Math.exp((floor - height) / 110);
      total += weight;
      weightedX += weight * (west + j * dx);
    }
    sections.push({
      x: weightedX / total,
      floor,
      width: Math.max(600, total * dx),
    });
  }
  return { speed, south, spacing, sections, ...(eastward ? { eastward } : {}) };
}

// Smooth adjacent cross sections with a quadratic B-spline. Its tangent
// steers the flow around bends. Constrictions strengthen it locally.
export function valleyWind(valley: Valley, p: Vec, time: number, seed: number) {
  const { sections, south, spacing, speed } = valley;
  const along = valley.eastward ? p.x : p.y;
  const across = valley.eastward ? p.y : p.x;
  const u = (along - south) / spacing;
  const last = sections.length - 1;
  if (u <= 0 || u >= last) return v();
  const i = Math.round(u),
    t = u - i;
  const a = sections[Math.max(0, i - 1)],
    b = sections[i],
    c = sections[Math.min(last, i + 1)];
  const blend = (key: keyof Transect) =>
    0.5 * (0.5 - t) ** 2 * a[key] +
    (0.75 - t * t) * b[key] +
    0.5 * (0.5 + t) ** 2 * c[key];
  const tangent = ((0.5 - t) * (b.x - a.x) + (0.5 + t) * (c.x - b.x)) / spacing;
  const width = blend("width");
  const lateral = (across - blend("x")) / (0.68 * width + 2100);
  const height = Math.max(0, p.z - blend("floor")) / 1800;
  const envelope =
    Math.exp(-lateral * lateral - height * height) *
    clamp(Math.min(u, last - u));
  const channel = clamp(Math.sqrt(4000 / width), 0.65, 1.35);
  const pulse =
    0.9 + 0.1 * Math.sin(seed + time / 93 - (Math.sign(speed) * along) / 1150);
  return scale(
    unit(valley.eastward ? v(1, tangent) : v(tangent, 1)),
    speed * channel * envelope * pulse,
  );
}
