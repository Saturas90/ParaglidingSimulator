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
  type Wing,
} from "../src/sim/canopy";
import { initial, step, type State } from "../src/sim/flight";
import { hz, Keys, neutral } from "../src/sim/input";
import {
  add,
  clamp,
  dot,
  forward,
  length,
  mix,
  rad,
  scale,
  sub,
  unit,
  v,
} from "../src/sim/math";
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

const swing = (s: State) => {
  const line = sub(s.wing.p, s.pilot.p);
  const angle = (heading: number) =>
    Math.atan2(dot(line, forward(heading)), line.z) / rad;
  return { pitch: angle(s.heading), roll: angle(s.heading + Math.PI / 2) };
};
const high = (wing?: Wing) => {
  const s = initial(world, "flight", undefined, undefined, wing);
  s.pilot.p.z += 3000;
  s.wing.p.z += 3000;
  return s;
};
// Brakes travel at the speed of the keys, whoever decides when to pull.
function hands() {
  const u = neutral();
  const move = (x: number, target: number, rate: number) =>
    x + clamp(target - x, -rate / hz, rate / hz);
  return (left: number, right: number, weight = 0) => {
    u.left = move(u.left, left, 1.15);
    u.right = move(u.right, right, 1.15);
    u.weight = move(u.weight, weight, 2);
    return u;
  };
}

// The pilot pulls both brakes as the wing swings back through the vertical
// and opens them where it is furthest behind.
function pump(timing: "good" | "single" | number, wing?: Wing) {
  const s = high(wing),
    pull = hands();
  const peaks: number[] = [];
  let on = true,
    start = 0,
    before = 0,
    rising = false;
  for (let i = 0; i < 30 * hz; i++) {
    const { pitch } = swing(s);
    const forwards = pitch > before;
    if (rising && !forwards && before > 1) peaks.push(before);
    rising = forwards;
    if (timing === "good") {
      if (on && forwards && pitch < -1 && i - start > 20) on = false;
      else if (!on && before >= 0 && pitch < 0) {
        on = true;
        start = i;
      }
    } else on = (timing === "single" ? i : i % timing) < 80;
    before = pitch;
    step(s, pull(on ? 0.7 : 0, on ? 0.7 : 0), world);
  }
  return peaks;
}

it("builds a pitch swing slowly over many well timed pulls, while a single or mistimed pull stays small", () => {
  const good = pump("good");
  expect(good[0]).toBeLessThan(30);
  for (let i = 1; i < 5; i++) expect(good[i]).toBeGreaterThan(good[i - 1]);
  expect(good[5]).toBeGreaterThan(good[0] + 7);
  expect(Math.max(...good)).toBeLessThan(60);
  const single = pump("single");
  expect(single[0]).toBeLessThan(20);
  expect(single[1]).toBeLessThan(single[0]);
  expect(Math.max(...single.slice(3), 0)).toBeLessThan(6);
  expect(Math.max(...pump(480))).toBeLessThan(good[5] - 10);
  // Livelier classes keep more of the energy in the swing.
  const last = (["A", "B", "C", "D"] as const).map((w) => pump("good", w)[5]);
  expect(last).toEqual([...last].sort((a, b) => a - b));
  expect(last[3]).toBeGreaterThan(last[0] + 15);
});

