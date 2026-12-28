import { z } from "zod";
import { add, clamp, mix, rad, unit, v, type Vec } from "./math";
z.config({ jitless: true });
const point = z.tuple([z.number(), z.number()]);
export type Point = z.infer<typeof point>;
const polygon = z
  .array(point)
  .min(3)
  .max(1024)
  .refine(
    (p) =>
      Math.abs(
        p.reduce((a, [x, y], i) => {
          const [u, w] = p[(i + 1) % p.length];
          return a + x * w - u * y;
        }, 0),
      ) > 0,
  );
const start = z.object({
  at: point,
  altitude: z.number(),
  heading: z.number().min(0).max(360),
});
const id = z.string().regex(/^[a-z0-9-]+$/);
const ref = z.object({ id, version: z.int().positive() });
const label = z.string().trim().min(1).max(1024);
const grid = z.object({
  x: z.number(),
  y: z.number(),
  step: z.number().positive(),
  nx: z.int().min(2).max(4097),
  ny: z.int().min(2).max(4097),
  file: z
    .string()
    .regex(/^[a-z0-9-]+\.bin$/)
    .optional(),
  samples: z.array(z.int().min(-32768).max(32767)).optional(),
});
export const schema = ref.extend({
  schema: z.literal(1),
  name: label,
  origin: z.object({
    lat: z.number().min(-89).max(89),
    lon: z.number().min(-180).max(180),
  }),
  datum: label,
  heightOffset: z.int().min(-1000).max(9000).optional(),
  thermals: z.array(point).min(1).max(256).optional(),
  valleyAxis: z.enum(["east", "north"]).optional(),
  // Triggers of the sustained thermals with their lift in m/s at the best
  // time of day, and the height the lift reaches by local clock time.
  day: z
    .object({
      // Usual start of a flight in local clock time.
      hour: z.number().min(8).max(20),
      tops: z
        .array(z.tuple([z.number().min(0).max(24), z.number()]))
        .min(1)
        .max(24)
        .refine((tops) => tops.every(([h], i) => !i || h > tops[i - 1][0])),
      triggers: z
        .array(
          z.object({
            name: label.optional(),
            at: point,
            strength: z.number().min(0.5).max(6),
          }),
        )
        .min(1)
        .max(256),
    })
    .optional(),
  water: z.array(z.object({ polygon, level: z.number() })),
  task: ref.extend({ polygon }),
  // "approach" is the short final along the field, which scenery keeps clear.
  // "landing" starts the exercise high beside it in still air.
  scenarios: z.object({
    flight: start,
    approach: start,
    landing: start.omit({ heading: true }),
  }),
  sources: z
    .array(z.object({ title: label, license: label, resolution: label }))
    .min(1),
  grids: z.array(grid).min(1).max(8),
});
export type Area = z.infer<typeof schema>;
type Grid = z.infer<typeof grid> & { data: Int16Array | Int32Array };
export function inside(poly: Point[], x: number, y: number) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = poly[i],
      [c, d] = poly[j];
    if (y > b !== y > d && x < ((c - a) * (y - b)) / (d - b) + a) hit = !hit;
  }
  return hit;
}
export function center(poly: Point[]) {
  return poly.reduce(
    (a, [x, y]) => v(a.x + x / poly.length, a.y + y / poly.length),
    v(),
  );
}
export const fixedStart = ({
  at,
  altitude,
  heading,
}: z.infer<typeof start>) => ({
  p: v(...at, altitude),
  heading: heading * rad,
});
// Wind carries the wing along until it lands. Each metre per second moves the
// start 50 m upwind, so the spot stays in reach. The nose points at the spot,
// turned up to 10 degrees towards the final.
export function landingStart({ scenarios, task }: Area, wind: Vec) {
  const { at, altitude } = scenarios.landing;
  const p = add(v(...at, altitude), wind, -50);
  const spot = center(task.polygon);
  const bearing = Math.atan2(spot.x - p.x, spot.y - p.y);
  const turn = scenarios.approach.heading * rad - bearing;
  const nearest = Math.atan2(Math.sin(turn), Math.cos(turn));
  return { p, heading: bearing + clamp(nearest, -10 * rad, 10 * rad) };
}
export const contains = (g: Grid, x: number, y: number) =>
  x >= g.x &&
  y >= g.y &&
  x <= g.x + (g.nx - 1) * g.step &&
  y <= g.y + (g.ny - 1) * g.step;
