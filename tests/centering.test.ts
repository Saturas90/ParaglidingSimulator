import { expect, it } from "vitest";
import { area } from "../tools/areas";
import { Flight, KeyboardFlight } from "../src/sim/session";
import { bubbleWeather } from "../src/sim/air";
import {
  centering,
  evaluateCentering,
  trainerWeather,
} from "../src/sim/centering";
import { thermalSections } from "../src/sim/thermals";
import { hz } from "../src/sim/input";

const baldo = await area("monte-baldo");
const attempt = () =>
  new Flight(baldo, "flight", bubbleWeather(baldo, centering.wind));

it("preserves the original standard exercise and varies width, pulse and drift across levels", () => {
  const standard = trainerWeather(baldo, "standard");
  expect(standard).toEqual(bubbleWeather(baldo, centering.wind));
  // Follow the centre of one released bubble through half a pulse cycle.
  // At this altitude range, neither the ground nor the upper fade masks it.
  function cut(weather: typeof standard, age: number) {
    const convection = weather.convection!;
    const first = convection.sources[0];
    const height = first.base.z + age * (1.5 + 0.3 * first.strength);
    return thermalSections(
      convection,
      undefined,
      weather.seed,
      height,
      age - first.phase,
    )[0];
  }
  const easy = trainerWeather(baldo, "easy");
  const expert = trainerWeather(baldo, "expert");
  const peak = cut(expert, 56.25),
    weak = cut(expert, 68.75);
  expect(peak.lift).toBeCloseTo(5.2);
  expect(weak.lift).toBeCloseTo(2.8);
  expect(weak.radius).toBeLessThan(peak.radius);
  const original = cut(standard, 56.25);
  expect(peak.radius).toBeLessThan(original.radius);
  expect(cut(easy, 56.25).radius).toBeGreaterThan(original.radius);
  expect(Math.hypot(weak.x - peak.x, weak.y - peak.y)).toBeCloseTo(3.2 * 12.5);
  expect(cut(trainerWeather(baldo, "expert"), 56.25)).toEqual(peak);
});

it("scores the same 90 s when a late input crosses the deadline after pause and acceleration", () => {
  function fly(fast: boolean) {
    const flight = attempt(),
      keys = new KeyboardFlight(flight, 0, centering.seconds * hz);
    if (fast) {
      // Pause with neutral inputs. Resuming clears held controls.
      keys.pause(10001.2);
      keys.resume(30001.2);
      keys.input(41000, "KeyE", true);
      keys.input(50001.2, "KeyT", true);
      keys.input(66000, "KeyE", false);
    } else {
      keys.input(21000, "KeyE", true);
      keys.advanceTo(90000);
    }
    expect(flight.state.tick).toBe(90 * hz);
    return evaluateCentering(flight);
  }
  const score = fly(false)!;
  expect(fly(true)).toEqual(score);
  expect(score.gain).toBeGreaterThan(60);
  expect(score.mean).toBeCloseTo(score.gain / 90);
  expect(score.heights[0]).toBe(0);
  expect(score.heights.at(-1)).toBeCloseTo(score.gain);
  expect(score.core).toBeGreaterThan(40);
  expect(score.core).toBeLessThan(score.climbing);
});

it("uses the best rolling 20 seconds even across fixed window boundaries and counts only positive samples", () => {
  const flight = attempt();
  const start = flight.current.p;
  let z = start.z;
  for (let i = 1; i <= 180; i++) {
    const vario = i > 30 && i <= 70 ? 2 : i <= 30 ? 0 : -1;
    z += vario / 2;
    flight.track.push({
      tick: (i * hz) / 2,
      position: { ...start, z },
      vario,
      wind: { x: 0, y: 0 },
    });
  }
  expect(evaluateCentering(flight)).toMatchObject({
    gain: -15,
    best: 2,
    climbing: 20,
    core: 0,
  });
  flight.track[40].vario = null;
  expect(evaluateCentering(flight)).toBeUndefined();
});

it("excludes unfinished flights and ground contact from the comparison", () => {
  const flight = attempt(),
    keys = new KeyboardFlight(flight, 0);
  keys.advanceTo(10000);
  expect(evaluateCentering(flight)).toBeUndefined();
  keys.input(10000, "Space", true);
  keys.advanceTo(90000);
  expect(flight.state.pilotHit).not.toBeNull();
  expect(evaluateCentering(flight)).toBeUndefined();
});
