import { wingPose } from "../src/sim/canopy";
import { Flight, KeyboardFlight, frame } from "../src/sim/session";
import { describe, expect, it } from "vitest";
import { area } from "../tools/areas";
import { initial, step, type State } from "../src/sim/flight";
import { clamp, length, rad, sub, v } from "../src/sim/math";
import { Keys, neutral, hz, type Controls } from "../src/sim/input";
import { score } from "../src/sim/score";
import { calm } from "../src/sim/air";
import { Terrain } from "../src/sim/area";
const w = await area("monte-baldo");
const level = await area("test");
const pull = { left: 0.771, right: 0.771, weight: 0 },
  right = { left: 0, right: 1, weight: 0.7 };
function fly(
  s: State,
  seconds: number,
  read: (tick: number) => Controls = neutral,
  world = w,
) {
  for (let i = 0; i < seconds * hz && !s.finished; i++) step(s, read(i), world);
  return s;
}
const atAltitude = () => fly(initial(w, "flight"), 200);
describe("flight mechanics", () => {
  it("trims over the meadow with surplus altitude and crosses the shoreline", () => {
    const s = fly(initial(w, "flight"), 354);
    expect(s.pilotHit).toBeNull();
    expect(Math.hypot(s.pilot.p.x, s.pilot.p.y)).toBeLessThan(12);
    expect(s.pilot.p.z - 66).toBeCloseTo(1296.68, 1);
    expect(s.pilot.velocity.z).toBeCloseTo(-1.08, 6);
    expect(9.8 / -s.pilot.velocity.z).toBeCloseTo(9.07, 2);
  });
  it("mirrors turns and retains bank and pendulum displacement after a long pull", () => {
    const base = atAltitude(),
      other = structuredClone(base);
    other.heading = base.heading = 0;
    for (const s of [base, other])
      for (const body of [s.pilot, s.wing]) body.velocity = v(0, 9.8, -1.08);
    const brief = structuredClone(base),
      start = base.pilot.p;
    fly(base, 7, (i) => (i < 6 * hz ? right : neutral()));
    fly(other, 7, (i) =>
      i < 6 * hz ? { left: 1, right: 0, weight: -0.7 } : neutral(),
    );
    fly(brief, 7, (i) => (i < hz ? right : neutral()));
    expect(base.roll).toBeCloseTo(-other.roll, 7);
    expect(base.pilot.p.x - start.x).toBeCloseTo(start.x - other.pilot.p.x, 6);
    expect(base.roll / rad).toBeGreaterThan(15);
    expect(brief.pilot.p.z - base.pilot.p.z).toBeGreaterThan(15);
    expect(length(base.pilot.velocity)).toBeGreaterThan(
      length(brief.pilot.velocity) + 2,
    );
    expect(sub(base.wing.p, base.pilot.p).z).toBeLessThan(6);
    fly(base, 5);
    expect(Math.abs(base.roll)).toBeLessThan(0.02);
    expect(start.z - base.pilot.p.z).toBeCloseTo(54.5, 0);
  });
  it("uses the air mass once and responds to a local updraft", () => {
    const base = initial(level, "flight"),
      wind = initial(level, "flight", { ...calm(), wind: v(3, 0, 0) });
    const warm = initial(level, "flight", {
      ...calm(),
      thermal: { center: base.pilot.p, radius: 100, speed: 3 },
    });
    for (const s of [base, wind, warm]) fly(s, 5, neutral, level);
    expect(wind.pilot.p.x - base.pilot.p.x).toBeCloseTo(15, 6);
    expect(wind.pilot.p.z).toBeCloseTo(base.pilot.p.z, 6);
    expect(warm.pilot.p.z).toBeGreaterThan(base.pilot.p.z + 8);
  });
  it("flies from the mountain using only timed controls without abrupt energy gain", () => {
    const s = initial(w, "flight");
    let maxJump = 0,
      maxSpeed = 0;
    // The loaded spiral now sinks faster. Ease out earlier and keep the
    // same precision target with a short intermediate brake setting.
    const turn = 386 * hz;
    const release = turn + 13067;
    for (let i = 0; i < 700 * hz && !s.finished; i++) {
      const before = s.pilot.p;
      step(
        s,
        i < turn
          ? neutral()
          : i < release
            ? right
            : i === release
              ? { left: 0, right: 0.8, weight: 0.56 }
              : i < release + 26.15 * hz
                ? neutral()
                : pull,
        w,
      );
      maxJump = Math.max(maxJump, s.pilot.p.z - before.z);
      maxSpeed = Math.max(maxSpeed, length(s.pilot.velocity));
    }
    expect(maxJump).toBeLessThan(0.04);
    expect(maxSpeed).toBeLessThan(22);
    expect(s.finished).toBe(true);
    expect(score(s.pilotHit!, w.area.task.polygon)).toMatchObject({
      result: "landed",
      offset: expect.closeTo(0.17, 1),
    });
  });
});
describe("first contact", () => {
  it.each([
    [100, "hard"],
    [20, "landed"],
  ] as const)("approach with brakes at %i s", (t, expected) => {
    const s = fly(initial(w, "approach"), 40, (i) =>
      i < hz * t ? neutral() : pull,
    );
    expect(s.finished).toBe(true);
    expect(s.wingHit!.tick).toBeGreaterThan(s.pilotHit!.tick);
    expect(length(s.pilot.velocity)).toBeLessThan(0.15);
    expect(s.fill).toBeLessThan(0.15);
    expect(score(s.pilotHit!, w.area.task.polygon)).toMatchObject({
      result: expected,
      onTarget: true,
    });
  });
  it("moving only the task does not affect motion, and a soft miss stays a miss", () => {
    const clone = structuredClone(w.area);
    for (const p of clone.task.polygon) p[0] += 100;
    const moved = new Terrain(clone, w.grids),
      brakes = (i: number) => (i < 20 * hz ? neutral() : pull);
    const original = fly(initial(w, "approach"), 40, brakes);
    const outside = fly(initial(moved, "approach"), 40, brakes, moved);
    expect(outside).toEqual(original);
    expect(score(outside.pilotHit!, clone.task.polygon).result).toBe("outside");
  });
  it("recognises water and lets a wing touch before the pilot", () => {
    const s = initial(w, "approach");
    s.pilot.p = v(-180, 0, 68);
    s.wing.p = v(-180, 0, 66.36);
    fly(s, 0.02);
    expect(s.wingHit?.water).toBe(true);
    expect(s.pilotHit).toBeNull();
    fly(s, 10);
    expect(score(s.pilotHit!, w.area.task.polygon).result).toBe("water");
  });
  it("detects an intervening ridge and resolves tangential and normal speed on a slope", () => {
    // The braked right underside strikes the bank before the pilot does.
    const run = new Flight(w, "approach");
    const keys = new KeyboardFlight(run, 0);
    keys.input(0, "KeyD", true);
    // On monte-baldo@2 the wing touches near tick 711, the pilot near 725.
    keys.advanceTo((718 * 1000) / hz);
    expect(run.state.wingHit?.water).toBe(false);
    expect(run.state.pilotHit).toBeNull();
    let penetration = 0;
    function checkSkin(state: State) {
      for (const p of wingPose(state).points()) {
        penetration = Math.max(penetration, w.surface(p.x, p.y).height - p.z);
      }
    }
    for (let i = 0; i < 8 * hz && !run.state.finished; i++) {
      step(run.state, { ...neutral(), right: 1 }, w);
      if (i % 12 === 0) checkSkin(run.state);
    }
    expect(run.state.finished).toBe(true);
    // The wing can also hit the slope while the pilot swings above it.
    const swing = new Flight(w, "approach");
    swing.advance(5, 1, neutral);
    const banked = swing.state;
    const brakes = new Keys();
    while (banked.tick < 1770 && !banked.finished) {
      const tick = banked.tick - 5 * hz;
      brakes.held.clear();
      if (tick % 192 < 98) {
        const left = Math.floor(tick / 192) % 2 === 1;
        brakes.held.add(left ? "KeyA" : "KeyD");
        brakes.held.add(left ? "Digit3" : "Digit1");
      }
      const displayed = swing.advance(1 / hz, 1, () => brakes.read());
      if (banked.wingHit) {
        checkSkin(banked);
        expect(displayed).toEqual(frame(banked, w, brakes.values));
      }
    }
    expect(banked.wingHit).not.toBeNull();
    expect(banked.pilotHit).toBeNull();
    expect(penetration).toBeLessThan(0.001);
    const hill = new Terrain(level.area, [
      {
        x: 0,
        y: 0,
        nx: 3,
        ny: 2,
        step: 1,
        data: new Int16Array([0, 20, 0, 0, 20, 0]),
      },
    ]);
    const hit = hill.sweep(v(0, 0.5, 1), v(2, 0.5, 1));
    expect(hit?.fraction).toBeCloseTo(0.25);
    const s = initial(level, "flight");
    s.pilot.p = v(0.45, 0.5, 1);
    s.wing.p = v(0.45, 0.5, 7.5);
    s.heading = Math.PI / 2;
    s.pilot.velocity = s.wing.velocity = v(9.8, 0, -1.08);
    step(s, neutral(), hill);
    expect(s.pilotHit!.normalSpeed).toBeGreaterThan(8);
    expect(s.pilotHit!.tangentSpeed).toBeLessThan(4);
  });
});
it("can slow down progressively", () => {
  const s = atAltitude();
  fly(s, 10, (i) => ({
    left: clamp(i / hz) * 0.4,
    right: clamp(i / hz) * 0.4,
    weight: 0,
  }));
  expect(length(s.pilot.velocity)).toBeLessThan(9);
});
