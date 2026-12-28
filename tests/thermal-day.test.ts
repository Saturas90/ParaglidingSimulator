import { expect, it } from "vitest";
import { area } from "../tools/areas";
import { areaWeather, calm, sampleAtmosphere } from "../src/sim/air";
import { daySky } from "../src/sim/cross-country";
import { hz, neutral } from "../src/sim/input";
import { add, dot, forward, rad, sub, v } from "../src/sim/math";
import { Flight, snapshot } from "../src/sim/session";
import {
  columnLift,
  dayClouds,
  daySections,
  depth,
  slopeActivity,
  thermalTop,
  triggerPlan,
  type ThermalDay,
} from "../src/sim/thermal-day";
import type { Wing } from "../src/sim/canopy";

const fassa = await area("fassatal"),
  baldo = await area("monte-baldo"),
  plain = await area("test");

it("warms east slopes first, then south and west slopes until the evening", () => {
  const best = (heading: number) => {
    const n = add(v(0, 0, 0.8), forward(heading * rad), 0.6);
    const active = slopeActivity(n, fassa.area.origin);
    expect(active[0]).toBe(0);
    expect(active.at(-1)).toBe(0);
    expect(Math.max(...active)).toBeGreaterThan(0.95);
    // Middle of the hours with more than half the strength.
    const hours = active.flatMap((a, i) => (a > 0.5 ? 8 + i / 2 : []));
    expect(hours.length).toBeGreaterThanOrEqual(8);
    return hours.reduce((a, b) => a + b) / hours.length;
  };
  expect(best(90)).toBeLessThan(best(180) - 1);
  expect(best(180)).toBeLessThan(best(270) - 1);
});

it("switches the known sites of both areas on and off with the sun", () => {
  for (const [world, east, west] of [
    [fassa, "Rosengarten Ost", "Rosengarten West"],
    [baldo, "Tratto Spino Ost", "Tratto Spino West"],
  ] as const) {
    const plan = triggerPlan(world);
    const { triggers } = world.area.day!;
    const climb = (name: string, hour: number) =>
      plan(hour)[triggers.findIndex((t) => t.name === name)].climb;
    expect(climb(east, 10.5)).toBeGreaterThan(climb(west, 10.5) + 1);
    expect(climb(west, 17.5)).toBeGreaterThan(climb(east, 17.5) + 1);
    // Weak thermals of about 1 m/s up to strong ones.
    const noon = triggers.map((t) => t.strength);
    expect(Math.min(...noon)).toBeLessThan(1.3);
    expect(Math.max(...noon)).toBeGreaterThan(5);
    expect(Math.max(...noon)).toBeLessThanOrEqual(6);
  }
});

it("marks only triggers and clouds with a climb that a pilot can find", () => {
  for (const world of [fassa, baldo]) {
    const plan = triggerPlan(world);
    for (const hour of [10, 11, 13, 18]) {
      const day = daySky(world, hour).day!;
      const marked = plan(hour);
      const clouds = dayClouds(day, 0, v(), Infinity);
      let working = 0;
      for (const [i, column] of day.columns.entries()) {
        // Strongest climb over the height at the start of the flight.
        let climb = 0;
        for (let z = column.base.z + 20; z < 3900; z += 40) {
          const [x, y] =
            column.lean[
              Math.min(
                column.lean.length - 1,
                Math.round((z - column.base.z) / 200),
              )
            ];
          const p = v(column.base.x + x, column.base.y + y, z);
          const [cut] = daySections({ ...day, columns: [column] }, p, 0);
          climb = Math.max(climb, (cut?.lift ?? 0) - 1.1);
        }
        if (climb > 0.5) working++;
        // The planner names the mean of a slowly breathing thermal.
        expect(Math.abs(marked[i].climb - climb)).toBeLessThan(1.2);
        if (marked[i].climb >= 0.4) expect(climb).toBeGreaterThan(0.1);
      }
      expect(clouds.length).toBeGreaterThan(0.8 * working);
      expect(clouds.length).toBeLessThan(1.2 * working + 2);
      for (const { x, y, z } of clouds)
        expect(z).toBeGreaterThan(world.surface(x, y).height);
    }
  }
});

