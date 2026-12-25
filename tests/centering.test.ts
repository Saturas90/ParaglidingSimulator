import { expect, it } from "vitest";
import { area } from "../tools/areas";
import { Flight, KeyboardFlight } from "../src/sim/session";
import { areaWeather } from "../src/sim/air";
import { centering, evaluateCentering } from "../src/sim/centering";
import { hz } from "../src/sim/input";

const baldo = await area("monte-baldo");
const attempt = () =>
  new Flight(baldo, "flight", areaWeather(baldo, centering.wind));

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