// Each cell is split along its SE–NW diagonal, exactly as in the mesh.
function sample(g: Grid, x: number, y: number, wet?: Float32Array) {
  const u = clamp((x - g.x) / g.step, 0, g.nx - 1),
    w = clamp((y - g.y) / g.step, 0, g.ny - 1);
  const i = Math.min(g.nx - 2, Math.floor(u)),
    j = Math.min(g.ny - 2, Math.floor(w));
  const k = j * g.nx + i,
    a = g.data[k],
    b = g.data[k + 1],
    c = g.data[k + g.nx],
    d = g.data[k + g.nx + 1];
  const dx = u - i,
    dy = w - j;
  const lower = dx + dy <= 1;
  const sx = lower ? b - a : d - c,
    sy = lower ? c - a : d - b;
  const depth = wet
    ? lower
      ? wet[k] * (1 - dx - dy) + wet[k + 1] * dx + wet[k + g.nx] * dy
      : wet[k + g.nx + 1] * (dx + dy - 1) +
        wet[k + 1] * (1 - dy) +
        wet[k + g.nx] * (1 - dx)
    : -1;
  return {
    depth,
    water: depth >= waterThreshold,
    height:
      (lower ? a + sx * dx + sy * dy : d - sx * (1 - dx) - sy * (1 - dy)) / 10,
    normal: unit(v(-sx, -sy, 10 * g.step)),
  };
}
export const waterThreshold = -0.001;
export class Terrain {
  private readonly depth: Float32Array[];
  constructor(
    readonly area: Area,
    readonly grids: Grid[],
  ) {
    // Interpolate signed water depth on the same triangles as terrain.
    this.depth = grids.map((g) =>
      Float32Array.from(g.data, (h, k) => {
        const x = g.x + (k % g.nx) * g.step,
          y = g.y + Math.floor(k / g.nx) * g.step;
        let level = -Infinity;
        for (const pond of area.water)
          if (inside(pond.polygon, x, y)) level = Math.max(level, pond.level);
        return Number.isFinite(level) ? level - h / 10 : -1000;
      }),
    );
  }
  // Conservative broad phase for the swept wing. The highest point of a
  // triangle cannot exceed its highest vertex.
  ceiling(a: Vec, b: Vec, r: number) {
    let max = -Infinity;
    for (const g of this.grids) {
      const x0 = Math.floor((Math.min(a.x, b.x) - r - g.x) / g.step),
        x1 = Math.ceil((Math.max(a.x, b.x) + r - g.x) / g.step);
      const y0 = Math.floor((Math.min(a.y, b.y) - r - g.y) / g.step),
        y1 = Math.ceil((Math.max(a.y, b.y) + r - g.y) / g.step);
      for (let y = Math.max(0, y0); y <= Math.min(y1, g.ny - 1); y++)
        for (let x = Math.max(0, x0); x <= Math.min(x1, g.nx - 1); x++)
          max = Math.max(max, g.data[y * g.nx + x]);
      if (x0 >= 0 && y0 >= 0 && x1 < g.nx && y1 < g.ny) break;
    }
    return max / 10;
  }
  surface(x: number, y: number) {
    const i = this.grids.findIndex((t) => contains(t, x, y));
    return sample(this.grids.at(i)!, x, y, this.depth.at(i));
  }
  // Height is linear between grid boundaries and mesh diagonals. Test
  // every crossing, including when both endpoints clear a ridge.
  sweep(a: Vec, b: Vec) {
    const cuts = [1];
    for (const g of this.grids) {
      if (
        !contains(g, a.x, a.y) &&
        !contains(g, b.x, b.y) &&
        (Math.max(a.x, b.x) < g.x ||
          Math.max(a.y, b.y) < g.y ||
          Math.min(a.x, b.x) > g.x + (g.nx - 1) * g.step ||
          Math.min(a.y, b.y) > g.y + (g.ny - 1) * g.step)
      )
        continue;
      for (const [p, q] of [
        [a.x - g.x, b.x - g.x],
        [a.y - g.y, b.y - g.y],
        [a.x + a.y - g.x - g.y, b.x + b.y - g.x - g.y],
      ]) {
        for (
          let k = Math.floor(Math.min(p, q) / g.step) + 1;
          k * g.step < Math.max(p, q);
          k++
        )
          cuts.push((k * g.step - p) / (q - p));
      }
    }
    let last = 0,
      gap = a.z - this.surface(a.x, a.y).height;
    if (gap <= 0) return { position: a, fraction: 0 };
    for (const t of cuts.sort((l, r) => l - r)) {
      const p = mix(a, b, t),
        h = p.z - this.surface(p.x, p.y).height;
      if (h <= 0) {
        const fraction = last + ((t - last) * gap) / (gap - h);
        return { position: mix(a, b, fraction), fraction };
      }
      last = t;
      gap = h;
    }
  }
}
export async function loadArea(
  raw: unknown,
  read: (file: string) => Promise<ArrayBuffer>,
) {
  const area = schema.parse(raw);
  const grids: Grid[] = [];
  for (const g of area.grids) {
    if (!!g.file === !!g.samples || g.nx * g.ny > 4e6)
      throw Error("Invalid raster");
    const stored = g.file
      ? new Int16Array(await read(g.file))
      : Int16Array.from(g.samples!);
    if (stored.length !== g.nx * g.ny) throw Error("Raster length");
    // Decode once so collision, normals, lighting and map use the same MSL grid.
    const shift = (area.heightOffset ?? 0) * 10;
    const data = shift ? Int32Array.from(stored, (h) => h + shift) : stored;
    const inner = grids.at(-1);
    if (inner) {
      const coords = [
        inner.x - g.x,
        inner.y - g.y,
        inner.step * (inner.nx - 1),
        inner.step * (inner.ny - 1),
      ];
      if (
        g.step % inner.step ||
        coords.some((n) => n % g.step) ||
        !contains({ ...g, data }, inner.x, inner.y) ||
        !contains({ ...g, data }, inner.x + coords[2], inner.y + coords[3])
      )
        throw Error("Grid alignment");
    }
    grids.push({ ...g, data });
  }
  // Require continuous grid borders within decimetre quantisation.
  for (let k = grids.length - 2; k >= 0; k--) {
    const g = grids[k],
      outer = grids[k + 1];
    for (let j = 0; j < g.ny; j++)
      for (let i = 0; i < g.nx; i++) {
        if (i && j && i < g.nx - 1 && j < g.ny - 1) continue;
        const expected = sample(
          outer,
          g.x + g.step * i,
          g.y + g.step * j,
        ).height;
        if (Math.abs(g.data[j * g.nx + i] / 10 - expected) > 0.101)
          throw Error("Grid seam");
      }
  }
  const world = new Terrain(area, grids);
  for (const p of [
    ...(area.thermals ?? []),
    ...(area.day?.triggers.map(({ at }) => at) ?? []),
  ])
    if (!contains(grids.at(-1)!, ...p) || world.surface(...p).water)
      throw Error("Thermal source outside land");
  for (const s of Object.values(area.scenarios)) {
    if (
      !contains(grids.at(-1)!, ...s.at) ||
      world.surface(...s.at).height >= s.altitude
    )
      throw Error("Unsafe spawn");
  }
  if (area.task.polygon.some((p) => !contains(grids.at(-1)!, ...p)))
    throw Error("Target outside terrain");
  return world;
}