it("lets clouds grow and shrink without jumps", () => {
  for (const world of [fassa, baldo]) {
    const { day } = daySky(world, 10);
    const eye = v(...world.area.scenarios.flight.at, 2500);
    const look = (time: number) => dayClouds(day!, time, eye, 18);
    // Clouds drift by less than 40 m in a second and are further apart.
    const step = (from: typeof clouds, to: typeof clouds) =>
      Math.max(
        0,
        ...from.map((a) => {
          const same = to.find((b) => Math.hypot(a.x - b.x, a.y - b.y) < 40);
          return Math.abs(a.activity - (same?.activity ?? 0));
        }),
      );
    let clouds = look(0);
    for (let time = 0; time < 9 * 3600; time += 60) {
      clouds = look(time);
      const next = look(time + 1);
      expect(step(clouds, next)).toBeLessThan(0.1);
      expect(step(next, clouds)).toBeLessThan(0.1);
    }
  }
});

it("copes with a trigger above the top of the thermals", () => {
  const low: ThermalDay = {
    ...daySky(baldo, 15).day!,
    tops: [[8, 1500]],
  };
  expect(
    dayClouds(low, 0, v(3200, -400, 1700), 150).every((c) => c.z === 1500),
  ).toBe(true);
  const { day } = baldo.area;
  baldo.area.day = { ...day!, tops: [[8, 1500]] };
  try {
    const sky = daySky(baldo, 15);
    expect(dayClouds(sky.day!, 0, v(), 150).length).toBeGreaterThan(0);
    expect(triggerPlan(baldo)(15)[0].climb).toBe(0);
  } finally {
    baldo.area.day = day;
  }
});

it("keeps the thermal at Col Rodella standing for hours to well above 3000 m", () => {
  const { day, seed, wind } = daySky(fassa, 11);
  const p = v(400, 2110, 3000);
  const lift = (hour: number) =>
    sampleAtmosphere({ seed, wind, day }, p, (hour - 11) * 3600, fassa).thermal;
  for (let hour = 12; hour < 17; hour += 0.1)
    expect(lift(hour)).toBeGreaterThan(2);
  expect(lift(20.9)).toBe(0);
  expect(thermalTop(day!.tops, 13)).toBeGreaterThan(3300);
});

it("forms rounded polygons and bands along the terrain edge", () => {
  const { day } = daySky(fassa, 14);
  const cells = daySections(day!, v(0, 0, 2900), 0, 9000);
  expect(cells.length).toBeGreaterThan(20);
  const ratios = cells.map((cell) => {
    const { line, reach } = cell.shape!;
    // Extent of the outline seen from the middle of its core line.
    const middle = 2 * Math.floor(line.length / 4);
    const width = Array.from({ length: 36 }, (_, i) => {
      const side = forward(i * 10 * rad);
      let r = reach;
      while (
        r > 0 &&
        depth(
          cell,
          cell.shape!,
          line[middle] + r * side.x,
          line[middle + 1] + r * side.y,
        ) > 1
      )
        r -= 2;
      return r;
    });
    return Math.max(...width) / Math.min(...width);
  });
  // None is a perfect circle, and many are clearly longer than wide.
  expect(Math.min(...ratios)).toBeGreaterThan(1.08);
  expect(ratios.filter((r) => r > 1.7).length).toBeGreaterThan(5);
});

