import { expect, it } from "vitest";
import { area } from "../tools/areas";
import { crossCountry } from "../src/sim/cross-country";
import { sampleAtmosphere } from "../src/sim/air";
import { legs, preset, planIssue, RouteRun } from "../src/sim/route";
import { Flight, KeyboardFlight } from "../src/sim/session";
import { hz } from "../src/sim/input";
import { v } from "../src/sim/math";

const baldo = await area("monte-baldo");
it.each([
  {
    points: Array.from({ length: 9 }, (_, i): [number, number] => [i * 500, 0]),
  },
  { points: [[123.75, 100] as [number, number]] },
])("rejects open plans that cannot be recorded ($points)", ({ points }) => {
  expect(() => new RouteRun(baldo, { ...preset("open"), points })).toThrow(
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
      ...preset("triangle"),
      points: points.map((p) => [...p]),
    }),
  ).toBe(issue);
});

it("closes a triangle by returning to A and excludes the approach from scored distance and time", () => {
  const plan = preset("triangle");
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
    const run = new RouteRun(baldo, preset("open"));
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
      ...preset("open"),
      points: [[0, 0]],
    });
    const earlier = new RouteRun(baldo, {
      ...preset("open"),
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

it("varies the wind, carries the plumes and repeats after a restart without depending on sample order", () => {
  const c = crossCountry(baldo, true)!;
  const read = (time: number) =>
    sampleAtmosphere(c.weather, v(1800, -200, 1800), time, baldo);
  const start = read(0);
  expect(read(75).wind.y).not.toBeCloseTo(read(225).wind.y);
  expect(c.clouds(75)[0].y).not.toBeCloseTo(c.clouds(225)[0].y);
  expect(read(300).wind.x).toBeCloseTo(start.wind.x);
  expect(read(0)).toEqual(start);
  expect(crossCountry(baldo, true)!.clouds(75)).toEqual(c.clouds(75));
});
