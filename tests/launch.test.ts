import { expect, it } from "vitest";
import { Vector3, type Quaternion } from "three";
import { area } from "../tools/areas";
import { calm, practiceWeather, sampleAir } from "../src/sim/air";
import { profile } from "../src/sim/canopy";
import { initial, step, type State } from "../src/sim/flight";
import { hz, Keys, neutral } from "../src/sim/input";
import { add, dot, forward, length, scale, sub } from "../src/sim/math";
import { Flight, KeyboardFlight, restore, snapshot } from "../src/sim/session";
import { attitude, harness } from "../src/view/pose";

const hill = await area("monte-baldo"),
  field = await area("test");

const heading = initial(hill, "launch").heading;

it("raises in place against the wind, turns the harness on a tap and runs into flight", () => {
  const weather = practiceWeather(heading, { speed: 3, from: 0, gust: 0 });
  const flight = new Flight(hill, "reverse", weather);
  const keys = new KeyboardFlight(flight, 0);
  const start = flight.current;
  // The laid-out wing follows the local slope. Compare headings in the
  // horizontal plane so its pitch and roll cannot look like a harness turn.
  const facing = (q: Quaternion) =>
    new Vector3(0, 0, -1).applyQuaternion(q).setY(0);
  expect(facing(harness(start)).angleTo(facing(attitude(start)))).toBeCloseTo(
    Math.PI,
    6,
  );
  keys.input(0, "KeyW", true);
  keys.input(4000, "KeyW", false);
  const overhead = keys.advanceTo(8500);
  expect(overhead.launch?.balanced).toBe(true);
  expect(overhead.p).toEqual(start.p);
  expect(overhead.speed).toBeCloseTo(3);
  keys.input(8500, "KeyX", true);
  keys.input(8501, "KeyX", false);
  const middle = keys.advanceTo(9000);
  expect(middle.launch?.turning).toBe(true);
  expect(harness(middle).angleTo(harness(start))).toBeCloseTo(Math.PI / 2);
  const ready = keys.advanceTo(10500);
  expect(ready.heading).toBe(start.heading);
  expect(ready.launch?.balanced).toBe(true);
  expect(harness(ready).angleTo(attitude(ready))).toBeLessThan(0.01);
  keys.input(10500, "ArrowUp", true);
  const airborne = keys.advanceTo(15500);
  expect(airborne.airborne).toBe(true);
  expect(airborne.height).toBeGreaterThan(3);
  expect(airborne.wind).toEqual(weather.wind);
});

it("needs airflow to raise in reverse and can load or unload the lines by walking", () => {
  for (const [speed, from] of [
    [0, 0],
    [3, 180],
    [5, 0],
  ]) {
    const f = new Flight(
      hill,
      "reverse",
      practiceWeather(heading, { speed, from, gust: 0 }),
    );
    const keys = new KeyboardFlight(f, 0);
    keys.input(0, "KeyW", true);
    expect(keys.advanceTo(4000).inflation.left).toBeCloseTo(
      speed === 5 ? 1 : 0,
    );
    keys.input(4000, "ArrowDown", true);
    const away = keys.advanceTo(8000);
    expect(away.airborne).toBe(false);
    expect(away.launch?.balanced).toBe(from === 0);
    if (speed === 5) expect(away.launch!.support).toBeGreaterThan(1);
    keys.input(8000, "ArrowDown", false);
    keys.input(8000, "ArrowUp", true);
    const towards = keys.advanceTo(12000);
    expect(towards.speed).toBeCloseTo(
      Math.abs((from === 180 ? -speed : speed) - 2.8),
    );
    expect(towards.p.z).toBeGreaterThan(away.p.z);
    if (speed === 0) expect(towards.inflation.left).toBeLessThan(0.03);
  }
});

it.each([-1, 1])(
  "blows the canopy downwind and responds to pilot-relative side steps and weight (%i)",
  (side) => {
    const f = new Flight(
      hill,
      "reverse",
      practiceWeather(heading, { speed: 3.5, from: side * 30, gust: 0 }),
    );
    const keys = new KeyboardFlight(f, 0);
    keys.input(0, "KeyW", true);
    const wing = keys.advanceTo(4000);
    const right = forward(heading + Math.PI / 2);
    expect(dot(wing.wind, right)).toBeCloseTo(-side * 1.75);
    expect(side * dot(sub(wing.wing, wing.p), right)).toBeLessThan(-1);
    const weighted = new Flight(hill, "reverse", undefined, snapshot(f.state));
    const shift = new KeyboardFlight(weighted, 0);
    shift.input(0, side > 0 ? "KeyQ" : "KeyE", true);
    const level = shift.advanceTo(1500);
    expect(Math.abs(dot(sub(level.wing, level.p), right))).toBeLessThan(0.5);
    keys.input(4000, side > 0 ? "ArrowRight" : "ArrowLeft", true);
    const centred = keys.advanceTo(4750);
    expect(Math.abs(dot(sub(centred.wing, centred.p), right))).toBeLessThan(
      0.55,
    );
  },
);

