import { expect, it } from "vitest";
import { Vector3 } from "three";
import { area } from "../tools/areas";
import { Flight } from "../src/sim/session";
import { neutral } from "../src/sim/input";
import { pilotMotion } from "../src/view/pilot-motion";
import { eyes, harness, straight } from "../src/view/pose";
import { pilotStance } from "../src/view/stance";

const hill = await area("monte-baldo");

it("leaves the slope on foot and settles into the harness as clearance grows", () => {
  const flight = new Flight(hill, "launch");
  const run = (tick: number) => ({
    ...neutral(),
    risers: Number(tick < 480),
    run: Number(tick >= 480),
  });
  flight.advance(4.5, 1, run);
  const launch = flight.current;
  expect(launch.launch).toBeTruthy();
  const stride = pilotStance(launch);
  expect(stride.lean).toBeGreaterThan(0.1);
  expect(Math.abs(stride.left.z - stride.right.z)).toBeGreaterThan(0.1);
  flight.advance(0.7, 1, run);
  expect(flight.current.airborne).toBe(true);
  expect(pilotStance(flight.current).upright).toBe(1);
  flight.advance(2, 1, neutral);
  expect(pilotStance(flight.current).upright).toBe(0);
});

it("keeps the eye and legs steady on a low, abruptly braked launch", () => {
  const flight = new Flight(hill, "launch");
  const brake = (tick: number) => ({
    ...neutral(),
    risers: Number(tick < 480),
    run: Number(tick >= 480),
    left: tick >= 605 ? 0.5 : 0,
    right: Number(tick >= 605),
  });
  flight.advance(6, 1, brake);
  let previous = eyes(flight.current, straight()).p.z;
  for (let i = 0; i < 80; i++) {
    flight.advance(1 / 120, 1, brake);
    const eye = eyes(flight.current, straight()).p.z;
    expect(Math.abs(eye - previous)).toBeLessThan(0.06);
    previous = eye;
  }
  expect(pilotStance(flight.current).upright).toBe(1);
});

it("stands clear of the seat before contact, absorbs landing and comes to rest", () => {
  const flight = new Flight(hill, "approach");
  const pose = pilotMotion();
  flight.advance(22, 1, neutral);
  const approach = flight.current;
  expect(approach.airborne).toBe(true);
  expect(approach.height).toBeGreaterThan(2);
  const ready = pose(approach);
  const eyeHeight = eyes(approach, straight()).p.z - approach.p.z;
  expect(eyeHeight).toBeCloseTo(1.3 + ready.rise);
  expect(new Vector3(0, 1, 0).applyQuaternion(harness(approach)).y).toBeCloseTo(
    1,
  );
  for (const { hip, ankle } of [ready.left, ready.right]) {
    expect(hip.y + ready.rise).toBeGreaterThan(1.19);
    expect(hip.y - ankle.y).toBeGreaterThan(1.05);
    expect(Math.abs(hip.z - ankle.z)).toBeLessThan(0.1);
  }
  flight.advance(2.22, 1, neutral);
  const impact = pilotStance(flight.current);
  expect(flight.current.travel.contact?.water).toBe(false);
  expect(impact.rise).toBeLessThan(ready.rise - 0.09);
  expect(impact.lean).toBeGreaterThan(0);
  flight.advance(1, 1, neutral);
  const stopped = pilotStance(flight.current);
  expect(stopped.rise).toBeCloseTo(ready.rise);
  expect(stopped.lean).toBe(0);
  expect(stopped.left.z).toBeCloseTo(stopped.right.z);
});