it("bounds strong thermals sharply and lets weak ones fade in", () => {
  const { day } = daySky(fassa, 14);
  const cells = daySections(day!, v(0, 0, 2900), 0, 9000);
  const steepest = (index: number) => {
    const cell = cells[index];
    let most = 0,
      last = 0;
    for (let x = -600; x < 600; x += 2) {
      const lift = columnLift(cell, cell.shape!, cell.x + x, cell.y);
      most = Math.max(most, Math.abs(lift - last) / 2);
      last = lift;
    }
    return most / cell.lift;
  };
  const order = cells.map((c, i) => [c.lift, i]).sort((a, b) => a[0] - b[0]);
  expect(steepest(order.at(-1)![1])).toBeGreaterThan(
    1.4 * steepest(order[0][1]),
  );
});

it("marks thermals with clouds at their top and keeps the near and large ones", () => {
  const sky = daySky(fassa, 14);
  const eye = v(400, 2100, 2800);
  const clouds = dayClouds(sky.day!, 0, eye, 18);
  expect(clouds.length).toBeGreaterThan(14);
  for (const cloud of clouds) {
    expect(cloud.z).toBe(thermalTop(sky.day!.tops, 14));
    expect(cloud.activity).toBeGreaterThanOrEqual(0);
    expect(cloud.activity).toBeLessThanOrEqual(1);
    const below = v(cloud.x, cloud.y, cloud.z - 400);
    expect(sampleAtmosphere(sky, below, 0, fassa).thermal).toBeGreaterThan(0.5);
  }
  expect(
    Math.min(...clouds.map((c) => Math.hypot(c.x - eye.x, c.y - eye.y))),
  ).toBeLessThan(400);
  expect(dayClouds(daySky(fassa, 9).day!, 12 * 3600, eye, 18)).toEqual([]);
});

// Hold weight shift and inside brake once the first lift is there, then
// move the circle towards the better half of each turn.
function climb(flight: Flight, target: number, seconds: number) {
  const end = flight.state.tick + seconds * hz;
  const track: { x: number; y: number; w: number }[] = [];
  let centre = { x: 0, y: 0 };
  while (flight.state.tick < end && flight.current.p.z < target) {
    const { p, vario } = flight.current,
      s = flight.state;
    if (s.pilotHit) break;
    track.push({ x: p.x, y: p.y, w: Math.max(0, vario + 1.3) ** 2 });
    if (track.length > 104) track.shift();
    if (track.length === 1)
      centre = { ...add(p, forward(s.heading + 0.5), 40) };
    const sum = track.reduce((a, q) => a + q.w, 0);
    if (track.length > 24 && sum) {
      const x = track.reduce((a, q) => a + q.x * q.w, 0) / sum,
        y = track.reduce((a, q) => a + q.y * q.w, 0) / sum;
      centre.x += (x - centre.x) * 0.06;
      centre.y += (y - centre.y) * 0.06;
    }
    const east = p.x - centre.x,
      north = p.y - centre.y;
    const drift = (Math.hypot(east, north) - 48) / 45;
    const course =
      Math.atan2(east, north) +
      Math.PI / 2 +
      Math.max(-0.9, Math.min(1.2, drift));
    const error = Math.atan2(
      Math.sin(course - s.heading),
      Math.cos(course - s.heading),
    );
    const bank = Math.max(-0.55, Math.min(0.55, 0.17 + 0.8 * error));
    const u = Math.max(
      -1,
      Math.min(1, 1.95 * bank - 0.8 * s.roll - 0.24 * s.rollRate),
    );
    flight.advance(1 / 4, 1, () => ({
      left: Math.max(0, -0.55 * u),
      right: Math.max(0, 0.55 * u),
      weight: u,
    }));
  }
  return flight.current;
}

it("climbs above 3000 m from the Col Rodella start with the class A wing", () => {
  const flight = new Flight(fassa, "flight", daySky(fassa, 13), undefined, "A");
  const start = flight.current.p.z;
  expect(start).toBeLessThan(2400);
  flight.advance(24, 1, neutral);
  expect(flight.current.vario).toBeGreaterThan(1);
  const top = climb(flight, 3150, 720);
  expect(top.airborne).toBe(true);
  expect(top.p.z).toBeGreaterThan(3150);
});

