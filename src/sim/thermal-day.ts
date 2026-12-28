import { contains, type Area, type Terrain } from "./area";
import { add, clamp, scale, v, type Vec } from "./math";
import { valleyWind, type Valley } from "./valley";

// Sustained thermals over one summer day. Each stands over its trigger for
// as long as the sun keeps the slope warm. Its strength follows the time of
// day, its cross-section the terrain edge below and the cloud above. All
// values are game assumptions, not a forecast.
export type Column = {
  base: Vec;
  // Tear-off edge as offsets from the base in metres east and north.
  edge: [number, number][];
  radius: number;
  strength: number;
  // Share of the strength every half hour from the start of the day.
  active: number[];
  // Drift of the rising air in metres east and north for every level.
  lean: [number, number][];
  rise: number;
  phase: number;
  reach: number;
};
export type ThermalDay = {
  // Local clock time in hours at the start of the flight.
  hour: number;
  columns: Column[];
  tops: Tops;
  shift?: Vec;
};
type Tops = NonNullable<Area["day"]>["tops"];
// One column cut at a given altitude and time.
export type Shape = {
  // World coordinates of the core line, alternating east and north.
  line: number[];
  phase: number;
  // Metres over which the lift sets in, and of the sinking rim around it.
  edge: number;
  rim: number;
  reach: number;
};

export const firstHour = 8,
  lastHour = 21,
  fullStrength = 6;
const ownSink = 1.1;
const level = 200;
const smooth = (x: number) => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};

// Unit vector towards the sun on 15 July in Central European Summer Time.
export function sunAt(hour: number, { lat, lon }: Area["origin"]) {
  const phi = (lat * Math.PI) / 180,
    declination = (21.5 * Math.PI) / 180;
  const solar = hour - 2 + lon / 15 - 0.1;
  const angle = ((solar - 12) * Math.PI) / 12;
  return v(
    -Math.cos(declination) * Math.sin(angle),
    Math.cos(phi) * Math.sin(declination) -
      Math.sin(phi) * Math.cos(declination) * Math.cos(angle),
    Math.sin(phi) * Math.sin(declination) +
      Math.cos(phi) * Math.cos(declination) * Math.cos(angle),
  );
}

// A slope releases thermals once the sun has warmed it for some hours and
// goes on for a while after the sun has left. East faces therefore work in
// the late morning, south faces around noon and west faces until evening.
export function slopeActivity(normal: Vec, origin: Area["origin"]) {
  const step = 1 / 12,
    memory = 1.3;
  const active: number[] = [];
  let warmth = 0;
  for (let i = 0; i <= (lastHour - 4) / step; i++) {
    const hour = 4 + i * step;
    if (hour >= firstHour && i % 6 === 0) {
      const mixing =
        smooth((hour - 8.8) / 2.4) * (1 - smooth((hour - 17.4) / 2.4));
      active.push(clamp((warmth - 0.24) / 0.36) * mixing);
    }
    const sun = sunAt(hour, origin);
    const beam =
      sun.z > 0.02
        ? Math.exp(-0.16 / sun.z) *
          Math.max(0, normal.x * sun.x + normal.y * sun.y + normal.z * sun.z)
        : 0;
    warmth += ((beam - warmth) * step) / memory;
  }
  return active;
}

export function activity(column: Pick<Column, "active">, hour: number) {
  const at = (hour - firstHour) * 2;
  if (at < 0 || at >= column.active.length - 1) return 0;
  const i = Math.floor(at);
  return (
    column.active[i] + (at - i) * (column.active[i + 1] - column.active[i])
  );
}

// Triggers of an area with their usual climb at any time of day, for the
// planner. A trigger close below the top of the thermals gives none.
export function triggerPlan(world: Terrain) {
  const { triggers = [], tops } = world.area.day ?? {};
  const columns = triggers.map((trigger) => ({
    at: trigger.at,
    base: world.surface(...trigger.at).height,
    lift: (trigger.strength + ownSink) * (1 - steadySwing),
    active: slopeActivity(
      slopeAt(world, ...trigger.at).normal,
      world.area.origin,
    ),
  }));
  return (hour: number) =>
    columns.map(({ at, base, lift, active }) => ({
      at,
      climb: tops
        ? bestClimb(
            lift * activity({ active }, hour),
            base,
            thermalTop(tops, hour),
          )
        : 0,
    }));
}

