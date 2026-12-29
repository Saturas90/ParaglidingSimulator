import { z } from "zod";
import type { Terrain } from "../sim/area";
import { hz } from "../sim/input";
import {
  maxPoints,
  outcomes,
  planIssue,
  planSchema,
  routePoints,
  isScored,
  type RouteResult,
} from "../sim/route";
import { xcKinds, xcPoints } from "../sim/xc-score";
import { LocalStore } from "./local-store";

const limit = 30;
const result = z.strictObject({
  plan: planSchema,
  outcome: z.enum(outcomes),
  elapsed: z.number().nonnegative(),
  reached: z.int().nonnegative(),
  entry: z
    .number()
    .min(0.5)
    .refine((t) => Number.isInteger(t * 2))
    .nullable(),
  score: z
    .strictObject({
      kind: z.enum(xcKinds),
      metres: z.int().positive(),
      points: z.number().positive(),
    })
    .refine(({ kind, metres, points }) => points === xcPoints(kind, metres))
    .nullable(),
});
const incoming = result.strip();
const history = z.array(result);

// IndexedDB can also hold sparse arrays and arrays with extra properties.
// Bound their size before parsing and don't silently discard unknown fields.
function plainList(value: unknown, max: number) {
  if (
    !Array.isArray(value) ||
    value.length > max ||
    Object.keys(value).length !== value.length
  )
    throw Error("Invalid route history");
  return value;
}

function stored(value: unknown) {
  const rows = plainList(value, limit);
  for (const row of rows)
    for (const point of plainList(row?.plan?.points, maxPoints))
      plainList(point, 2);
  return history.parse(rows);
}

function valid(world: Terrain, attempt: RouteResult) {
  const { plan, outcome, reached, entry, elapsed, score } = attempt;
  if (planIssue(world, plan)) return false;
  // No wing covers more than 40 m of ground in a second.
  if (score && (!isScored(plan) || score.metres > 40 * elapsed)) return false;
  const total = routePoints(plan).length;
  if (plan.kind === "free" ? reached > 0 : reached > total) return false;
  if ((outcome === "success") !== (total > 0 && reached === total))
    return false;
  if ((entry !== null) !== (plan.kind === "triangle" && reached > 0))
    return false;
  // Each target requires a distinct sample. Contact can occur between ticks.
  const earliest = entry === null ? reached / 2 : entry + (reached - 1) / 2;
  const end = plan.minutes * 60;
  if (elapsed < earliest || elapsed > end) return false;
  switch (outcome) {
    case "success":
      return Number.isInteger(elapsed * 2);
    case "timeout":
      return elapsed === end;
    case "outside":
    case "ended":
      return elapsed > earliest && Math.round(elapsed * hz) / hz === elapsed;
    case "contact":
      return true;
  }
}

function append(recent: RouteResult[], attempt: RouteResult) {
  recent.push(attempt);
  if (recent.length > limit) recent.shift();
}

export class RouteHistory {
  private readonly log: LocalStore<RouteResult[], RouteResult>;

  constructor(
    private readonly world: Terrain,
    scope: readonly string[],
  ) {
    this.log = new LocalStore(
      {
        database: "paragliding-simulator:routes",
        store: "attempts",
        empty: () => [],
        parse(value) {
          const recent = stored(value);
          if (recent.some((r) => !valid(world, r)))
            throw Error("Invalid route history");
          return recent;
        },
        add: append,
      },
      [...scope],
    );
  }

  /** Resolves after the first attempt to store the flight. */
  async record(attempt: RouteResult) {
    const parsed = incoming.safeParse(attempt);
    if (parsed.success && valid(this.world, parsed.data))
      await this.log.record(parsed.data);
  }

  async read() {
    const { data, temporary } = await this.log.read();
    return { recent: data, temporary };
  }

  flush() {
    return this.log.flush();
  }
}
