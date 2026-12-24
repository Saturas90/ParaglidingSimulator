import { expect, it } from "vitest";
import { Vector3 } from "three";
import { area } from "../tools/areas";
import { calm } from "../src/sim/air";
import {
  deform,
  foil,
  profile,
  sections,
  slices,
  wingPose,
} from "../src/sim/canopy";
import { initial, step, type State } from "../src/sim/flight";
import { hz, Keys, neutral } from "../src/sim/input";
import { dot, forward, length, mix, rad, sub, unit, v } from "../src/sim/math";
import { frame, restore, snapshot } from "../src/sim/session";
import { attitude, harness } from "../src/view/pose";

const world = await area("test");
const velocity = (s: State) =>
  mix(s.pilot.velocity, s.wing.velocity, profile.wingFraction);

// Recorded key transitions, no feedback from the simulated flight.
function trace(
  axis: "roll" | "pitch" | "hold",
  starts: number[],
  width: number,
  end: number,
) {
  const s = initial(world, "flight"),
    keys = new Keys();
  const samples = [];
  let left = 0,
    right = 0;
  for (let tick = 0; tick < end; tick++) {
    const index = starts.findLastIndex((t) => t <= tick);
    const pulling = tick - starts[index] < width;
    keys.held.clear();
    if (axis === "roll" && pulling) {
      const reverse = index % 2 === 1;
      keys.held.add(reverse ? "KeyA" : "KeyD");
      keys.held.add(reverse ? "Digit3" : "Digit1");
    } else if (axis !== "roll" && pulling) keys.held.add("Space");
    else if (axis === "pitch" || (axis === "roll" && tick >= 1536))
      keys.held.add("KeyS");
    const control = keys.read();
    left += control.left;
    right += control.right;
    const line = sub(s.wing.p, s.pilot.p);
    const relative = dot(
      line,
      forward(s.heading + (axis === "roll" ? Math.PI / 2 : 0)),
    );
    const before = velocity(s);
    const sample = {
      angle: Math.atan2(relative, line.z) / rad,
      above: -line.z,
      normalAirspeed: dot(s.wing.velocity, unit(line)),
      tension: s.tension,
      frontal: s.flow.frontal,
      fill: Math.max(s.inflation.left, s.inflation.right),
      vertical: before.z,
      support: 0,
    };
    step(s, control, world);
    sample.support = 9.81 + (velocity(s).z - before.z) * hz;
    samples.push(sample);
  }
  expect(s.pilotHit).toBeNull();
  return { s, samples, left, right };
}

it("loses support and forward speed under sustained deep pull, then can reattach in flight", () => {
  const moderate = trace("hold", [0], 48, 600);
  const deep = trace("hold", [0], 105, 600);
  const weakest = (run: typeof deep) =>
    Math.min(...run.samples.map((t) => t.support));
  expect(weakest(deep)).toBeLessThan(weakest(moderate) - 2);
  expect(moderate.s.flow.separation).toBe(0);
  expect(deep.s.flow.separation).toBeGreaterThan(0.95);
  expect(frame(deep.s, world, neutral()).parachutal).toBeNull();
  expect(velocity(deep.s).z).toBeLessThan(velocity(moderate.s).z - 6);
  expect(dot(velocity(deep.s), forward(deep.s.heading))).toBeLessThan(1);
  const open = restore(world, snapshot(deep.s));
  const keys = new Keys();
  keys.values.left = keys.values.right = 1;
  keys.held.add("KeyS");
  for (let i = 0; i < 5 * hz; i++) {
    step(open, keys.read(), world);
    step(deep.s, { ...neutral(), left: 1, right: 1 }, world);
  }
  expect(deep.s.flow.separation).toBeGreaterThan(0.95);
  expect(open.flow.separation).toBeLessThan(0.02);
  expect(velocity(open).z).toBeGreaterThan(-2);
  expect(dot(velocity(open), forward(open.heading))).toBeGreaterThan(8);
});

