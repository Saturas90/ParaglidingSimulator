import { expect, it } from "vitest";
import { area } from "../tools/areas";
import { initial, step, type State } from "../src/sim/flight";
import { wingPose } from "../src/sim/canopy";
import { neutral, hz, type Controls } from "../src/sim/input";
import { dot, forward, rad, sub, v } from "../src/sim/math";
import { Flight, KeyboardFlight, restore, snapshot } from "../src/sim/session";

const w = await area("test");
const start = initial(w, "flight");
function advance(s: State, seconds: number, input: Controls) {
  for (let i = 0; i < seconds * hz; i++) step(s, input, w);
  return s;
}
const loss = (s: State) => start.pilot.p.z - s.pilot.p.z;
const turn = (s: State) => (s.heading - start.heading) / rad;
const across = (s: State) =>
  dot(forward(start.heading + Math.PI / 2), sub(s.pilot.p, start.pilot.p));
const half = (strength: number) =>
  advance(snapshot(start), 1, { ...neutral(), collapse: strength });

it.each([0.4, 0.9])(
  "mirrors the entire flight and keeps the controls live at pull %f",
  (strength) => {
    const l = half(-strength),
      r = half(strength);
    expect(l.inflation.left).toBeCloseTo(r.inflation.right, 8);
    expect(r.inflation.left).toBe(1);
    expect(l.inflation.right).toBe(1);
    expect(r.roll).toBeGreaterThan(0);
    expect(turn(r)).toBeGreaterThan(0);
    expect(loss(r)).toBeGreaterThan(
      loss(advance(snapshot(start), 1, neutral())),
    );
    function pair(brake = 0, lean = 0, both = false, hold = false) {
      const right = advance(snapshot(r), 5, {
        left: brake,
        right: both ? brake : 0,
        weight: -lean,
        collapse: hold ? strength : 0,
      });
      const left = advance(snapshot(l), 5, {
        right: brake,
        left: both ? brake : 0,
        weight: lean,
        collapse: hold ? -strength : 0,
      });
      expect(right.inflation.right).toBeCloseTo(left.inflation.left, 7);
      expect(turn(right)).toBeCloseTo(-turn(left), 6);
      expect(right.roll).toBeCloseTo(-left.roll, 7);
      expect(across(right)).toBeCloseTo(-across(left), 6);
      expect(loss(right)).toBeCloseTo(loss(left), 7);
      return right;
    }
    const free = pair(),
      weight = pair(0, 0.75),
      brake = pair(0.7),
      restricted = pair(1, 0, true),
      held = pair(0, 0, false, true);
    expect(free.inflation.right).toBeGreaterThan(0.99);
    expect(Math.abs(free.roll)).toBeLessThan(rad);
    expect(turn(free)).toBeGreaterThan(25);
    for (const controlled of [weight, brake]) {
      expect(turn(controlled)).toBeLessThan(turn(free) - 30);
      expect(Math.abs(loss(controlled) - loss(free))).toBeGreaterThan(0.08);
    }
    for (const folded of [restricted, held]) {
      expect(folded.inflation.right).toBeLessThan(0.7);
      expect(loss(folded)).toBeGreaterThan(loss(free) + 2);
      expect(turn(folded)).toBeGreaterThan(turn(free) + 25);
    }
  },
);
it("changes the wing outline and flight with strength, even at the same duration", () => {
  const mild = half(0.4),
    deep = half(0.9);
  expect(mild.inflation.right - deep.inflation.right).toBeGreaterThan(0.35);
  expect(turn(deep)).toBeGreaterThan(turn(mild) + 4);
  expect(loss(deep)).toBeGreaterThan(loss(mild) + 0.3);
  // Compare the actual collision envelope in an identical local pose.
  const pose = snapshot(start);
  pose.heading = 0;
  pose.inflation = { ...mild.inflation };
  const before = wingPose(pose);
  pose.inflation.right = deep.inflation.right;
  const a = before.points(),
    b = wingPose(pose).points();
  expect(Math.min(...b.map((p) => p.x))).toBe(Math.min(...a.map((p) => p.x)));
  expect(Math.max(...b.map((p) => p.x))).toBeLessThan(
    Math.max(...a.map((p) => p.x)) - 0.7,
  );
  expect(Math.min(...b.map((p) => p.z))).toBeLessThan(
    Math.min(...a.map((p) => p.z)) - 0.7,
  );
});
it("does not reinflate on a slack line or without forward airflow", () => {
  const released = half(0.9);
  const slack = snapshot(released),
    stopped = snapshot(released);
  slack.tension = 0;
  stopped.wing.velocity = v();
  const fill = released.inflation.right;
  for (const s of [released, slack, stopped]) step(s, neutral(), w);
  expect(released.inflation.right).toBeGreaterThan(fill);
  expect(slack.inflation.right).toBe(fill);
  expect(stopped.inflation.right).toBe(fill);
});
it("stays folded for a while after a long pull ends and reopens sooner with opposite weight from the same saved state", () => {
  const flight = new Flight(w, "flight");
  flight.advance(3, 1, () => ({ ...neutral(), collapse: 1 }));
  const saved = snapshot(flight.state),
    display = flight.current;
  flight.advance(7, 1, neutral);
  const copy = restore(w, saved);
  for (const input of flight.inputs.slice(saved.tick)) step(copy, input, w);
  expect(copy).toEqual(flight.state);
  const reopen = (weight: number) =>
    advance(restore(w, saved), 4.5, { ...neutral(), weight });
  expect(reopen(0).inflation.right).toBeLessThan(0.3);
  expect(reopen(-0.75).inflation.right).toBeGreaterThan(0.5);
  const branch = advance(restore(w, saved), 7, { ...neutral(), weight: -0.75 });
  expect(loss(branch)).toBeLessThan(loss(copy) - 1);
  expect(display.inflation).toEqual(saved.inflation);
  expect(Object.isFrozen(display.inflation)).toBe(true);
  expect(() => restore(w, { ...saved, model: "lago/1" })).toThrow();
});
it("records the signed axis at the event tick and clears it on focus pause", () => {
  const f = new Flight(w, "flight"),
    keyboard = new KeyboardFlight(f, 0);
  keyboard.input(0, "KeyJ", true);
  keyboard.input(0, "KeyE", true);
  keyboard.input(0, "KeyD", true);
  keyboard.disturb(500, 0.375);
  keyboard.pause(1000);
  expect(f.inputs[59]).toMatchObject({
    collapse: expect.closeTo(-0.5),
    weight: expect.closeTo(1),
    right: expect.closeTo(0.575),
  });
  expect(f.inputs[60].collapse).toBe(0.375);
  expect(f.state.inflation.left).toBeLessThan(1);
  expect(f.state.inflation.right).toBeLessThan(1);
  keyboard.resume(2000);
  keyboard.advanceTo(2050);
  expect(f.inputs[120]).toEqual(neutral());
});
