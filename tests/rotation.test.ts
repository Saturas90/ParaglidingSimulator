import { expect, it } from "vitest";
import { area } from "../tools/areas";
import { calm } from "../src/sim/air";
import {
  deform,
  foil,
  profile,
  suspension,
  wings,
  type Wing,
} from "../src/sim/canopy";
import { initial, step, type State } from "../src/sim/flight";
import { hz, Keys } from "../src/sim/input";
import { dot, forward, rad, sub, v } from "../src/sim/math";
import { frame, restore } from "../src/sim/session";

const world = await area("test");
type Turn = "spiral" | "sat" | "spin" | "symmetric";

// A strong pull with weight shift builds a spiral. Pulling through to the
// stop after one turn swings it into a SAT. Going straight to the stop
// stalls the inside half. A steady wind must not move the rotation axis
// relative to the air, even when it reverses the ground track.
function enter(turn: Turn, side: number) {
  const wind = side > 0 ? v() : v(8, -4, 0);
  const s = initial(world, "flight", { ...calm(), wind });
  s.pilot.p.z += 500;
  s.wing.p.z += 500;
  const keys = new Keys();
  const banked = turn === "spiral" || turn === "sat";
  const entry = (turn === "spiral" ? 0.7 : 0.52) * hz;
  for (let i = 0; i < 12 * hz; i++) {
    keys.held.clear();
    if (!banked || i < entry || (turn === "sat" && i >= 5 * hz))
      keys.held.add(
        turn === "symmetric" ? "Space" : side > 0 ? "KeyD" : "KeyA",
      );
    if (banked) keys.held.add(side > 0 ? "KeyE" : "KeyQ");
    step(s, keys.read(), world);
  }
  return { s, keys, wind };
}

function open(s: State, keys: Keys) {
  keys.held.clear();
  keys.held.add("KeyS");
  for (let i = 0; i < 14 * hz; i++) step(s, keys.read(), world);
  expect(s.pilotHit).toBeNull();
  expect(frame(s, world, keys.values).rotation).toBeNull();
  expect(Math.abs(s.yawRate)).toBeLessThan(0.05);
  const air = sub(s.pilot.velocity, s.weather.wind);
  expect(dot(air, forward(s.heading))).toBeGreaterThan(8);
  expect(air.z).toBeGreaterThan(-2);
}

