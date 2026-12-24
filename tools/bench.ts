import assert from "node:assert/strict";
import { cpus } from "node:os";
import { area } from "./areas";
import { initial, step } from "../src/sim/flight";
import { neutral, hz } from "../src/sim/input";
import { length, rad, sub } from "../src/sim/math";
import { score } from "../src/sim/score";
import { Flight, KeyboardFlight } from "../src/sim/session";
const world = await area("monte-baldo");
console.log(process.version, process.platform, process.arch, cpus()[0].model);
console.log("launch", world.surface(...world.area.scenarios.flight.at));
const setup = () => {
  const s = initial(world, "flight");
  for (let i = 0; i < 200 * hz; i++) step(s, neutral(), world);
  return s;
};
for (const [left, right] of [
  [0, 0],
  [0.4, 0.4],
  [0, 0.35],
]) {
  const s = setup();
  const sums = [0, 0, 0];
  for (let i = 0; i < 30 * hz; i++) {
    const k = Math.min(1, Math.max(0, i / hz - 1));
    step(s, { left: left * k, right: right * k, weight: 0 }, world);
    if (i >= 25 * hz) {
      const u = s.pilot.velocity;
      sums[0] += Math.hypot(u.x, u.y);
      sums[1] -= u.z;
      sums[2] += s.yawRate / rad;
    }
  }
  console.log(
    "comparison",
    left,
    right,
    sums.map((x) => x / (5 * hz)),
    sums[0] / sums[1],
  );
}
for (const duration of [1, 6]) {
  const s = setup();
  const start = s.pilot.p;
  for (let i = 0; i < 12 * hz; i++) {
    step(
      s,
      i < duration * hz ? { left: 0, right: 1, weight: 0.7 } : neutral(),
      world,
    );
    if ([1, 3, 6, 7, 12].includes(s.tick / hz - 200))
      console.log(
        "hold",
        duration,
        "s @",
        s.tick / hz - 200,
        "bank / air / sink / loss / horizontal offset",
        [
          s.roll / rad,
          Math.hypot(s.pilot.velocity.x, s.pilot.velocity.y),
          -s.pilot.velocity.z,
          start.z - s.pilot.p.z,
          length({ ...sub(s.wing.p, s.pilot.p), z: 0 }),
        ].map((n) => n.toFixed(2)),
      );
  }
}
for (const [flare, pull] of [
  [100, 0],
  [18, 1],
  [20, 1],
  [21, 1],
  [22, 1],
  [20, 0.771],
]) {
  const s = initial(world, "approach");
  while (!s.finished && s.tick < 60 * hz)
    step(
      s,
      s.tick < hz * flare ? neutral() : { left: pull, right: pull, weight: 0 },
      world,
    );
  console.log(
    "approach",
    flare,
    pull,
    s.tick / hz,
    s.pilotHit,
    s.wingHit?.tick,
  );
}
const times: number[] = [];
const state = setup();
for (let i = 0; i < 60000; i++) {
  const u = { left: 0, right: i % 1200 < 600 ? 0.25 : 0, weight: 0 };
  const start = performance.now();
  step(state, u, world);
  if (i >= 5000) times.push((performance.now() - start) * 1000);
  if (state.finished) throw Error("benchmark stopped");
}
times.sort((a, b) => a - b);
console.log("microseconds median / p95", times[27500], times[52250]);

function checkLanding(
  scenario: "flight" | "launch",
  keyEvents: readonly (readonly [number, string, boolean])[],
) {
  const flight = new Flight(world, scenario);
  const keyboard = new KeyboardFlight(flight, 0);
  console.log("keyboard flight start (m, rad)", {
    area: flight.state.area,
    model: flight.state.model,
    scenario: flight.state.scenario,
    position: flight.state.pilot.p,
    heading: flight.state.heading,
  });
  for (const [ms, code, down] of keyEvents) {
    keyboard.input(ms, code, down);
    console.log("keyboard event", { ms, tick: flight.state.tick, code, down });
  }
  keyboard.advanceTo(700_000);
  const { pilotHit, wingHit, finished, outside, tick } = flight.state;
  assert(
    finished && !outside && pilotHit && wingHit,
    "Keyboard flight did not finish with both contacts",
  );
  assert(pilotHit.tick < wingHit.tick, "Pilot must touch down before the wing");
  assert.deepStrictEqual(flight.events, [pilotHit, wingHit]);
  const landing = score(pilotHit, world.area.task.polygon);
  console.log("keyboard pilot contact (m, m/s, rad)", {
    ...pilotHit,
    seconds: pilotHit.tick / hz,
  });
  console.log("keyboard landing", {
    takeoffTick: flight.state.takeoffTick,
    result: landing.result,
    targetOffsetM: landing.offset,
    wingContactTick: wingHit.tick,
    endTick: tick,
    endSeconds: tick / hz,
  });
  assert.equal(landing.result, "landed");

  const replay = new Flight(world, scenario);
  replay.advance(flight.inputs.length / hz, 1, (i) => flight.inputs[i]);
  assert.deepStrictEqual(replay.events, flight.events);
  assert.deepStrictEqual(replay.state, flight.state);
  console.log("keyboard replay matched contacts and final state", {
    recordedControlTicks: flight.inputs.length,
  });
}

checkLanding("flight", [
  [386_100, "KeyD", true],
  [386_100, "KeyE", true],
  [495_042, "KeyD", false],
  [495_042, "KeyE", false],
  [495_042, "Digit3", true],
  [496_042, "Digit3", false],
  [521_042, "Space", true],
  [521_692, "Space", false],
]);
// A second independent recording from a standing start. No position
// feedback, preset altitude, or changes to the target or landing rules.
checkLanding("launch", [
  [0, "KeyW", true],
  [4_000, "ArrowUp", true],
  [4_000, "KeyW", false],
  [7_000, "ArrowUp", false],
  [385_717, "KeyD", true],
  [385_717, "KeyE", true],
  [494_659, "KeyD", false],
  [494_659, "KeyE", false],
  [494_659, "Digit3", true],
  [495_659, "Digit3", false],
  [520_659, "Space", true],
  [521_309, "Space", false],
]);
