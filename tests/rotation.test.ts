import { expect, it } from "vitest";
import { area } from "../tools/areas";
import { calm } from "../src/sim/air";
import {
  deform,
  foil,
  profile,
  suspension,
  type Wing,
} from "../src/sim/canopy";
import { initial, step, type State } from "../src/sim/flight";
import { hz, Keys } from "../src/sim/input";
import { established } from "../src/sim/manoeuvres";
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

// Fourteen seconds of weight shift and inside brake with the ordinary keys,
// then the given commands. In class A the pull is kept by tapping the key,
// because its brakes open by themselves.
function leave(
  wing: Wing,
  inside: number,
  outside: number,
  others: string[],
  side = 1,
  seconds = 20,
) {
  const s = initial(world, "flight", undefined, undefined, wing);
  s.pilot.p.z += 3000;
  s.wing.p.z += 3000;
  const keys = new Keys(wing === "A");
  const pulled = side > 0 ? "right" : "left",
    other = side > 0 ? "left" : "right";
  const codes = side > 0 ? ["KeyE", "KeyD", "KeyA"] : ["KeyQ", "KeyA", "KeyD"];
  const pull = (hand: "left" | "right", to: number, code: string) =>
    keys.values[hand] < to - 0.005 ? [code] : [];
  for (let i = 0; i < 14 * hz; i++) {
    keys.held = new Set([codes[0], ...pull(pulled, inside, codes[1])]);
    step(s, keys.read(), world);
  }
  const before = -s.pilot.velocity.z,
    heading = s.heading;
  expect(frame(s, world, keys.values).rotation?.mode).toBe("spiral");
  let turn = 0,
    climb = 0,
    surge = 0,
    low = Infinity,
    height = 0;
  for (let i = 0; i < seconds * hz; i++) {
    if (i === (seconds - 4) * hz) height = s.pilot.p.z;
    const held = others.flatMap((key) =>
      key === "weight"
        ? [codes[0]]
        : key === "inside"
          ? pull(pulled, inside, codes[1])
          : [key],
    );
    keys.held = new Set([...held, ...pull(other, outside, codes[2])]);
    step(s, keys.read(), world);
    low = Math.min(low, s.pilot.p.z);
    climb = Math.max(climb, s.pilot.p.z - low);
    if (Math.abs(s.roll) > 20 * rad)
      turn = (side * (s.heading - heading)) / (2 * Math.PI);
    else {
      const line = sub(s.wing.p, s.pilot.p);
      surge = Math.max(
        surge,
        Math.atan2(dot(line, forward(s.heading)), line.z) / rad,
      );
    }
  }
  const sink = (height - s.pilot.p.z) / 4;
  return { s, before, sink, turn, climb, surge };
}
const ease = "Digit3",
  slowly = ["Shift", ease];

it.each(["A", "B", "C", "D"] as const)(
  "sinks less with some outside brake and stays in the spiral (class %s)",
  (wing) => {
    const inside = wing === "A" ? ["inside"] : [];
    const depth = wing === "A" ? 0.9 : 0.6;
    for (const weight of [["weight"], []]) {
      const { s, sink, before } = leave(wing, depth, 0.3, [
        ...inside,
        ...weight,
      ]);
      expect(sink).toBeLessThan(0.9 * before);
      expect(sink).toBeGreaterThan(wing === "A" ? 3 : 5.5);
      expect(s.roll).toBeGreaterThan(28 * rad);
      expect(s.flow.spiral).toBeGreaterThan(wing === "A" ? 0.2 : 0.4);
    }
    // Still more outside brake ends it, though not within the first turn.
    if (wing === "A") return;
    const out = leave(wing, 0.6, 0.6, ["weight"]);
    expect(out.sink).toBeLessThan(3);
    expect(out.turn).toBeGreaterThan(1);
  },
  20_000,
);