it.each([1, -1])(
  "builds a loaded descending spiral or orbits between pilot and wing after pulling through (side %i)",
  (side) => {
    const spiral = enter("spiral", side),
      sat = enter("sat", side);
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

// Height lost per second once the turn has settled, and the turns until
// the sink first passes ten metres per second.
function sink(inside: number, outside: number, weight = 1) {
  const s = initial(world, "flight");
  s.pilot.p.z += 2000;
  s.wing.p.z += 2000;
  const start = s.heading;
  let turns = Infinity,
    height = 0;
  for (let i = 0; i < 24 * hz; i++) {
    // Reached at the speed of the keys, not instantly.
    const ramp = (i / hz) * 1.15;
    step(
      s,
      {
        left: Math.min(outside, ramp),
        right: Math.min(inside, ramp),
        weight: Math.min(weight, (i / hz) * 2),
      },
      world,
    );
    if (s.pilot.velocity.z < -10)
      turns = Math.min(turns, (s.heading - start) / (2 * Math.PI));
    if (i === 16 * hz) height = s.pilot.p.z;
  }
  return { rate: (height - s.pilot.p.z) / 8, turns };
}

it("sinks with the difference between the brakes, from a thermal turn to a deep spiral", () => {
  const thermal = sink(0.35, 0),
    moderate = sink(0.7, 0.15),
    deep = sink(0.8, 0);
  expect(thermal.rate).toBeLessThan(3);
  expect(moderate.rate).toBeGreaterThan(9.5);
  expect(moderate.rate).toBeLessThan(12.5);
  expect(deep.rate).toBeGreaterThan(16);
  expect(deep.rate).toBeLessThan(22);
  expect(deep.turns).toBeGreaterThan(0.4);
  expect(deep.turns).toBeLessThan(2);
  // The stop is no shortcut into a spiral.
  expect(sink(1, 0).rate).toBeLessThan(8);
});

// Twelve seconds of strong inside brake, then the given brakes. Hands move
// at two thirds of the full range per second.
function leave(
  wing: Wing,
  side: number,
  hands: (seconds: number) => [inside: number, outside: number],
  seconds = 16,
) {
  const s = initial(world, "flight", undefined, undefined, wing);
  s.pilot.p.z += 3000;
  s.wing.p.z += 3000;
  const { travel } = wings[wing];
  const now = { inside: 0, outside: 0, weight: 0 };
  const near = (from: number, to: number, most: number) =>
    from + Math.max(-most / hz, Math.min(most / hz, to - from));
  let sink = 0,
    turn = 0,
    climb = 0,
    low = Infinity,
    surge = 0,
    heading = s.heading,
    height = s.pilot.p.z,
    level = Infinity;
  for (let i = -12 * hz; i < seconds * hz; i++) {
    const [inside, outside] = i < 0 ? [0.75, 0] : hands(i / hz);
    now.inside = near(now.inside, Math.min(1, inside * travel), 0.67);
    now.outside = near(now.outside, Math.min(1, outside * travel), 0.67);
    now.weight = near(now.weight, i < 0 || inside > 0.5 ? 1 : 0, 2);
    step(
      s,
      {
        left: side > 0 ? now.outside : now.inside,
        right: side > 0 ? now.inside : now.outside,
        weight: side * now.weight,
      },
      world,
    );
    if (i === -1) {
      heading = s.heading;
      expect(s.flow.spiral).toBeGreaterThan(wing === "A" ? 0.4 : 0.8);
    }
    if (i < 0) continue;
    if (i === (seconds - 4) * hz) height = s.pilot.p.z;
    low = Math.min(low, s.pilot.p.z);
    climb = Math.max(climb, s.pilot.p.z - low);
    if (Math.abs(s.roll) > 20 * rad) level = Infinity;
    else {
      if (level === Infinity)
        turn = (side * (s.heading - heading)) / (2 * Math.PI);
      level = Math.min(level, i / hz);
      const line = sub(s.wing.p, s.pilot.p);
      surge = Math.max(
        surge,
        Math.atan2(dot(line, forward(s.heading)), line.z) / rad,
      );
    }
  }
  sink = (height - s.pilot.p.z) / 4;
  return { s, sink, turn, climb, surge, level };
}

it.each(["B", "C", "D"] as const)(
  "sinks less with some outside brake and stays in the spiral (class %s)",
  (wing) => {
    for (const side of [1, -1]) {
      const { s, sink } = leave(wing, side, () => [0.75, 0.3]);
      expect(sink).toBeGreaterThan(6);
      expect(sink).toBeLessThan(12);
      expect(side * s.roll).toBeGreaterThan(40 * rad);
      // Much outside brake ends it, though not within the first turn.
      const out = leave(wing, side, () => [0.75, 0.5]);
      expect(out.sink).toBeLessThan(3);
    }
  },
);

it("runs out of a spiral over about a turn, and climbs and surges when left too quickly", () => {
  const slow = leave("B", 1, (t) => [0.75 * Math.max(0, 1 - t / 6), 0]);
  expect(slow.turn).toBeGreaterThan(1);
  expect(slow.turn).toBeLessThan(2);
  expect(slow.climb).toBeLessThan(0.5);
  expect(slow.surge).toBeLessThan(5);
  const quick = leave("B", 1, () => [0, 0.3]);
  expect(quick.turn).toBeLessThan(0.8);
  expect(quick.climb).toBeGreaterThan(2);
  expect(quick.climb).toBeLessThan(10);
  expect(quick.surge).toBeGreaterThan(12);
  expect(quick.surge).toBeLessThan(45);
  expect(Math.min(quick.s.inflation.left, quick.s.inflation.right)).toBe(1);
});

it("stays in a deep spiral in the higher classes until the outside brake ends it", () => {
  for (const wing of ["A", "B"] as const)
    expect(leave(wing, 1, () => [0, 0]).sink).toBeLessThan(2);
  for (const wing of ["C", "D"] as const) {
    const released = leave(wing, 1, () => [0, 0]);
    expect(released.sink).toBeGreaterThan(6);
    expect(released.level).toBe(Infinity);
    const steered = leave(wing, 1, (t) => [
      0.75 * Math.max(0, 1 - t / 6),
      0.15,
    ]);
    expect(steered.sink).toBeLessThan(2);
    expect(steered.climb).toBeLessThan(0.5);
  }
});

it("lays the wing on its nose in a spiral, less with outside brake, and not in a SAT", () => {
  const nose = (outside: number) =>
    suspension(leave("B", 1, () => [0.75, outside]).s).nose / rad;
  expect(nose(0)).toBeLessThan(-55);
  expect(nose(0.15)).toBeGreaterThan(nose(0) + 5);
  expect(nose(0.3)).toBeGreaterThan(nose(0.15) + 10);
  expect(nose(0.3)).toBeLessThan(-10);
  expect(suspension(enter("sat", 1).s).nose / rad).toBeGreaterThan(-3);
});