it("stops a pitch swing with one short, firm pull on both brakes as the wing surges ahead", () => {
  const next = (wing: Wing, hold: number, delay = 0) => {
    const s = high(wing),
      pull = hands();
    s.supportAxis = add(scale(forward(s.heading), -0.55), v(0, 0, 1), 0.835);
    s.wing.p = add(s.pilot.p, unit(s.supportAxis), 6.5);
    const peaks: number[] = [];
    let start = Infinity,
      before = swing(s).pitch,
      direction = 1;
    for (let i = 0; i < 8 * hz; i++) {
      const on = i >= start && i < start + hold * hz;
      step(s, pull(on ? 1 : 0, on ? 1 : 0), world);
      const { pitch } = swing(s);
      if (start === Infinity && before < 0 && pitch >= 0)
        start = i + delay * hz;
      if (direction * (pitch - before) < 0) {
        peaks.push(Math.abs(before));
        direction = -direction;
      }
      before = pitch;
    }
    return peaks;
  };
  for (const wing of ["A", "B", "C", "D"] as const) {
    const free = next(wing, 0),
      caught = next(wing, 0.35),
      late = next(wing, 0.35, 0.15);
    expect(caught[0]).toBeLessThan(free[0] * 0.65);
    expect(late[0]).toBeLessThan(free[0] * 0.95);
    // The swing ends there instead of coming back.
    expect(Math.max(...caught.slice(1), 0)).toBeLessThan(8);
  }
});

it("lets no swing linger while the brakes stay pulled", () => {
  // Class B keeps the brakes where the pilot leaves them.
  for (const brake of [0.1, 0.2, 0.3, 0.7])
    for (const [axis, angle, seconds] of [
      ["pitch", -0.5, 3],
      ["pitch", 0.5, 3],
      ["roll", 0.6, brake < 0.35 ? 6.5 : 11],
    ] as const) {
      const s = high(),
        input = { ...neutral(), left: brake, right: brake };
      for (let i = 0; i < 4 * hz; i++) step(s, input, world);
      const side = forward(s.heading + (axis === "roll" ? Math.PI / 2 : 0));
      s.supportAxis = add(
        scale(side, Math.sin(angle)),
        v(0, 0, 1),
        Math.cos(angle),
      );
      s.wing.p = add(s.pilot.p, s.supportAxis, 6.5);
      s.wing.velocity = s.pilot.velocity;
      let last = 0;
      for (let i = 0; i < 15 * hz; i++) {
        step(s, input, world);
        if (Math.abs(swing(s)[axis]) > 5) last = i / hz;
      }
      expect(last).toBeLessThan(seconds);
    }
});

it("settles a swing to one side within a few seconds once the brakes are open", () => {
  for (const [wing, seconds] of [
    ["A", 3],
    ["B", 4],
    ["C", 5],
    ["D", 5.5],
  ] as const) {
    const s = high(wing),
      right = forward(s.heading + Math.PI / 2);
    s.supportAxis = add(scale(right, Math.sin(0.7)), v(0, 0, 1), Math.cos(0.7));
    s.wing.p = add(s.pilot.p, s.supportAxis, 6.5);
    let last = 0;
    for (let i = 0; i < 15 * hz; i++) {
      step(s, neutral(), world);
      if (Math.abs(swing(s).roll) > 5) last = i / hz;
    }
    expect(last).toBeLessThan(seconds);
  }
});

// Steer to the other side whenever the wing starts to swing back.
function wingover(brake: number, weight: number, outer: number, turns = 9) {
  const s = high(),
    pull = hands();
  const peaks: number[] = [];
  let side = 1,
    before = 0,
    changed = 0,
    pitch = 0,
    fill = 1;
  const course: number[] = [];
  for (let i = 0; i < 40 * hz && peaks.length < turns; i++) {
    const a = swing(s);
    if (
      i > 60 &&
      i - changed > 40 &&
      side * a.roll > 1 &&
      side * (a.roll - before) < 0
    ) {
      peaks.push(Math.abs(before));
      // The first swing sets the line that the others should keep.
      if (peaks.length > 1) course.push(s.heading / rad);
      side = -side;
      changed = i;
    }
    before = a.roll;
    pitch = Math.max(pitch, Math.abs(a.pitch));
    fill = Math.min(fill, s.inflation.left, s.inflation.right);
    // The upper side is opposite the lean of the wing.
    const high = Math.abs(a.roll) > 25 ? outer : 0;
    const left = Math.max(side < 0 ? brake : 0, a.roll > 0 ? high : 0);
    const right = Math.max(side > 0 ? brake : 0, a.roll < 0 ? high : 0);
    step(s, pull(left, right, side * weight), world);
  }
  const drift = Math.max(...course) - Math.min(...course);
  return { peaks, pitch, drift, fill };
}