it.each([v(), v(7, -3, 3)])(
  "holds an open wing in near-vertical descent through the air, then responds to easing or deeper pull (wind %j)",
  (wind) => {
    const s = initial(world, "flight", { ...calm(), wind });
    const keys = new Keys();
    const hold = (ticks: number, ...codes: string[]) => {
      keys.held = new Set(codes);
      for (let i = 0; i < ticks; i++) step(s, keys.read(), world);
      return frame(s, world, keys.values);
    };
    const braking = hold(510, "Shift", "Space");
    expect(braking.parachutal).toBeNull();
    expect(braking.speed).toBeGreaterThan(5);
    // Swinging through a momentary airspeed minimum must not flash the
    // indication on and off as the pilot settles below the wing.
    let indications = 0,
      indicated = false;
    for (let i = 0; i < 5 * hz; i++) {
      const active = !!hold(1).parachutal;
      if (active && !indicated) indications++;
      indicated = active;
    }
    expect(indications).toBe(1);
    const start = s.pilot.p;
    for (let i = 0; i < 4; i++) {
      const f = hold(hz);
      expect(f.parachutal?.horizontal).toBeLessThan(0.5);
      expect(f.parachutal?.sink).toBeCloseTo(wind.z - f.vario, 5);
      expect(f.rotation).toBeNull();
      expect(Math.min(f.inflation.left, f.inflation.right)).toBeGreaterThan(
        0.95,
      );
      expect(f.wing.z - f.p.z).toBeGreaterThan(6);
      expect(f.tension).toBeGreaterThan(0.8);
    }
    const drift = sub(s.pilot.p, start);
    expect(Math.hypot(drift.x - 4 * wind.x, drift.y - 4 * wind.y)).toBeLessThan(
      1,
    );
    const sink = wind.z - drift.z / 4;
    expect(sink).toBeGreaterThan(4.5);
    expect(sink).toBeLessThan(6);

    const full = restore(world, snapshot(s));
    const pull = new Keys();
    pull.values = { ...keys.values };
    pull.held.add("Space");
    for (let i = 0; i < 5 * hz; i++) step(full, pull.read(), world);
    expect(frame(full, world, pull.values).parachutal).toBeNull();
    expect(full.flow.separation).toBeGreaterThan(0.95);
    expect(wind.z - full.pilot.velocity.z).toBeGreaterThan(sink + 2);

    // At the same final brake setting a gliding wing can keep flying
    // while the already parachuting one continues to sink.
    const eased = hold(18, "KeyS");
    const steady = hold(4 * hz);
    const glide = initial(world, "flight", s.weather);
    for (let i = 0; i < 8 * hz; i++) step(glide, eased.controls, world);
    expect(steady.parachutal?.sink).toBeGreaterThan(4.5);
    const flying = frame(glide, world, eased.controls);
    expect(flying.parachutal).toBeNull();
    expect(flying.speed).toBeGreaterThan(6);
    const released = hold(7 * hz, "KeyS");
    expect(released.airborne).toBe(true);
    expect(released.parachutal).toBeNull();
    expect(released.speed).toBeGreaterThan(8);
    expect(wind.z - released.vario).toBeLessThan(2);
  },
);

it("builds alternating lateral peaks past the horizontal with the same brake travel as a mistimed run", () => {
  const run = trace("roll", [0, 192, 384, 576, 768, 960, 1152, 1344], 98, 2401);
  const shifted = trace(
    "roll",
    [0, 122, 384, 646, 768, 890, 1152, 1414],
    98,
    2401,
  );
  expect(run.left).toBeCloseTo(shifted.left, 8);
  expect(run.right).toBeCloseTo(shifted.right, 8);
  let peak = 0;
  for (const [i, start] of [240, 350, 480, 660, 850, 1050].entries()) {
    const next = Math.max(
      ...run.samples
        .slice(start, start + (i < 2 ? 110 : 170))
        .map((t) => t.angle * (-1) ** i),
    );
    expect(next).toBeGreaterThan(peak + 3);
    peak = next;
  }
  expect(peak).toBeGreaterThan(110);
  expect(Math.max(...run.samples.map((t) => t.above))).toBeGreaterThan(2);
  expect(
    Math.max(...shifted.samples.map((t) => Math.abs(t.angle))),
  ).toBeLessThan(70);
  expect(run.samples.at(-1)!.above).toBeLessThan(-6);
});

