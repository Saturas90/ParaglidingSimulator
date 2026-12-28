import { expect, it } from "vitest";
import { area } from "../tools/areas";
import { crossCountry, daySky } from "../src/sim/cross-country";
import { sampleAtmosphere } from "../src/sim/air";
import { dayClouds } from "../src/sim/thermal-day";
import {
  legs,
  preset,
  planIssue,
  RouteRun,
  startHours,
  type Plan,
} from "../src/sim/route";
import { Flight, KeyboardFlight } from "../src/sim/session";
import { hz } from "../src/sim/input";
import { v } from "../src/sim/math";
import { xcScore } from "../src/sim/xc-score";

const baldo = await area("monte-baldo");
const calm = (kind: Plan["kind"]): Plan => ({
  ...preset(kind, baldo.area),
  weather: "calm",
  minutes: 20,
});
it.each([
  {
    points: Array.from({ length: 9 }, (_, i): [number, number] => [i * 500, 0]),
  },
  { points: [[123.75, 100] as [number, number]] },
])("rejects open plans that cannot be recorded ($points)", ({ points }) => {
  expect(() => new RouteRun(baldo, { ...calm("open"), points })).toThrow(
    "Invalid route",
  );
});
it.each([
  [
    "needThree",
    [
      [0, 0],
      [400, 400],
    ],
  ],
  [
    "atStart",
    [
      [3440, -425],
      [1000, 0],
      [0, 0],
    ],
  ],
  [
    "bounds",
    [
      [0, 0],
      [1000, 1000],
      [13000, 0],
    ],
  ],
  [
    "thin",
    [
      [0, 0],
      [500, 100],
      [1200, 0],
    ],
  ],
  [
    "overlap",
    [
      [0, 0],
      [300, 0],
      [2000, 1500],
    ],
  ],
] as const)("rejects an invalid triangle (%s)", (issue, points) => {
  expect(
    planIssue(baldo, {
      ...calm("triangle"),
      points: points.map((p) => [...p]),
    }),
  ).toBe(issue);
});

it("closes a triangle by returning to A and excludes the approach from scored distance and time", () => {
  const plan: Plan = {
    ...calm("triangle"),
    points: [
      [2130, -264],
      [1010, -126],
      [1450, -1120],
    ],
  };
  const run = new RouteRun(baldo, plan);
  const flight = new Flight(baldo, "flight");
  const keys = new KeyboardFlight(flight, 0, run.limit);
  expect(legs(baldo, plan)[0]).toBe(0);
  expect(
    legs(baldo, plan)
      .slice(1)
      .every((n) => n > 1000),
  ).toBe(true);
  keys.input(243000, "KeyQ", true);
  keys.input(249350, "KeyQ", false);
  keys.input(350000, "KeyQ", true);
  run.update(flight);
  expect(run.result).toBeUndefined();
  expect(run.target).toEqual(run.targets[0]);
  keys.input(356300, "KeyQ", false);
  keys.advanceTo(465000);
  run.update(flight);
  expect(run.result).toMatchObject({
    outcome: "success",
    entry: run.splits[0],
    elapsed: run.splits[3],
    reached: 4,
  });
  expect(run.result!.elapsed - run.result!.entry!).toBeGreaterThan(300);
});

it.each([0, 0.5])(
  "requires ordered targets and accepts the last on the deadline only (delay %s)",
  (delay) => {
    const run = new RouteRun(baldo, calm("open"));
    const flight = new Flight(baldo, "flight");
    for (const [index, second] of [
      [1, 10],
      [2, 20],
      [0, 30],
      [2, 40],
      [1, 50],
      [2, 1200 + delay],
    ]) {
      flight.state.tick = second * hz;
      flight.track.push({
        tick: flight.state.tick,
        position: run.targets[index],
        wind: v(),
        vario: 0,
      });
    }
    run.update(flight);
    run.update(flight);
    expect(run.result).toMatchObject({
      outcome: delay ? "timeout" : "success",
      elapsed: 1200,
      reached: delay ? 2 : 3,
    });
    expect(run.splits.slice(0, 2)).toEqual([30, 50]);
  },
);

