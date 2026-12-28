import { expect, it } from "vitest";
import { hz } from "../src/sim/input";
import {
  preset,
  routeVersion,
  type Plan,
  type RouteResult,
} from "../src/sim/route";
import { RouteHistory } from "../src/ui/route-history";
import { area } from "../tools/areas";

const world = await area("monte-baldo");
const scope = ["monte-baldo@2", "model/1", "wing@1", routeVersion];
const plan = (kind: Plan["kind"]): Plan => ({
  ...preset(kind, world.area),
  minutes: 20,
});
const score = { kind: "free", metres: 4000, points: 6 } as const;
const open: RouteResult = {
  plan: plan("open"),
  score,
  outcome: "success",
  reached: 3,
  entry: null,
  elapsed: 320,
};
const triangle: RouteResult = {
  plan: plan("triangle"),
  score: { kind: "fai", metres: 9930, points: 19.86 },
  outcome: "success",
  reached: 4,
  entry: 80.5,
  elapsed: 1200,
};

it("keeps the last 30 plans and results in call order without IndexedDB", async () => {
  const history = new RouteHistory(world, scope);
  const flights = Array.from({ length: 31 }, (_, i) => ({
    ...open,
    elapsed: 300 + i / 2,
  }));
  for (const flight of flights) void history.record(flight);
  const before = history.read();
  const privateFlight = {
    ...structuredClone(triangle),
    track: [{}],
    inputs: [{}],
    id: "local",
  };
  const saved = history.record(privateFlight);
  privateFlight.plan.points[0][0] = 0;
  await saved;
  const snapshot = await before;
  expect(snapshot).toEqual({ recent: flights.slice(1), temporary: true });
  snapshot.recent[2].plan.points.length = 0;
  expect((await history.read()).recent).toEqual([
    ...flights.slice(2),
    triangle,
  ]);
});

it("retains completed attempts at contact, timeout and area boundaries", async () => {
  const history = new RouteHistory(world, scope);
  const flights: RouteResult[] = [
    {
      ...triangle,
      outcome: "contact",
      reached: 0,
      entry: null,
      elapsed: 0,
      score: null,
    },
    {
      ...triangle,
      outcome: "contact",
      reached: 1,
      elapsed: 80.5012,
      score: null,
    },
    { ...triangle, outcome: "timeout", reached: 3 },
    { ...open, outcome: "outside", reached: 2, elapsed: 30401 / hz },
    { ...open, plan: { ...open.plan, points: [[0, 0]] }, reached: 1 },
    { ...open, outcome: "ended", reached: 1, elapsed: 200 + 1 / hz },
    {
      ...open,
      plan: plan("free"),
      outcome: "ended",
      reached: 0,
      elapsed: 900,
    },
    { ...open, plan: { ...open.plan, weather: "calm" }, score: null },
  ];
  for (const flight of flights) await history.record(flight);
  expect((await history.read()).recent).toEqual(flights);
});

it("ignores invalid plans and results inconsistent with the task and clock", async () => {
  const history = new RouteHistory(world, scope);
  const invalid: RouteResult[] = [
    { ...open, plan: { ...open.plan, points: [[999999, 0]] }, reached: 1 },
    { ...open, plan: { ...open.plan, points: [[0, 0.5]] }, reached: 1 },
    { ...open, entry: 0.5 },
    { ...open, reached: 4 },
    { ...open, outcome: "timeout", reached: 1 },
    { ...open, outcome: "outside", reached: 0, elapsed: 0 },
    { ...open, outcome: "contact" },
    { ...open, elapsed: 1200.5 },
    { ...open, elapsed: 1 },
    { ...open, elapsed: 320.25 },
    { ...triangle, reached: 3 },
    { ...triangle, entry: null },
    { ...triangle, entry: 0 },
    { ...triangle, entry: 0.5000000000000001 },
    { ...triangle, entry: 1199 },
    { ...open, plan: { ...open.plan, weather: "calm" } },
    { ...open, score: { ...score, points: 8 } },
    { ...open, score: { ...score, metres: 40000, points: 60 } },
    { ...open, plan: { ...open.plan, hour: 25 } },
    { ...open, plan: plan("free") },
    { ...open, plan: plan("free"), outcome: "ended", reached: 1 },
  ];
  await history.record(open);
  for (const attempt of invalid) await history.record(attempt);
  expect((await history.read()).recent).toEqual([open]);
});