it("surges further forward when pulling at each underpass and easing with the wing behind", () => {
  const starts = [0, 399, 776, 1149];
  const run = trace("pitch", starts, 80, 1800);
  const shifted = trace("pitch", [0, 480, 960, 1440], 80, 1800);
  expect(run.left).toBeCloseTo(shifted.left, 8);
  let peak = 0;
  for (const [i, start] of starts.entries()) {
    expect(Math.abs(run.samples[start].angle)).toBeLessThan(1);
    expect(run.samples[start + 80].angle).toBeLessThan(-8);
    const next = Math.max(
      ...run.samples
        .slice(start + 80, starts[i + 1] ?? 1521)
        .map((t) => t.angle),
    );
    expect(next).toBeGreaterThan(peak + 1);
    peak = next;
  }
  expect(peak).toBeGreaterThan(
    Math.max(...shifted.samples.map((t) => t.angle)) + 20,
  );
});

it("vents the unloaded, surging nose, loses support and can refill, while a later pulse keeps the wing open", () => {
  const run = trace("pitch", [0, 396], 96, 1800);
  const later = trace("pitch", [0, 480], 96, 1800);
  const onset = run.samples.find((t) => t.frontal > 0.2)!;
  expect(onset.above).toBeGreaterThan(0);
  expect(onset.angle).toBeGreaterThan(90);
  expect(onset.tension).toBeLessThan(0.3);
  expect(onset.normalAirspeed).toBeGreaterThan(8);
  expect(Math.min(...run.samples.map((t) => t.fill))).toBeLessThan(0.3);
  expect(Math.min(...run.samples.map((t) => t.vertical))).toBeLessThan(-4);
  expect(Math.max(...later.samples.map((t) => t.frontal))).toBe(0);
  expect(run.s.inflation.left).toBeGreaterThan(0.99);
  expect(run.s.inflation.right).toBeGreaterThan(0.99);
  // Isolate the force deficit from the energy already lost in the swing.
  const folded = trace("pitch", [0, 396], 96, 830).s;
  const full = restore(world, folded);
  full.inflation = { left: 1, right: 1 };
  full.flow.frontal = 0;
  step(folded, neutral(), world);
  step(full, neutral(), world);
  expect((velocity(full).z - velocity(folded).z) * hz).toBeGreaterThan(2);
  const inverted = initial(world, "flight");
  inverted.wing.p.z -= 2 * profile.line;
  inverted.supportAxis.z = -1;
  inverted.tension = 0;
  step(inverted, neutral(), world);
  expect(inverted.flow.frontal).toBe(0);
});

it.each([
  [98, 340, 0],
  [102, 348, 0.001],
])(
  "keeps the pilot clear of the wing and the cockpit continuous through slack inversion (%i ticks, interval %i)",
  (width, interval, weight) => {
    const s = initial(world, "flight"),
      keys = new Keys();
    let prior = harness(frame(s, world, neutral()));
    let closest = Infinity,
      largest = 0,
      loadAtContact = 0;
    for (let i = 0; i < 690; i++) {
      keys.held.clear();
      keys.held.add(
        i < width || (i >= interval && i < interval + width) ? "Space" : "KeyS",
      );
      const controls = { ...keys.read(), weight };
      step(s, controls, world);
      const next = harness(frame(s, world, controls));
      const gap = length(sub(s.wing.p, s.pilot.p));
      if (gap < closest) {
        closest = gap;
        loadAtContact = s.tension;
      }
      largest = Math.max(largest, prior.angleTo(next));
      prior = next;
    }
    expect(closest).toBeGreaterThan(2);
    expect(closest).toBeLessThan(2.5);
    expect(loadAtContact).toBe(0);
    expect(largest).toBeLessThan(6 * rad);
  },
);

it("aligns inverted terrain contacts with both rendered skins at altitude", () => {
  const { s } = trace("roll", [0, 192, 384, 576, 768], 98, 950);
  const rotation = attitude(frame(s, world, neutral()));
  const pose = wingPose(s);
  const points = pose.points();
  for (const j of [slices / 4, (3 * slices) / 4]) {
    const i = sections / 4;
    const node = foil((2 * i) / sections - 1, (2 * Math.PI * j) / slices);
    const p = deform(node, s.canopy.left, s.inflation.left, s.flow);
    const offset = new Vector3(p.x, p.y, p.z).applyQuaternion(rotation);
    const point = sub(points[1 + i * slices + j], pose.p);
    expect(point.x).toBeCloseTo(offset.x, 8);
    expect(point.y).toBeCloseTo(-offset.z, 8);
    expect(point.z).toBeCloseTo(offset.y, 8);
  }
});