it("replays a flight through the day and refuses the earlier model", () => {
  const weather = areaWeather(baldo, {
    speed: 1,
    from: 20,
    gust: 1,
    thermals: 6,
    valley: 2,
    hour: 15,
    shift: v(0, 1),
  });
  const flight = new Flight(baldo, "flight", weather);
  flight.advance(20, 1, neutral);
  const saved = snapshot(flight.state);
  const controls = { left: 0, right: 0.3, weight: 0.6 };
  flight.advance(15, 1, () => controls);
  const replay = new Flight(baldo, "flight", undefined, saved);
  for (let i = 0; i < 90; i++) {
    void replay.current.cells;
    replay.advance(1 / 24, 4, () => controls);
  }
  expect(replay.state).toEqual(flight.state);
});

// One round column across the flight path in otherwise still air.
function crossing(strength: number, wing: Wing, offset = 0) {
  const { at, altitude, heading } = plain.area.scenarios.flight;
  const start = v(...at, altitude),
    ahead = forward(heading * rad),
    side = forward(heading * rad + Math.PI / 2);
  const base = add(add(start, ahead, 300), side, offset);
  base.z -= 700;
  const day: ThermalDay = {
    hour: 13,
    tops: [[8, altitude + 1500]],
    columns: [
      {
        base,
        edge: [[0, 0]],
        radius: 100,
        strength,
        active: Array(27).fill(1),
        lean: [
          [0, 0],
          [0, 0],
        ],
        rise: 4,
        phase: 0,
        reach: 1500,
      },
    ],
  };
  const flight = new Flight(
    plain,
    "flight",
    { ...calm(), day },
    undefined,
    wing,
  );
  let back = 0,
    surge = 0,
    lean = 0;
  for (let i = 0; i < 60 * 24; i++) {
    flight.advance(1 / 24, 1, neutral);
    const { wing: canopy, pilot, heading: now } = flight.state;
    const line = sub(canopy.p, pilot.p);
    const pitch = Math.atan2(dot(line, forward(now)), line.z) / rad;
    back = Math.min(back, pitch);
    surge = Math.max(surge, pitch);
    const roll =
      Math.atan2(dot(line, forward(now + Math.PI / 2)), line.z) / rad;
    if (Math.abs(roll) > Math.abs(lean)) lean = roll;
  }
  const turn = flight.state.heading - heading * rad;
  return { back, surge, lean, turn, fill: flight.state.inflation };
}

it("only nods in a weak thermal but swings back and surges ahead in a strong one", () => {
  const weak = crossing(2.1, "B"),
    strong = crossing(7.1, "B");
  expect(weak.back).toBeLessThan(-1);
  expect(weak.back).toBeGreaterThan(-5);
  expect(weak.surge).toBeGreaterThan(1);
  expect(weak.surge).toBeLessThan(6);
  expect(strong.back).toBeLessThan(-8);
  expect(strong.surge).toBeGreaterThan(18);
  expect(strong.surge).toBeLessThan(35);
  expect(strong.fill).toEqual({ left: 1, right: 1 });
  const calmest = crossing(7.1, "A"),
    liveliest = crossing(7.1, "D");
  expect(calmest.surge).toBeLessThan(strong.surge - 3);
  expect(liveliest.surge).toBeGreaterThan(strong.surge + 3);
});

it("rolls and turns when only one half of the wing meets the thermal", () => {
  const right = crossing(5, "B", 70),
    left = crossing(5, "B", -70),
    weak = crossing(2.1, "B", 70);
  // Lift on the right leans and turns the wing to the left.
  expect(right.lean).toBeLessThan(-10);
  expect(right.turn).toBeLessThan(-0.3);
  expect(left.lean).toBeGreaterThan(10);
  expect(left.turn).toBeGreaterThan(0.3);
  expect(Math.abs(weak.lean)).toBeLessThan(Math.abs(right.lean) / 2);
});