// Height that thermals reach at this time of day.
export function thermalTop(tops: Tops, hour: number) {
  const next = tops.findIndex(([h]) => h >= hour);
  if (next === 0) return tops[0][1];
  if (next < 0) return tops[tops.length - 1][1];
  const [h0, z0] = tops[next - 1],
    [h1, z1] = tops[next];
  return z0 + ((z1 - z0) * (hour - h0)) / (h1 - h0);
}

// Mean normal of the slope around a point, wider than single boulders.
export function slopeAt(world: Terrain, x: number, y: number, span = 90) {
  const h = (dx: number, dy: number) =>
    world.surface(x + dx * span, y + dy * span).height;
  const east = (h(1, 0) - h(-1, 0)) / (2 * span),
    north = (h(0, 1) - h(0, -1)) / (2 * span);
  const n = 1 / Math.hypot(east, north, 1);
  return {
    east,
    north,
    grade: Math.hypot(east, north),
    normal: v(-east * n, -north * n, n),
  };
}

// Follow the slope at the height of the trigger while it keeps its aspect.
// A straight shoulder gives a band of lift, a single rock a round thermal.
function tearOff(world: Terrain, base: Vec, limit: number) {
  const origin = slopeAt(world, base.x, base.y);
  const edge: [number, number][] = [[0, 0]];
  const grid = world.grids.at(-1)!;
  const stride = 80;
  for (const way of [1, -1]) {
    let x = base.x,
      y = base.y,
      slope = origin;
    for (let i = 0; i < limit; i++) {
      if (slope.grade < 0.12) break;
      let nx = x + (way * stride * -slope.north) / slope.grade,
        ny = y + (way * stride * slope.east) / slope.grade;
      if (!contains(grid, nx, ny)) break;
      slope = slopeAt(world, nx, ny);
      if (slope.grade < 0.12) break;
      const back = clamp(
        (base.z - world.surface(nx, ny).height) / slope.grade,
        -45,
        45,
      );
      nx += (back * slope.east) / slope.grade;
      ny += (back * slope.north) / slope.grade;
      const facing =
        (slope.east * origin.east + slope.north * origin.north) /
        (slope.grade * origin.grade);
      const ground = world.surface(nx, ny);
      if (
        facing < 0.55 ||
        ground.water ||
        Math.abs(ground.height - base.z) > 70
      )
        break;
      x = nx;
      y = ny;
      const point: [number, number] = [
        Math.round(x - base.x),
        Math.round(y - base.y),
      ];
      if (way > 0) edge.push(point);
      else edge.unshift(point);
    }
  }
  return edge;
}

const hash = (x: number, y: number, k: number) => {
  const n = Math.sin(x * 12.9898 + y * 78.233 + k * 37.719) * 43758.5453;
  return n - Math.floor(n);
};

export function thermalDay(
  world: Terrain,
  settings: {
    hour: number;
    strength: number;
    drift: Vec;
    shift?: Vec;
    valley?: Valley;
    seed: number;
  },
): ThermalDay | undefined {
  const plan = world.area.day;
  if (!plan) return;
  const { hour, strength, drift, shift, valley, seed } = settings;
  const highest = Math.max(...plan.tops.map(([, z]) => z));
  const columns = plan.triggers.map(
    ({ at: [x, y], strength: peak }): Column => {
      const base = v(x, y, world.surface(x, y).height);
      // Pilots name a thermal by the climb it gives. The air rises faster.
      const lift = (peak * strength) / fullStrength + ownSink;
      const rise = 2.2 + 0.4 * lift;
      // The rising air drifts with the mean wind and the valley breeze.
      const lean: [number, number][] = [[0, 0]];
      let at = base;
      for (let z = base.z; z < highest || lean.length < 2; z += level) {
        let wind = drift;
        if (valley)
          wind = add(
            wind,
            valleyWind(valley, add(at, v(0, 0, level / 2)), 0, seed),
          );
        at = add(at, add(wind, v(0, 0, rise)), level / rise);
        lean.push([at.x - x, at.y - y]);
      }
      const radius = 82 + 44 * hash(x, y, 1);
      const edge = tearOff(world, base, Math.floor(1 + 4 * hash(x, y, 2)));
      const span = Math.max(...edge.map(([a, b]) => Math.hypot(a, b)));
      const far = Math.max(...lean.map(([a, b]) => Math.hypot(a, b)));
      return {
        base,
        edge,
        radius,
        strength: lift,
        active: slopeActivity(slopeAt(world, x, y).normal, world.area.origin),
        lean,
        rise,
        phase: 2 * Math.PI * hash(x, y, 3),
        reach: span + far + 900,
      };
    },
  );
  return { hour, columns, tops: plan.tops, ...(shift ? { shift } : {}) };
}

