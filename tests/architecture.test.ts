import { expect, it } from "vitest";
import { area } from "../tools/areas";
import { initial, step } from "../src/sim/flight";
import { calm, sampleAir } from "../src/sim/air";
import { v } from "../src/sim/math";
import { Keys, axis, hz, neutral } from "../src/sim/input";
import { Flight, KeyboardFlight, snapshot, restore } from "../src/sim/session";
import { geographic, project, type Fix } from "../src/sim/geo";
import { waterThreshold, loadArea } from "../src/sim/area";
import { eyes, straight } from "../src/view/pose";
const w = await area("monte-baldo");
const other = await area("test");
const weather = {
  ...calm(),
  thermal: { center: v(-550, -200), radius: 80, speed: 3 },
};
const read = (tick: number) => ({
  left: 0,
  right: tick < 300 ? 0.45 : 0.1,
  weight: 0.25,
});
function simulate(fps: number, rate: number, stereo: boolean) {
  const f = new Flight(other, "flight", weather);
  for (let i = 0; i < (10 * fps) / rate; i++) {
    const s = f.advance(1 / fps, rate, read);
    if (stereo) {
      for (const side of [-1, 1]) {
        const eye = eyes(s, {
          ...straight(),
          yaw: i / 100,
          offset: v(side * 0.03, 0, 0),
        });
        sampleAir(weather, eye.p, s.tick / hz, other);
        if (i === fps)
          expect(Math.hypot(eye.p.x - s.p.x, eye.p.y - s.p.y)).toBeGreaterThan(
            0.03,
          );
      }
    } else if (i % 2) eyes(s, straight());
  }
  return f;
}
it("has one shared physics timeline across refresh rates, extra samples, head motion, views and acceleration", () => {
  function keyboard(fps: number, pause = false) {
    const flight = new Flight(w, "approach");
    const input = new KeyboardFlight(flight, 0);
    const changes: [number, string, boolean][] = pause
      ? [
          [100, "KeyT", true],
          [200, "KeyT", true],
          [300, "KeyT", true],
          [629, "pause", true],
          [1000, "resume", true],
          [1025, "Space", true],
        ]
      : [
          [10, "KeyD", true],
          [658, "KeyD", false],
          [800, "KeyA", true],
          [816, "KeyA", false],
          [825, "Digit3", true],
          [975, "Digit3", false],
          [1137, "KeyT", true],
        ];
    for (let i = 1; i <= 9 * fps; i++) {
      const now = (i * 1000) / fps;
      while (changes.length && changes[0][0] <= now) {
        const [ms, code, down] = changes.shift()!;
        if (code === "pause") {
          input.pause(ms);
          expect(flight.state.tick).toBe(2778);
        } else if (code === "resume") input.resume(ms);
        else input.input(ms, code, down);
      }
      input.advanceTo(now);
    }
    return flight;
  }
  const timed = keyboard(60),
    paused = keyboard(60, true);
  expect(paused.state.pilotHit).not.toBeNull();
  expect(timed.inputs.some((u) => u.left > 0)).toBe(true);
  expect(timed.state.pilotHit).not.toBeNull();
  for (const fps of [30, 120]) {
    const f = keyboard(fps);
    expect(keyboard(fps, true).state).toEqual(paused.state);
    expect(f.inputs).toEqual(timed.inputs);
    expect(f.state).toEqual(timed.state);
  }
  const base = simulate(60, 1, false);
  for (const [fps, rate] of [
    [30, 1],
    [60, 4],
    [120, 4],
    [120, 1],
  ]) {
    const run = simulate(fps, rate, true);
    expect(run.inputs).toEqual(base.inputs);
    expect(run.state).toEqual(base.state);
    expect(run.state.tick).toBe(1200);
  }
}, 20_000);
it("provides equivalent calibrated and digital inputs and clears both brakes and weight", () => {
  const keys = new Keys();
  keys.held = new Set(["KeyA", "KeyD", "KeyE"]);
  for (let i = 0; i < hz; i++) keys.read();
  expect(keys.values).toEqual({
    left: axis(120, 20, 100, 0.05),
    right: axis(1),
    weight: axis(10, 0, 10),
    collapse: 0,
  });
  keys.held.delete("KeyA");
  expect(keys.read().left).toBe(1);
  keys.held.add("Digit1");
  expect(keys.read().left).toBeLessThan(keys.values.right);
  keys.clear();
  expect(keys.read()).toEqual(neutral());
  expect(new Flight(other, "flight").current.controls).toEqual(neutral());
});
it("holds independent brake settings through adjustments, opposite inputs and pauses in key activity", () => {
  const keyboard = new KeyboardFlight(new Flight(w, "flight"), 0);
  const read = (ms: number) => keyboard.advanceTo(ms).controls;
  keyboard.input(0, "Space", true);
  keyboard.input(200, "Space", false);
  keyboard.input(200, "KeyA", true);
  keyboard.input(200, "Digit3", true);
  keyboard.input(300, "KeyA", false);
  keyboard.input(300, "Digit3", false);
  const held = read(300);
  expect(held.left).toBeCloseTo(0.345, 10);
  expect(held.right).toBeCloseTo(0.115, 10);
  expect(read(2300)).toEqual(held);
  keyboard.input(2300, "Shift", true);
  keyboard.input(2300, "KeyD", true);
  keyboard.input(2350, "KeyD", false);
  keyboard.input(2350, "Shift", false);
  const fine = read(2400);
  expect(fine.left).toBe(held.left);
  expect(fine.right - held.right).toBeCloseTo(0.01, 10);
  keyboard.input(2400, "KeyS", true);
  keyboard.input(2400, "KeyD", true);
  expect(read(2600).right).toBe(fine.right);
  expect(read(2600).left).toBeLessThan(held.left);
  keyboard.input(2600, "KeyD", false);
  expect(read(3000)).toEqual(neutral());
});
it("replays a saved turn and forks exactly at the edited input without altering the record", () => {
  const f = new Flight(other, "flight", weather);
  f.advance(1, 1, read);
  const saved = snapshot(f.state);
  f.advance(4, 1, read);
  const original = structuredClone(f.inputs);
  const copy = restore(other, saved),
    branch = restore(other, saved);
  for (let i = saved.tick; i < f.inputs.length; i++) {
    const u = f.inputs[i];
    step(copy, u, other);
    step(branch, i === 300 ? { ...u, left: 0.6 } : u, other);
    if (i === 299) expect(branch).toEqual(copy);
    if (i === 300) expect(branch).not.toEqual(copy);
  }
  expect(copy).toEqual(f.state);
  expect(branch.pilot.p).not.toEqual(copy.pilot.p);
  expect(f.inputs).toEqual(original);
  expect(() => restore(w, saved)).toThrow();
});
it("keeps WGS84 positions, UTC, altitude and provenance distinct from snapshots", () => {
  const origin = w.area.origin;
  for (const utcMs of [86399999, 86401000]) {
    const fix: Fix = {
      utcMs,
      lat: 45.778333,
      lon: 10.863333,
      altitude: 1745,
      datum: "EGM2008",
      source: "synthetic",
    };
    const local = project(origin, fix);
    expect(local.x).toBeCloseTo(3529, -1);
    expect(geographic(origin, local)).toEqual(fix);
    // @ts-expect-error a geographic fix is not a save
    expect(() => restore(w, local)).toThrow();
  }
});
it("validates grids, launch and grass, shore and hierarchy seams independently of the view", async () => {
  expect(w.surface(0, 0)).toMatchObject({ height: 66, water: false });
  expect(w.surface(-40, 0).water).toBe(true);
  // Same barycentric interpolation the GPU performs on the shoreline triangle.
  const shore = w.surface(-33.81, -15.59);
  const dx = (-33.81 + 35) / 5,
    dy = (-15.59 + 20) / 5;
  const depth =
    w.surface(-30, -15).depth * (dx + dy - 1) +
    w.surface(-30, -20).depth * (1 - dy) +
    w.surface(-35, -15).depth * (1 - dx);
  expect(depth).toBeLessThan(waterThreshold);
  expect(shore.water).toBe(false);
  expect(w.surface(3440, -425).normal.x).toBeLessThan(0);
  expect(
    initial(w, "flight").pilot.p.z - w.surface(3440, -425).height,
  ).toBeCloseTo(6.48, 1);
  for (const g of w.grids.slice(0, -1)) {
    for (let i = 0; i < g.ny; i += 3) {
      const y = g.y + i * g.step;
      expect(
        Math.abs(w.surface(g.x, y).height - w.surface(g.x - 0.0001, y).height),
      ).toBeLessThan(0.06);
    }
  }
  const source = { ...other.area.grids[0], file: "../foo.bin" };
  const bytes = Int16Array.from(source.samples!).buffer;
  delete source.samples;
  let calls = 0;
  await expect(
    loadArea({ ...other.area, grids: [source] }, async () => {
      calls++;
      return bytes;
    }),
  ).rejects.toThrow();
  expect(calls).toBe(0);
});
