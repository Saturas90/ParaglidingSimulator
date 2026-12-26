import { expect, it } from "vitest";
import { area } from "../tools/areas";
import type { Wing } from "../src/sim/canopy";
import { initial, step } from "../src/sim/flight";
import { hz, Keys, neutral } from "../src/sim/input";
import { Flight, KeyboardFlight, restore, snapshot } from "../src/sim/session";

const world = await area("test");
const classes = ["A", "B", "C", "D"] as const;
function high(wing: Wing) {
  const s = initial(world, "flight", undefined, undefined, wing);
  s.pilot.p.z += 2000;
  s.wing.p.z += 2000;
  return s;
}

it("shortens the brake travel to a full stall from class to class and spares the easy wing", () => {
  const separation = (wing: Wing, brake: number) => {
    const s = high(wing);
    let most = 0;
    for (let i = 0; i < 6 * hz; i++) {
      const pull = Math.min(brake, (1.15 * i) / hz);
      step(s, { ...neutral(), left: pull, right: pull }, world);
      most = Math.max(most, s.flow.separation);
    }
    return most;
  };
  expect(classes.map((w) => separation(w, 1) > 0.9)).toEqual([
    false,
    true,
    true,
    true,
  ]);
  expect(classes.map((w) => separation(w, 0.86) > 0.9)).toEqual([
    false,
    false,
    true,
    true,
  ]);
  expect(classes.map((w) => separation(w, 0.73) > 0.9)).toEqual([
    false,
    false,
    false,
    true,
  ]);
});

it("glides the same in every class with the brakes open", () => {
  const [a, ...others] = classes.map((w) => {
    const s = high(w);
    for (let i = 0; i < 5 * hz; i++) step(s, neutral(), world);
    return { pilot: s.pilot, wing: s.wing };
  });
  for (const s of others) expect(s).toEqual(a);
});

it("opens the brake of the easy wing on key release and holds it on the others", () => {
  const settle = (wing: Wing) => {
    const flight = new Flight(world, "flight", undefined, undefined, wing);
    const keyboard = new KeyboardFlight(flight, 0);
    keyboard.input(0, "KeyD", true);
    keyboard.input(500, "KeyD", false);
    const pulled = keyboard.advanceTo(500).controls.right;
    return [pulled, keyboard.advanceTo(1500).controls.right];
  };
  const [pulled, released] = settle("A");
  expect(pulled).toBeCloseTo(0.575);
  expect(released).toBe(0);
  for (const w of ["B", "C", "D"] as const) {
    const [before, after] = settle(w);
    expect(before).toBeCloseTo(0.575);
    expect(after).toBe(before);
  }
  const keys = new Keys(true);
  keys.held.add("Space");
  for (let i = 0; i < hz; i++) keys.read();
  expect(keys.values).toMatchObject({ left: 1, right: 1 });
  keys.held = new Set(["KeyA"]);
  for (let i = 0; i < hz; i++) keys.read();
  expect(keys.values).toMatchObject({ left: 1, right: 0 });
});

it("cannot spin the easy wing with a held key and keeps its spiral moderate", () => {
  const s = high("A"),
    keys = new Keys(true);
  keys.held = new Set(["KeyD", "KeyE"]);
  let spin = 0,
    sink = 0;
  for (let i = 0; i < 15 * hz; i++) {
    step(s, keys.read(), world);
    spin = Math.max(spin, s.flow.spin);
    if (i > 5 * hz) sink = Math.max(sink, -s.pilot.velocity.z);
  }
  expect(spin).toBeLessThan(0.01);
  expect(sink).toBeGreaterThan(6);
  expect(sink).toBeLessThan(16);
});

it("keeps the class in a saved flight and refuses an unknown one", () => {
  const saved = snapshot(
    new Flight(world, "flight", undefined, undefined, "D").state,
  );
  expect(restore(world, saved).wingClass).toBe("D");
  expect(initial(world, "flight").wingClass).toBe("B");
  for (const wingClass of ["E", "toString", undefined])
    expect(() => restore(world, { ...saved, wingClass } as never)).toThrow();
});