// In changing weather the wind swings around its mean every five minutes.
const frequency = (2 * Math.PI) / 300;
export function changingWind(
  wind: Vec,
  { shift }: Pick<ThermalDay, "shift">,
  time: number,
) {
  return shift ? add(wind, shift, Math.sin(time * frequency)) : wind;
}
export const hourAt = (day: ThermalDay, time: number) => day.hour + time / 3600;

function centreAt(column: Column, day: ThermalDay, z: number, time: number) {
  const { base, lean, rise } = column;
  const at = clamp((z - base.z) / level, 0, lean.length - 1);
  const i = Math.min(lean.length - 2, Math.floor(at)),
    f = at - i;
  let x = base.x + lean[i][0] + f * (lean[i + 1][0] - lean[i][0]);
  let y = base.y + lean[i][1] + f * (lean[i + 1][1] - lean[i][1]);
  if (day.shift) {
    // Integrate the changing wind over the rise of this parcel, so that a
    // change at pilot height does not move the whole column at once.
    const age = Math.max(0, z - base.z) / rise;
    const moved =
      (Math.cos((time - age) * frequency) - Math.cos(time * frequency)) /
      frequency;
    x += day.shift.x * moved;
    y += day.shift.y * moved;
  }
  return { x, y };
}

const steadySwing = 0.11;
// Strength in the core at this time, before the profile over height. The
// source breathes slowly, it does not switch off while the sun is on it.
function coreLift(column: Column, day: ThermalDay, time: number) {
  const active = activity(column, hourAt(day, time));
  if (!active) return 0;
  const swing = day.shift ? 0.24 : steadySwing;
  return (
    column.strength *
    active *
    (1 -
      swing +
      swing * Math.sin((2 * Math.PI * time) / 410 + column.phase) +
      0.04 * Math.sin((2 * Math.PI * time) / 97 + 2 * column.phase))
  );
}
// Weak thermals stop below the clouds of the strong ones.
const topOf = (lift: number, top: number) => top - 420 * clamp(1 - lift / 3.5);

// Share of the core lift at a height above the trigger. It builds up above
// the ground and ends below the top.
const profileAt = (height: number, room: number) =>
  (0.35 + 0.65 * smooth(height / 160)) *
  smooth(height / 25) *
  smooth((room - height) / 340);
// The best climb a pilot can find anywhere in a column, 0 without any.
function bestClimb(core: number, base: number, top: number) {
  const room = topOf(core, top) - base;
  const share = Math.max(
    ...[40, 80, 120, 160].map((height) => profileAt(height, room)),
  );
  return Math.max(0, core * share - ownSink);
}