it("does not take swings to alternating sides for a spiral", () => {
  // Full pulls in class A, changing sides at the peak of each swing.
  const s = initial(world, "flight", undefined, undefined, "A");
  s.pilot.p.z += 3000;
  s.wing.p.z += 3000;
  const hands = { left: 0, right: 0 };
  const near = (now: number, to: number) =>
    now + Math.max(-1.15 / hz, Math.min(1.15 / hz, to - now));
  let side = 1,
    before = 0,
    changed = 0,
    most = 0;
  const peaks: number[] = [];
  for (let i = 0; i < 40 * hz && peaks.length < 10; i++) {
    const line = sub(s.wing.p, s.pilot.p);
    const bank =
      Math.atan2(dot(line, forward(s.heading + Math.PI / 2)), line.z) / rad;
    if (i - changed > 60 && side * bank > 1 && side * (bank - before) < 0) {
      peaks.push(Math.abs(before));
      side = -side;
      changed = i;
    }
    before = bank;
    hands.left = near(hands.left, side < 0 ? 1 : 0);
    hands.right = near(hands.right, side > 0 ? 1 : 0);
    step(s, { ...hands, weight: side, collapse: 0 }, world);
    most = Math.max(most, established(s));
  }
  expect(peaks).toHaveLength(10);
  expect(Math.max(...peaks.slice(1))).toBeLessThan(45);
  expect(most).toBe(0);
});

it("keeps an established spiral for more than a minute", () => {
  expect(leave("C", 0.6, 0, [ease], 1, 90).sink).toBeGreaterThan(6);
  expect(leave("C", 0.6, 0.01, [ease], 1, 90).sink).toBeGreaterThan(6);
  expect(leave("A", 0.9, 0.3, ["inside"], 1, 60).sink).toBeGreaterThan(3);
}, 20_000);

it("climbs and surges when let go at once and does neither when eased off", () => {
  const slow = leave("B", 0.75, 0, slowly);
  // Counted down to 20 degrees of bank.
  expect(slow.turn).toBeGreaterThan(0.9);
  expect(slow.turn).toBeLessThan(2);
  expect(slow.climb).toBeLessThan(0.5);
  expect(slow.surge).toBeLessThan(5);
  const left = leave("B", 0.75, 0, ["Digit1", "Shift"], -1);
  expect(left.turn).toBeCloseTo(slow.turn, 6);
  const quick = leave("B", 0.75, 0, [ease]);
  expect(quick.turn).toBeLessThan(0.8);
  expect(quick.climb).toBeGreaterThan(2);
  const steered = leave("B", 0.75, 0.3, [ease]);
  expect(steered.climb).toBeGreaterThan(3);
  expect(steered.climb).toBeLessThan(10);
  expect(steered.surge).toBeGreaterThan(12);
  expect(steered.surge).toBeLessThan(45);
  // At a moderate depth only the loosened pitch damping lets it surge.
  expect(leave("B", 0.6, 0.3, [ease]).surge).toBeGreaterThan(9);
  const { left: a, right: b } = steered.s.inflation;
  expect(Math.min(a, b)).toBeGreaterThan(0.99);
});

it("stays in a deep spiral in the higher classes until the outside brake ends it", () => {
  for (const wing of ["A", "B"] as const)
    expect(leave(wing, wing === "A" ? 0.8 : 0.6, 0, [ease]).sink).toBeLessThan(
      2,
    );
  for (const wing of ["C", "D"] as const) {
    const inside = wing === "D" ? 0.6 : 0.7;
    // A touch of outside brake is not enough.
    for (const outside of [0, 0.02])
      expect(leave(wing, inside, outside, [ease]).sink).toBeGreaterThan(6);
    const steered = leave(wing, inside, 0.2, slowly);
    expect(steered.sink).toBeLessThan(2);
    expect(steered.turn).toBeGreaterThan(0.7);
  }
}, 20_000);

it("lays the wing on its nose in a spiral, less with outside brake, and not in a SAT", () => {
  const nose = (outside: number) =>
    suspension(leave("B", 0.75, outside, ["weight"]).s).nose / rad;
  const open = nose(0),
    some = nose(0.15),
    more = nose(0.3);
  expect(open).toBeLessThan(-60);
  expect(some).toBeGreaterThan(open + 5);
  expect(more).toBeGreaterThan(some + 8);
  expect(more).toBeLessThan(-20);
  expect(suspension(enter("sat", 1).s).nose / rad).toBeGreaterThan(-3);
});