it("keeps the flight line in a moderate roll and turns larger swings into a combined roll and pitch", () => {
  const gentle = wingover(0.25, 0.5, 0);
  expect(Math.max(...gentle.peaks)).toBeGreaterThan(8);
  expect(Math.max(...gentle.peaks)).toBeLessThan(25);
  expect(gentle.drift).toBeLessThan(5);
  expect(gentle.pitch).toBeLessThan(15);
  expect(gentle.fill).toBe(1);
  // The same rhythm with more input builds up over several swings.
  const medium = wingover(0.5, 1, 0);
  for (let i = 3; i < 7; i++)
    expect(medium.peaks[i]).toBeGreaterThan(medium.peaks[i - 1] + 1);
  expect(medium.pitch).toBeLessThan(35);
  // Large swings run into the pitch axis. Without outside brake the upper
  // side unloads and folds.
  const held = wingover(0.8, 1, 0.3),
    open = wingover(0.8, 1, 0);
  expect(held.pitch).toBeGreaterThan(35);
  expect(Math.max(...held.peaks)).toBeGreaterThan(50);
  expect(open.fill).toBeLessThan(0.85);
  expect(held.fill).toBeGreaterThan(open.fill + 0.1);
});

it.each(["A", "B", "C", "D"] as const)(
  "lets every swing of class %s die out with the brakes open",
  (wing) => {
    const s = high(wing),
      keys = new Keys();
    keys.held = new Set(["KeyD", "KeyE"]);
    for (let i = 0; i < 48 * hz; i++) {
      if (i === 0.7 * hz) keys.held = new Set(["KeyE"]);
      if (i === 1.3 * hz) keys.held = new Set(["KeyS"]);
      step(s, keys.read(), world);
    }
    expect(Math.abs(swing(s).roll)).toBeLessThan(4);
    expect(Math.abs(swing(s).pitch)).toBeLessThan(4);
    expect(Math.abs(s.yawRate)).toBeLessThan(0.03);
  },
);

it.each(["A", "B", "C", "D"] as const)(
  "lets a large disturbance of class %s die out",
  (wing) => {
    for (const lean of [0.5, 0.9, 1.3]) {
      const s = high(wing),
        right = forward(s.heading + Math.PI / 2);
      s.supportAxis = add(
        scale(right, Math.sin(lean)),
        v(0, 0, 1),
        Math.cos(lean),
      );
      s.wing.p = add(s.pilot.p, s.supportAxis, 6.5);
      s.yawRate = 0.6;
      for (let i = 0; i < 40 * hz; i++) step(s, neutral(), world);
      expect(Math.abs(swing(s).roll)).toBeLessThan(2);
      expect(Math.abs(s.yawRate)).toBeLessThan(0.03);
    }
  },
);

it.each([
  ["B", 0.6],
  ["C", 0.5],
  ["D", 0.4],
] as const)(
  "builds a wingover on class %s from the documented short key presses",
  (wing, hold) => {
    const s = high(wing),
      keys = new Keys();
    let side = 1,
      since = 0,
      prior = 0,
      peak = 0,
      spin = 0;
    for (let i = 0; i < 16 * hz; i++) {
      const { roll } = swing(s);
      if (i - since > 60 && side * roll > 1 && side * (roll - prior) < 0) {
        side = -side;
        since = i;
      }
      prior = roll;
      const pull = i - since < hold * hz;
      keys.held = new Set(
        side > 0
          ? pull
            ? ["KeyD", "Digit1", "KeyE"]
            : ["Digit1", "KeyE"]
          : pull
            ? ["KeyA", "Digit3", "KeyQ"]
            : ["Digit3", "KeyQ"],
      );
      step(s, keys.read(), world);
      peak = Math.max(peak, Math.abs(roll));
      spin = Math.max(spin, Math.abs(s.flow.spin));
    }
    expect(peak).toBeGreaterThan(55);
    expect(spin).toBeLessThan(0.1);
  },
);