// All columns that can be felt within the range of a point at altitude z.
export function daySections(day: ThermalDay, p: Vec, time: number, range = 0) {
  const sections = [];
  const top = thermalTop(day.tops, hourAt(day, time));
  for (const column of day.columns) {
    const { base, edge, phase } = column;
    const reach = column.reach + range;
    if (Math.abs(p.x - base.x) > reach || Math.abs(p.y - base.y) > reach)
      continue;
    const height = p.z - base.z;
    if (height <= 0) continue;
    const core = coreLift(column, day, time);
    if (core < 0.05) continue;
    const lift = core * profileAt(height, topOf(core, top) - base.z);
    if (lift < 0.02) continue;
    const share = clamp(height / Math.max(400, top - base.z));
    const radius =
      column.radius * (0.8 + 0.2 * smooth(height / 350) + 0.5 * share);
    // Strong thermals have narrow, sharp edges. Weak ones fade in softly.
    const width = Math.max(10, 21 - 1.8 * lift);
    const rim = 34 + width;
    const c = centreAt(column, day, p.z, time);
    // The band of the terrain edge draws together towards the cloud.
    const span = 1 - 0.55 * share;
    const half = span * Math.hypot(...edge[0]),
      other = span * Math.hypot(...edge[edge.length - 1]);
    const bound = Math.max(half, other) + (radius + rim) / 0.76;
    if (Math.hypot(p.x - c.x, p.y - c.y) > bound + range) continue;
    const line: number[] = [];
    for (const [x, y] of edge) line.push(c.x + span * x, c.y + span * y);
    const shape: Shape = {
      line,
      phase: phase + p.z / 620 + time / 700,
      edge: width,
      rim,
      reach: bound,
    };
    sections.push({ x: c.x, y: c.y, radius, lift, shape });
  }
  return sections;
}

type Cut = { x: number; y: number; radius: number; lift: number };
// Distance from the core line as a fraction of the way to the edge. The
// waviness turns the outline into a rounded polygon.
export function depth(cell: Cut, shape: Shape, x: number, y: number) {
  const { line, phase } = shape;
  let near = Infinity;
  if (line.length === 2) near = (x - line[0]) ** 2 + (y - line[1]) ** 2;
  for (let i = 0; i + 3 < line.length; i += 2) {
    const ax = line[i],
      ay = line[i + 1];
    const dx = line[i + 2] - ax,
      dy = line[i + 3] - ay;
    const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1));
    near = Math.min(near, (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2);
  }
  const u = (x - cell.x) / cell.radius,
    w = (y - cell.y) / cell.radius;
  const wave =
    1 +
    0.13 * Math.sin(1.9 * u + phase + 0.8 * Math.sin(w + 2.3 * phase)) +
    0.09 * Math.sin(2.6 * w - 1.3 * u + 1.7 * phase);
  return (Math.sqrt(near) / cell.radius) * wave;
}

export function columnLift(cell: Cut, shape: Shape, x: number, y: number) {
  const r = depth(cell, shape, x, y);
  const inside = (1 - r) * cell.radius;
  if (inside >= 0)
    return cell.lift * smooth(inside / shape.edge) * (1 - 0.26 * r * r);
  const f = -inside / shape.rim;
  return f < 1 ? -0.28 * cell.lift * (4 * f * (1 - f)) ** 2 : 0;
}

// Clouds over the columns with a climb that carries up to them. The sky holds
// a limited number of them, so keep the near and the large ones and let the
// last of them shrink away before another takes its place.
export function dayClouds(
  day: ThermalDay,
  time: number,
  eye: Vec,
  count: number,
) {
  const z = thermalTop(day.tops, hourAt(day, time));
  const clouds = day.columns.map((column) => {
    const { edge } = column;
    const { x, y } = centreAt(column, day, z, time);
    const [ax, ay] = edge[0],
      [bx, by] = edge[edge.length - 1];
    const climb = bestClimb(coreLift(column, day, time), column.base.z, z);
    return {
      x: x + (0.45 * (ax + bx)) / 2,
      y: y + (0.45 * (ay + by)) / 2,
      z,
      activity: clamp((climb - 0.4) / 4.4) ** 0.6,
      band: scale(v(bx - ax, by - ay), 0.225),
      rank: 0,
    };
  });
  for (const cloud of clouds)
    cloud.rank =
      Math.hypot(cloud.x - eye.x, cloud.y - eye.y) / (0.1 + cloud.activity);
  clouds.sort((a, b) => a.rank - b.rank);
  const limit = clouds[count]?.rank ?? Infinity;
  // Drop fading clouds only now, or the limit would jump when one ends.
  return clouds
    .slice(0, count)
    .map(({ rank, activity, ...cloud }) => ({
      ...cloud,
      activity:
        limit < Infinity
          ? activity * clamp((limit - rank) / (0.25 * limit))
          : activity,
    }))
    .filter((cloud) => cloud.activity > 0);
}
export type DayCloud = ReturnType<typeof dayClouds>[number];
