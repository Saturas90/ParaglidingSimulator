import { expect, it } from "vitest";
import { area } from "../tools/areas";
import { calm } from "../src/sim/air";
import { deform, foil, profile } from "../src/sim/canopy";
import { initial, step, type State } from "../src/sim/flight";
import { hz, Keys } from "../src/sim/input";
import { dot, forward, rad, sub, v } from "../src/sim/math";
import { frame, restore } from "../src/sim/session";

const world = await area("test");
type Turn = "spiral" | "sat" | "spin" | "symmetric";

// Use the very same final keys for the spiral and SAT. Only the time of
// the weight shift differs. A steady wind must not move the rotation axis
// relative to the air, even when it reverses the ground track.
function enter(turn: Turn, side: number) {
  const wind = side > 0 ? v() : v(8, -4, 0);
  const s = initial(world, "flight", { ...calm(), wind });
  s.pilot.p.z += 500;
  s.wing.p.z += 500;
  const keys = new Keys();
  const preBrake = turn === "spin" || turn === "symmetric";
  for (let i = 0; i < 10 * hz; i++) {
    keys.held.clear();
    if (preBrake && i < 65) keys.held.add("Space");
    if (!preBrake || i >= 4 * hz)
      keys.held.add(
        turn === "symmetric" ? "Space" : side > 0 ? "KeyD" : "KeyA",
      );
    if (turn === "spiral" || (turn === "sat" && i >= 4 * hz))
      keys.held.add(side > 0 ? "KeyE" : "KeyQ");
    step(s, keys.read(), world);
  }
  return { s, keys, wind };
}

function open(s: State, keys: Keys) {
  keys.held.clear();
  keys.held.add("KeyS");
  for (let i = 0; i < 7 * hz; i++) step(s, keys.read(), world);
  expect(s.pilotHit).toBeNull();
  expect(frame(s, world, keys.values).rotation).toBeNull();
  expect(Math.abs(s.yawRate)).toBeLessThan(0.05);
  const air = sub(s.pilot.velocity, s.weather.wind);
  expect(dot(air, forward(s.heading))).toBeGreaterThan(8);
  expect(air.z).toBeGreaterThan(-2);
}

it.each([1, -1])(
  "builds a loaded descending spiral or orbits between pilot and wing with later weight shift (side %i)",
  (side) => {
    const spiral = enter("spiral", side),
      sat = enter("sat", side);
    expect(sat.keys.values).toEqual(spiral.keys.values);
    const { s, wind } = sat;
    const heading = s.heading;
    // Sample more than one revolution so that a transient swing cannot pass.
    for (let i = 0; i < 4 * hz; i++) {
      step(s, sat.keys.read(), world);
      step(spiral.s, spiral.keys.read(), world);
      if (i % 30) continue;
      const fast = spiral.s;
      expect(frame(fast, world, spiral.keys.values).rotation?.mode).toBe(
        "spiral",
      );
      expect(side * fast.roll).toBeGreaterThan(60 * rad);
      expect(side * fast.yawRate).toBeGreaterThan(1.4);
      expect(fast.tension).toBeGreaterThan(2);
      expect(fast.pilot.velocity.z).toBeLessThan(-9);
      const along = forward(fast.heading);
      expect(dot(sub(fast.pilot.velocity, wind), along)).toBeGreaterThan(14);
      expect(dot(sub(fast.wing.velocity, wind), along)).toBeGreaterThan(2);

      expect(frame(s, world, sat.keys.values).rotation?.mode).toBe("sat");
      const p = sub(s.pilot.velocity, wind),
        w = sub(s.wing.velocity, wind);
      const ahead = forward(s.heading);
      expect(dot(p, ahead)).toBeLessThan(-5);
      expect(dot(w, ahead)).toBeGreaterThan(2);
      expect(s.pilot.velocity.z).toBeGreaterThan(-5);
      // At an axis between the two bodies, the horizontal speeds cancel
      // somewhere strictly inside the line segment.
      const fraction = -dot(p, ahead) / dot(sub(w, p), ahead);
      expect(fraction).toBeGreaterThan(0.2);
      expect(fraction).toBeLessThan(0.8);
      expect(
        Math.hypot(p.x + (w.x - p.x) * fraction, p.y + (w.y - p.y) * fraction),
      ).toBeLessThan(1);
    }
    expect((s.heading - heading) * side).toBeGreaterThan(2 * Math.PI);
    const held = restore(world, s);
    for (let i = 0; i < 7 * hz; i++) step(held, sat.keys.values, world);
    expect(frame(held, world, sat.keys.values).rotation?.mode).toBe("sat");
    open(s, sat.keys);
    open(spiral.s, spiral.keys);
  },
);

it.each([1, -1])(
  "stalls only the slow inside half in a spin and still responds to the brakes (side %i)",
  (side) => {
    const { s, keys, wind } = enter("spin", side);
    const both = enter("symmetric", side);
    expect(both.s.flow.separation).toBeGreaterThan(0.95);
    expect(Math.abs(both.s.yawRate)).toBeLessThan(0.05);
    expect(frame(both.s, world, both.keys.values).rotation).toBeNull();
    expect(frame(s, world, keys.values).rotation?.mode).toBe("spin");
    expect(side * s.yawRate).toBeGreaterThan(2);
    expect(Math.abs(s.roll)).toBeLessThan(15 * rad);
    expect(s.pilot.velocity.z).toBeLessThan(-5);
    const pilot = sub(s.pilot.velocity, wind);
    expect(Math.hypot(pilot.x, pilot.y)).toBeLessThan(2);
    const speed = dot(sub(s.wing.velocity, wind), forward(s.heading));
    const differential = (side * s.yawRate * profile.span) / 4;
    expect(speed - differential).toBeLessThan(0);
    expect(speed + differential).toBeGreaterThan(0);
    expect(s.flow.separation).toBe(0);
    const tip = (sign: number) =>
      deform(
        foil(sign, Math.PI),
        sign > 0 ? s.canopy.right : s.canopy.left,
        1,
        s.flow,
      );
    expect(tip(side).z - tip(-side).z).toBeGreaterThan(1);
    open(s, keys);
  },
);