it("has no initial surge in steady wind and can lift off at walking pace without the run key", () => {
  const weather = practiceWeather(heading, { speed: 5, from: 0, gust: 0 });
  const immediate = initial(hill, "reverse", weather);
  const delayed = initial(hill, "reverse", weather);
  for (let i = 0; i < 5 * hz; i++) step(delayed, neutral(), hill);
  const forwardStart = initial(hill, "launch", weather);
  const pull = { ...neutral(), risers: 1 };
  for (let i = 0; i < 10 * hz; i++) {
    step(forwardStart, pull, hill);
    if (i < 2 * hz) {
      step(immediate, pull, hill);
      step(delayed, pull, hill);
    }
  }
  expect(immediate.wing.p).toEqual(delayed.wing.p);
  expect(forwardStart.takeoffTick).not.toBeNull();
});

it("replays travelling gusts and their surge and line load through a mid-turn snapshot", () => {
  const weather = practiceWeather(heading, { speed: 3, from: 0, gust: 2 });
  const f = new Flight(hill, "reverse", weather);
  const p = f.current.p;
  const sample = (t: number) => sampleAir(weather, p, t, hill);
  expect(sample(3)).not.toEqual(
    sampleAir(weather, add(p, forward(heading), 15), 3, hill),
  );
  expect(sample(3)).not.toEqual(
    sampleAir({ ...weather, seed: 18 }, p, 3, hill),
  );
  const keys = new KeyboardFlight(f, 0);
  keys.input(0, "KeyW", true);
  keys.input(4000, "KeyW", false);
  const readings = Array.from({ length: 80 }, (_, i) =>
    keys.advanceTo(4100 + 100 * i),
  );
  const speeds = readings.map((frame) => length(frame.wind));
  expect(Math.min(...speeds)).toBeCloseTo(3, 1);
  expect(Math.max(...speeds)).toBeGreaterThan(4.8);
  expect(Math.max(...speeds)).toBeLessThanOrEqual(5);
  expect(Math.min(...readings.map((frame) => frame.launch!.aft))).toBeLessThan(
    -0.1,
  );
  expect(
    Math.max(...readings.map((frame) => frame.launch!.support)),
  ).toBeGreaterThan(0.35);
  keys.input(12000, "KeyX", true);
  keys.advanceTo(12400);
  const saved = snapshot(f.state);
  const again = new Flight(hill, "reverse", undefined, saved);
  keys.input(13100, "ArrowUp", true);
  const flying = keys.advanceTo(18000);
  expect(flying.airborne).toBe(true);
  again.advance((f.state.tick - saved.tick) / hz, 1, (tick) => f.inputs[tick]);
  expect(again.state).toEqual(f.state);
});

it("keeps ground support distinct from touchdown, aborts a run and can raise the wing again", () => {
  const f = new Flight(hill, "launch");
  const keys = new KeyboardFlight(f, 0);
  const start = f.current;
  expect(start.airborne).toBe(false);
  expect(start.height).toBe(0);
  expect(dot(sub(start.wing, start.p), forward(start.heading))).toBeLessThan(
    -5,
  );
  expect(keys.advanceTo(2000).p).toEqual(start.p);
  keys.input(2000, "KeyW", true);
  const raised = keys.advanceTo(6000);
  expect(raised.wing.z - raised.p.z).toBeGreaterThan(6);
  expect(raised.launch?.balanced).toBe(true);
  expect(raised.inflation.left).toBeGreaterThan(0.95);
  expect(raised.height).toBe(0);
  keys.input(6000, "ArrowUp", true);
  keys.pause(6500);
  expect(f.current.speed).toBeGreaterThan(raised.speed);
  expect(keys.advanceTo(9000).tick).toBe((6500 * hz) / 1000);
  keys.resume(9000);
  const down = keys.advanceTo(14000);
  expect(down.controls).toEqual(neutral());
  expect(down.speed).toBeLessThan(0.01);
  expect(down.inflation.right).toBeLessThan(0.05);
  expect(
    down.wing.z - hill.surface(down.wing.x, down.wing.y).height,
  ).toBeLessThan(0.2);
  keys.input(14000, "KeyW", true);
  keys.input(18000, "ArrowUp", true);
  const flying = keys.advanceTo(22000);
  expect(flying.height).toBeGreaterThan(4);
  expect(flying.airborne).toBe(true);
  expect(f.events).toEqual([]);
});

