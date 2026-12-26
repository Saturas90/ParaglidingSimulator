import { z } from "zod";
import { contains, type Terrain, type Point } from "./area";
import { distanceTo, type Checkpoint } from "./cross-country";
import { hz } from "./input";
import { v, type Vec } from "./math";
import type { Flight } from "./session";

export const routeVersion = "baldo-route@1";
export const maxPoints = 8;
export const planSchema = z.strictObject({
  kind: z.enum(["open", "triangle"]),
  weather: z.enum(["calm", "thermal", "changing"]),
  radius: z.literal([100, 150, 250]),
  minutes: z.literal([10, 20, 30]),
  points: z.array(z.tuple([z.int(), z.int()])).max(maxPoints),
});
export type Plan = z.infer<typeof planSchema>;
export const outcomes = ["success", "timeout", "contact", "outside"] as const;
export type RouteResult = {
  plan: Plan;
  outcome: (typeof outcomes)[number];
  elapsed: number;
  reached: number;
  entry: number | null;
};

export function preset(kind: Plan["kind"], area = "monte-baldo"): Plan {
  const fassa = area === "fassatal";
  return {
    kind,
    weather: fassa ? "thermal" : "calm",
    radius: 150,
    minutes: 20,
    points: fassa
      ? kind === "open"
        ? [
            [730, 1500],
            [1530, 480],
            [0, 0],
          ]
        : [
            [730, 1500],
            [1780, 510],
            [-280, 220],
          ]
      : kind === "open"
        ? [
            [2050, -255],
            [1000, -125],
            [0, 0],
          ]
        : [
            [2130, -264],
            [1010, -126],
            [1450, -1120],
          ],
  };
}

export function routePoints(plan: Plan): Point[] {
  return plan.kind === "triangle" && plan.points.length
    ? [...plan.points, plan.points[0]]
    : plan.points;
}

export function planIssue(world: Terrain, plan: Plan) {
  if (!planSchema.safeParse(plan).success) return "invalid";
  const { kind, points, radius } = plan;
  if (kind === "triangle" && points.length !== 3) return "needThree";
  if (!points.length) return "needGoal";
  const grid = world.grids.at(-1)!;
  const start = v(...world.area.scenarios.flight.at);
  const list = points.map(([x, y]) => v(x, y));
  if (list.some((p) => !contains(grid, p.x, p.y))) return "bounds";
  if (distanceTo(start, list[0]) <= radius) return "atStart";
  if (
    list.some((p, i) =>
      list.slice(0, i).some((other) => distanceTo(p, other) <= radius * 2),
    )
  )
    return "overlap";
  if (kind === "triangle") {
    const [a, b, c] = list;
    const twiceArea = Math.abs(
      (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x),
    );
    if (
      twiceArea <=
      radius * Math.max(distanceTo(a, b), distanceTo(b, c), distanceTo(c, a))
    )
      return "thin";
  }
}

// Nominal centre-to-centre distances. A triangle starts at the first
// crossing of A. Its approach is flown against the clock but not scored.
export function legs(world: Terrain, plan: Plan) {
  let prev = v(...world.area.scenarios.flight.at);
  return routePoints(plan).map((p, i) => {
    const next = v(...p);
    const length =
      i === 0 && plan.kind === "triangle" ? 0 : distanceTo(prev, next);
    prev = next;
    return length;
  });
}

export function waypoint(plan: Plan, i: number) {
  if (plan.kind === "triangle") return ["A", "B", "C", "A"][i];
  return String(i + 1);
}

// The task observes the simulation's 2 Hz positions. Processing every new
// sample in order also handles time compression and input between frames.
export class RouteRun {
  readonly targets: Checkpoint[];
  readonly splits: number[] = [];
  readonly plan: Plan;
  private next = 0;
  result?: RouteResult;
  last: Readonly<Vec>;
  constructor(world: Terrain, plan: Plan) {
    if (planIssue(world, plan)) throw Error("Invalid route");
    this.plan = structuredClone(plan);
    this.targets = routePoints(this.plan).map(([x, y]) => ({
      x,
      y,
      z: world.surface(x, y).height,
      radius: plan.radius,
    }));
    const start = world.area.scenarios.flight;
    this.last = v(...start.at, start.altitude);
  }
  get target() {
    return this.targets[Math.min(this.splits.length, this.targets.length - 1)];
  }
  get limit() {
    return this.plan.minutes * 60 * hz;
  }
  private finish(outcome: RouteResult["outcome"], tick: number) {
    this.result = {
      plan: this.plan,
      outcome,
      elapsed: tick / hz,
      reached: this.splits.length,
      entry: this.plan.kind === "triangle" ? (this.splits[0] ?? null) : null,
    };
  }
  update({ state, track }: Pick<Flight, "state" | "track">) {
    if (this.result) return;
    const contact = Math.min(
      state.wingHit?.tick ?? Infinity,
      state.pilotHit?.tick ?? Infinity,
    );
    for (; this.next < track.length; this.next++) {
      const { tick, position, vario } = track[this.next];
      if (tick > this.limit) break;
      if (vario === null)
        return this.finish("contact", Math.min(contact, tick));
      if (state.outside && tick === state.tick)
        return this.finish("outside", tick);
      this.last = position;
      if (distanceTo(position, this.target) <= this.plan.radius) {
        this.splits.push(tick / hz);
        if (this.splits.length === this.targets.length)
          return this.finish("success", tick);
      }
    }
    if (contact <= this.limit) this.finish("contact", contact);
    else if (state.outside) this.finish("outside", state.tick);
    else if (state.tick >= this.limit) this.finish("timeout", this.limit);
  }
}