it("folds the unloaded upper side high in a wingover unless the pilot holds some outside brake", () => {
  const lean = (brake: number) => {
    const s = high();
    const side = forward(s.heading + Math.PI / 2);
    const least = { left: 1, right: 1 };
    // The wing leans right, so its left half is the upper, outer one.
    s.supportAxis = unit(add(scale(side, 2.5), v(0, 0, 1)));
    s.wing.p = add(s.pilot.p, s.supportAxis, profile.line);
    s.canopy.left = brake;
    s.tension = 0;
    s.wing.velocity = add(s.wing.velocity, s.supportAxis, -3);
    for (let i = 0; i < 1.2 * hz; i++) {
      step(s, { ...neutral(), left: brake }, world);
      least.left = Math.min(least.left, s.inflation.left);
      least.right = Math.min(least.right, s.inflation.right);
    }
    return least;
  };
  expect(lean(0).left).toBeLessThan(0.6);
  expect(lean(0).right).toBe(1);
  expect(lean(0.35).left).toBe(1);
});

// A pilot thrown above the wing, with slack lines and the wing in front.
function thrown(angle: number, closing: number, fall: number) {
  const s = high(),
    ahead = forward(s.heading);
  const at = (deg: number) =>
    add(scale(ahead, Math.sin(deg * rad)), v(0, 0, 1), Math.cos(deg * rad));
  s.supportAxis = at(angle);
  s.wing.p = add(s.pilot.p, s.supportAxis, profile.line);
  s.tension = 0;
  const common = add(scale(ahead, 8), v(0, 0, -fall));
  const f = profile.wingFraction;
  s.pilot.velocity = add(common, s.supportAxis, closing * f);
  s.wing.velocity = add(
    add(common, s.supportAxis, closing * (f - 1)),
    at(angle + 90),
    6,
  );
  return s;
}

it("vents an unloaded, surging nose, loses support and refills once the lines are taut", () => {
  const s = thrown(95, 0, 0);
  let folded: State | undefined;
  let fill = 1,
    sink = 0;
  for (let i = 0; i < 12 * hz; i++) {
    step(s, neutral(), world);
    fill = Math.min(fill, s.inflation.left, s.inflation.right);
    sink = Math.max(sink, -velocity(s).z);
    if (!folded && s.tension > 0.6 && s.inflation.left < 0.5)
      folded = snapshot(s);
  }
  expect(fill).toBeLessThan(0.3);
  expect(sink).toBeGreaterThan(4);
  expect(s.inflation.left).toBeGreaterThan(0.99);
  expect(s.inflation.right).toBeGreaterThan(0.99);
  // Isolate the force deficit from the energy already lost in the swing.
  const full = restore(world, folded!);
  full.inflation = { left: 1, right: 1 };
  full.flow.frontal = 0;
  step(folded!, neutral(), world);
  step(full, neutral(), world);
  expect((velocity(full).z - velocity(folded!).z) * hz).toBeGreaterThan(2);
  const inverted = high();
  inverted.wing.p.z -= 2 * profile.line;
  inverted.supportAxis.z = -1;
  inverted.tension = 0;
  step(inverted, neutral(), world);
  expect(inverted.flow.frontal).toBe(0);
});

it.each([0, 0.001])(
  "keeps the pilot clear of the wing and the cockpit continuous through slack inversion (weight %f)",
  (weight) => {
    const s = thrown(125, 12, 0);
    let prior = harness(frame(s, world, neutral()));
    let closest = Infinity,
      largest = 0,
      loadAtContact = 0;
    for (let i = 0; i < 6 * hz; i++) {
      const controls = { ...neutral(), weight };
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
