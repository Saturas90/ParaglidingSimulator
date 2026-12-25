import { expect, it } from "vitest";
import { area } from "../tools/areas";
import { sampleAtmosphere } from "../src/sim/air";
import { Attempt, crossCountry, task } from "../src/sim/cross-country";
import { hz } from "../src/sim/input";
import { v, type Vec } from "../src/sim/math";
import { Flight } from "../src/sim/session";

const baldo = await area("monte-baldo");
const route = crossCountry(baldo)!;

it("cycles the three land-based clouds with their updrafts, independently of sampling order", () => {
  const { weather, stations } = route;
  const sources = weather.convection!.sources;
  for (const [i, source] of sources.entries()) {
    const peak = -source.phase;
    const p = { ...stations[i], z: baldo.area.scenarios.flight.altitude };
    const cut = (time: number) =>
      sampleAtmosphere(weather, p, time, baldo).thermal;
    expect(baldo.surface(source.base.x, source.base.y).water).toBe(false);
    const clouds = route.clouds(peak);
    expect(clouds[i].activity).toBe(1);
    expect(clouds.some((c) => c.activity < 0.7)).toBe(true);
    expect(cut(peak)).toBeCloseTo(source.strength);
    const quiet = peak + source.interval / 2;
    expect(route.clouds(quiet)[i].activity).toBe(0);
    expect(cut(quiet)).toBe(0);
    expect(cut(peak + source.interval)).toBeCloseTo(cut(peak));
    expect(route.clouds(peak)).toEqual(clouds);
  }
});

function setup() {
  const flight = new Flight(baldo, "flight", route.weather);
  const attempt = new Attempt(route, flight.current.p);
  function append(at: Vec, z: number, tick = flight.state.tick + hz / 2) {
    flight.state.tick = tick;
    flight.track.push({ tick, position: { ...at, z }, wind: v(), vario: 1 });
  }
  return { attempt, flight, append };
}

it("requires one continuous visit per station in order, even when an update spans many samples", () => {
  const { attempt, flight, append } = setup();
  const [first, second] = route.stations;
  append(second, 1600);
  append(second, 1700);
  append(route.goal, 1800);
  append(first, 1750);
  append(first, 1800);
  append({ ...first, x: first.x + first.radius + 1 }, 1810);
  append(first, 1830);
  append(first, 1820);
  append(first, 1884);
  attempt.update(flight);
  attempt.update(flight);
  expect(attempt.outcome).toBeUndefined();
  expect(attempt.passes).toHaveLength(0);
  expect(attempt.gain).toBe(64);
  append(first, 1885);
  attempt.update(flight);
  expect(attempt.target).toEqual(second);
  expect(attempt.gain).toBe(0);
  append(first, 1910);
  append(second, 1810);
  append(first, 1950);
  attempt.update(flight);
  expect(attempt.passes[0]).toMatchObject({ gain: 90, altitude: 1910 });
});

it.each([
  [1650, 0, "success"],
  [1649.99, 0, "low"],
  [1800, hz / 2, "timeout"],
] as const)(
  "scores the first goal sample at %i m with a %i tick delay",
  (altitude, delay, result) => {
    const { attempt, flight, append } = setup();
    for (const station of route.stations) {
      append(station, 1700);
      append(station, 1700 + task.gain);
    }
    append(route.goal, altitude, task.seconds * hz + delay);
    append(route.goal, 1900);
    attempt.update(flight);
    expect(attempt.outcome).toBe(result);
    expect(attempt.passes).toHaveLength(3);
  },
);

it("stops at the area boundary or first ground contact", () => {
  const { flight, attempt } = setup();
  const outside = new Attempt(route, flight.current.p);
  flight.state.outside = true;
  outside.update(flight);
  expect(outside.outcome).toBe("outside");
  flight.state.outside = false;
  flight.advance(10, 1, () => ({ left: 1, right: 1, weight: 0 }));
  attempt.update(flight);
  expect(attempt.outcome).toBe("contact");
});
