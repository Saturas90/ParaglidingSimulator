import { z } from "zod";
import { contains, type Area, type Terrain, type Point } from "./area";
import { distanceTo, type Checkpoint } from "./cross-country";
import { hz } from "./input";
import { v, type Vec } from "./math";
import type { Flight } from "./session";
import { triggerPlan } from "./thermal-day";
import { xcScore, type XcScore } from "./xc-score";

export const routeVersion = "baldo-route@2";
export const maxPoints = 8;
export const pointLimit = { free: 0, open: maxPoints, triangle: 3 };
// Whole hours that a plan may start at. Outside them no thermals work.
export const hours = Array.from({ length: 9 }, (_, i) => 10 + i);
export const planSchema = z.strictObject({
  // A free flight has no waypoints. Only the flown distance counts.
  kind: z.enum(["free", "open", "triangle"]),
  weather: z.enum(["calm", "thermal", "changing"]),
  // Local clock time at the start.
  hour: z
    .int()
    .min(hours[0])
    .max(hours[hours.length - 1]),
  radius: z.literal([100, 150, 250, 400]),
  minutes: z.literal([10, 20, 30, 60, 120, 240]),
  points: z.array(z.tuple([z.int(), z.int()])).max(maxPoints),
});
export type Plan = z.infer<typeof planSchema>;
export const outcomes = [
  "success",
  "timeout",
  "contact",
  "outside",
  "ended",
] as const;
export type RouteResult = {
  plan: Plan;
  outcome: (typeof outcomes)[number];
  elapsed: number;
  reached: number;
  entry: number | null;
  score: Pick<XcScore, "kind" | "metres" | "points"> | null;
};
// Points are for cross-country flights in thermals only.
export const isScored = (plan: Plan) => plan.weather !== "calm";

export function preset(kind: Plan["kind"], { id, day }: Area): Plan {
  const routes: Record<Plan["kind"], Point[]> =
    id === "fassatal"
      ? {
          free: [],
          // Col Rodella, Belvedere, Ciampac and the meadow at Campitello.
          open: [
            [4000, -210],
            [480, -3980],
            [0, 0],
          ],
          triangle: [
            [500, 1900],
            [4300, -350],
            [480, -3980],
          ],
        }
      : {
          free: [],
          open: [
            [2050, -255],
            [1000, -125],
            [0, 0],
          ],
          // Along the ridge to the south, back north and out to the lake.
          triangle: [
            [2790, -2940],
            [3210, 840],
            [300, -1000],
          ],
        };
  return {
    kind,
    weather: "thermal",
    hour: day?.hour ?? 13,
    radius: 150,
    minutes: kind === "free" ? 240 : 60,
    points: routes[kind],
  };
}

// The first trigger of an area is the one ahead of the start. A flight that
// begins before its slope gets the sun could only glide down.
export function startHours(world: Terrain) {
  const climb = triggerPlan(world);
  return hours.filter((hour) => (climb(hour)[0]?.climb ?? 0) > 0.8);
}

export function routePoints(plan: Plan): Point[] {
  return plan.kind === "triangle" && plan.points.length
    ? [...plan.points, plan.points[0]]
    : plan.points;
}

export function planIssue(world: Terrain, plan: Plan) {
  if (!planSchema.safeParse(plan).success) return "invalid";
  const { kind, points, radius } = plan;
  if (kind === "free") return points.length ? "invalid" : undefined;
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
  // Horizontal positions in flight, for the points.
  readonly line: Point[] = [];
  private rated = 0;
  // Best score so far, at first estimated and exact at the end.
  score?: XcScore;
  top = -Infinity;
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
  get target(): Checkpoint | undefined {
    return this.targets[Math.min(this.splits.length, this.targets.length - 1)];
  }
  get limit() {
    return this.plan.minutes * 60 * hz;
  }
  // End the flight in the air at the pilot's request.
  end(flight: Pick<Flight, "state" | "track">) {
    this.update(flight);
    if (!this.result) this.finish("ended", flight.state.tick);
  }
  private finish(outcome: RouteResult["outcome"], tick: number) {
    if (isScored(this.plan)) {
      // Both searches thin out a long track, so either can find more.
      const final = xcScore(this.line, 360);
      if ((final?.points ?? 0) >= (this.score?.points ?? 0)) this.score = final;
    }
    const { kind, metres, points } = this.score ?? {};
    this.result = {
      plan: this.plan,
      outcome,
      elapsed: tick / hz,
      reached: this.splits.length,
      entry: this.plan.kind === "triangle" ? (this.splits[0] ?? null) : null,
      score: kind && metres && points ? { kind, metres, points } : null,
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
      this.line.push([position.x, position.y]);
      this.top = Math.max(this.top, position.z);
      const { target } = this;
      if (target && distanceTo(position, target) <= this.plan.radius) {
        this.splits.push(tick / hz);
        if (this.splits.length === this.targets.length)
          return this.finish("success", tick);
      }
    }
    if (isScored(this.plan) && this.line.length >= this.rated + 20) {
      this.rated = this.line.length;
      this.score = xcScore(this.line, 90);
    }
    if (contact <= this.limit) this.finish("contact", contact);
    else if (state.outside) this.finish("outside", state.tick);
    else if (state.tick >= this.limit) this.finish("timeout", this.limit);
  }
}