it.each(["contact", "outside"] as const)(
  "only credits a goal preceding %s in the same frame",
  (reason) => {
    const flight = new Flight(baldo, "flight");
    const attempt = new RouteRun(baldo, {
      ...calm("open"),
      points: [[0, 0]],
    });
    const earlier = new RouteRun(baldo, {
      ...calm("open"),
      points: [[500, 0]],
    });
    flight.track.push(
      { tick: 60, position: v(500, 0, 1800), wind: v(), vario: 0 },
      {
        tick: 120,
        position: v(0, 0, 1800),
        wind: v(),
        vario: reason === "contact" ? null : 0,
      },
    );
    flight.state.tick = 120;
    flight.state.outside = reason === "outside";
    if (reason === "contact")
      flight.state.wingHit = {
        tick: 116.5,
        position: v(),
        water: false,
        body: "wing",
        normalSpeed: 1,
        tangentSpeed: 1,
        bank: 0,
        pitch: 0,
      };
    earlier.update(flight);
    attempt.update(flight);
    expect(earlier.result).toMatchObject({ outcome: "success", elapsed: 0.5 });
    expect(attempt.result).toMatchObject({
      outcome: reason,
      reached: 0,
      elapsed: reason === "contact" ? 116.5 / hz : 1,
    });
  },
);

it("swings the wind, carries thermals and clouds with it and repeats without depending on sample order", () => {
  const { weather: fixed } = crossCountry(baldo)!;
  expect(fixed.day).toBeUndefined();
  const sky = daySky(baldo, 15, true);
  const read = (time: number) =>
    sampleAtmosphere(sky, v(3300, -392, 2300), time, baldo);
  const start = read(0);
  expect(read(75).wind.y).not.toBeCloseTo(read(225).wind.y);
  const cloud = (time: number) =>
    dayClouds(sky.day!, time, v(3200, -400, 2000), 1)[0];
  expect(cloud(75).y).not.toBeCloseTo(cloud(225).y);
  expect(read(300).wind.x).toBeCloseTo(start.wind.x);
  expect(read(0)).toEqual(start);
  const again = daySky(baldo, 15, true);
  expect(dayClouds(again.day!, 75, v(3200, -400, 2000), 1)[0]).toEqual(
    cloud(75),
  );
});

function flown(plan: Plan, points: [number, number][]) {
  const flight = new Flight(baldo, "flight");
  const run = new RouteRun(baldo, plan);
  for (const [i, [x, y]] of points.entries()) {
    flight.state.tick = (i + 1) * 60 * hz;
    flight.track.push({
      tick: flight.state.tick,
      position: v(x, y, 2000 + i),
      wind: v(),
      vario: 0,
    });
  }
  return { flight, run };
}

it("scores a free thermal flight that the pilot ends in the air", () => {
  const plan = preset("free", baldo.area);
  expect(planIssue(baldo, plan)).toBeUndefined();
  expect(planIssue(baldo, { ...plan, points: [[0, 0]] })).toBe("invalid");
  const { flight, run } = flown(plan, [
    [3000, 0],
    [3000, -4000],
    [-464, -2000],
    [3000, 0],
  ]);
  run.update(flight);
  expect(run.result).toBeUndefined();
  expect(run.target).toBeUndefined();
  run.end(flight);
  expect(run.result).toMatchObject({
    outcome: "ended",
    elapsed: 240,
    reached: 0,
    entry: null,
    score: { kind: "fai", metres: 12000, points: 24 },
  });
  expect(run.top).toBe(2003);
});

it("offers start times at which the slope below the start works", async () => {
  const fassa = await area("fassatal");
  // The start of Monte Baldo faces west, the one of Col Rodella southeast.
  expect(startHours(fassa)).toEqual([11, 12, 13, 14, 15, 16, 17, 18]);
  expect(startHours(baldo)).toEqual([13, 14, 15, 16, 17, 18]);
  for (const world of [baldo, fassa])
    for (const kind of ["free", "open", "triangle"] as const)
      expect(startHours(world)).toContain(preset(kind, world.area).hour);
});

it("never ends with fewer points than shown in flight", () => {
  const { flight, run } = flown(
    preset("free", baldo.area),
    Array.from({ length: 40 }, (_, i) => [3000 - 90 * i, -1000]),
  );
  run.update(flight);
  const shown = { ...run.score!, points: 100 };
  run.score = shown;
  run.end(flight);
  expect(run.result!.score!.points).toBe(100);
});

it("shows a running score and gives no points without thermals", () => {
  const way = Array.from({ length: 20 }, (_, i): [number, number] => [
    3000 - 100 * i,
    -1000,
  ]);
  const thermal = flown(preset("free", baldo.area), way);
  thermal.run.update(thermal.flight);
  expect(thermal.run.result).toBeUndefined();
  expect(thermal.run.score).toMatchObject({ kind: "free", metres: 1900 });
  const still = flown({ ...calm("free"), minutes: 60 }, way);
  still.run.end(still.flight);
  expect(still.run.result).toMatchObject({ outcome: "ended", score: null });
});

it("offers preset triangles with FAI proportions in both areas", async () => {
  for (const world of [baldo, await area("fassatal")]) {
    const plan = preset("triangle", world.area);
    expect(planIssue(world, plan)).toBeUndefined();
    expect(xcScore([...plan.points, plan.points[0]])!.kind).toBe("fai");
  }
});