it.each([-1, 1])(
  "can step under a drifting wing and counter a one-sided loss of pressure (%i)",
  (side) => {
    const s = initial(hill, "launch"),
      keys = new Keys();
    const right = forward(s.heading + Math.PI / 2);
    const offset = (state: State) =>
      side * dot(sub(state.wing.p, state.pilot.p), right);
    const move = (ticks: number, ...codes: string[]) => {
      keys.held = new Set(["KeyW", ...codes]);
      for (let i = 0; i < ticks; i++) step(s, keys.read(), hill);
    };
    move(3 * hz);
    move(30, side > 0 ? "KeyD" : "KeyA");
    move(90);
    const uncorrected = restore(hill, snapshot(s));
    for (let i = 0; i < 85; i++) step(uncorrected, keys.values, hill);
    move(85, side > 0 ? "ArrowRight" : "ArrowLeft");
    expect(offset(uncorrected)).toBeGreaterThan(1);
    expect(Math.abs(offset(s))).toBeLessThan(0.25);
    move(3 * hz, "KeyS");
    move(2 * hz, side > 0 ? "KeyL" : "KeyJ");
    expect(offset(s)).toBeGreaterThan(1);
    expect(s.launch?.balanced).toBe(false);
    expect(Math.min(s.inflation.left, s.inflation.right)).toBeLessThan(0.1);
    move(4 * hz);
    expect(s.launch?.balanced).toBe(true);
    expect(Math.abs(offset(s))).toBeLessThan(0.1);
  },
);

it("does not launch by running with a flat wing, holding deep brake, or running on level ground in calm air", () => {
  for (const [world, command] of [
    [hill, { run: 1 }],
    [hill, { run: 1, risers: 1, left: 1, right: 1 }],
    [field, { run: 1, risers: 1 }],
  ] as const) {
    const s = initial(world, "launch");
    for (let i = 0; i < 15 * hz; i++)
      step(s, { ...neutral(), ...command }, world);
    expect(s.launch).not.toBeNull();
    expect(s.pilotHit).toBeNull();
    expect(s.wingHit).toBeNull();
    expect(s.pilot.p.z).toBe(world.surface(s.pilot.p.x, s.pilot.p.y).height);
    if (world === field) expect(s.inflation.left).toBeGreaterThan(0.95);
    else expect(s.inflation.left).toBeLessThan(0.05);
  }
});

it("lifts off according to airspeed and loading and carries both bodies into flight without a reset", () => {
  const direction = forward(initial(hill, "launch").heading);
  function run(mass: number, wind: number) {
    const s = initial(
      hill,
      "launch",
      { ...calm(), wind: scale(direction, wind) },
      { pilot: mass - 10, equipment: 10 },
    );
    for (let i = 0; i < 8 * hz; i++) {
      const before = s.pilot.p,
        wing = s.wing.p,
        speed = s.pilot.velocity;
      step(s, { ...neutral(), risers: 1, run: i >= 4 * hz ? 1 : 0 }, hill);
      if (s.takeoffTick === s.tick) {
        expect(length(sub(before, s.pilot.p))).toBeLessThan(0.1);
        expect(length(sub(wing, s.wing.p))).toBeLessThan(0.12);
        expect(length(sub(speed, s.pilot.velocity))).toBeLessThan(0.2);
        expect(length(sub(s.wing.p, s.pilot.p))).toBeCloseTo(profile.line, 4);
        expect(s.pilot.velocity.z).toBeLessThan(0);
      }
    }
    expect(s.pilotHit).toBeNull();
    expect(s.wingHit).toBeNull();
    return s;
  }
  const base = run(85, 0);
  expect(
    base.pilot.p.z - hill.surface(base.pilot.p.x, base.pilot.p.y).height,
  ).toBeGreaterThan(5);
  expect(base.takeoffTick).toBeGreaterThan(4 * hz);
  expect(run(105, 0).takeoffTick).toBeGreaterThan(base.takeoffTick!);
  expect(run(85, -3).takeoffTick).toBeLessThan(base.takeoffTick!);
  expect(run(85, 3).takeoffTick).toBeNull();
});
