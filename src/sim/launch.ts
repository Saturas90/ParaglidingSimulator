import type { Terrain } from "./area";
import { profile, wingPose } from "./canopy";
import type { State } from "./flight";
import { dt, type Controls } from "./input";
import {
  add,
  clamp,
  dot,
  forward,
  scale,
  sub,
  unit,
  v,
  type Vec,
} from "./math";

// Ground coordinates for the same suspension as in flight. Aft and lean
// are angles from the vertical. A positive lean puts the wing on the right.
export function laidOut(p: Vec, heading: number, world: Terrain) {
  const wing = add(p, forward(heading), -5.3);
  wing.z = world.surface(wing.x, wing.y).height + 0.08;
  const normal = world.surface(p.x, p.y).normal;
  return {
    wing,
    axis: unit(sub(wing, p)),
    pitch: -Math.atan2(dot(normal, forward(heading)), normal.z),
    roll: Math.atan2(dot(normal, forward(heading + Math.PI / 2)), normal.z),
    launch: {
      turn: 0,
      turning: false,
      meanHeadwind: 0,
      aft: Math.atan2(5.3, wing.z - p.z),
      aftRate: 0,
      lean: 0,
      leanRate: 0,
      drape: 1,
      support: 0,
      balanced: false,
    },
  };
}

// The runner is supported by the terrain until
// the component of line pull lifting the pilot exceeds weight. Ground
// speeds are accelerations towards a pace, never a takeoff velocity.
export function groundStep(
  s: State,
  u: Controls,
  w: Terrain,
  wind: Vec,
  windBank: number,
) {
  const l = s.launch!;
  const { pilot, wing, canopy, inflation, heading } = s;
  const ahead = forward(heading),
    right = forward(heading + Math.PI / 2);
  const normal = w.surface(pilot.p.x, pilot.p.y).normal;
  const grade = dot(normal, ahead) / normal.z;
  const cross = dot(normal, right) / normal.z;
  const pull = clamp(u.risers ?? 0),
    run = clamp(u.run ?? 0),
    back = clamp(u.back ?? 0);
  // Only the harness turns. The brake handles stay connected to their
  // respective lines. Walking and weight shift follow the pilot's axes.
  if (u.turn && l.turn > 0) l.turning = true;
  if (l.turning) {
    l.turn = Math.max(0, l.turn - Math.PI * dt);
    if (l.turn < 1e-8) {
      l.turn = 0;
      l.turning = false;
    }
  }
  const headwind = -dot(wind, ahead);
  l.meanHeadwind += (headwind - l.meanHeadwind) * 1.15 * dt;
  const brake = (canopy.left + canopy.right) / 2;
  const raised =
    clamp((Math.min(inflation.left, inflation.right) - 0.25) / 0.63) *
    clamp((1 - l.drape) * 1.6);
  const along = Math.cos(l.turn),
    across = Math.sin(l.turn);
  const walk =
    l.turn > 0
      ? 2.8 * (run - back)
      : Math.max(
          2.8 * pull,
          Math.max(0, run - back) *
            (1.5 + raised * clamp(4.6 + 6.3 * grade, 0.5, 8)),
        ) -
        2.8 * Math.max(0, back - run);
  const lateral = 2.3 * clamp(u.sidestep ?? 0, -1, 1);
  const pace = along * walk - across * lateral;
  const step = across * walk + along * lateral;
  const move = (axis: Vec, target: number, effort: number) => {
    const speed = dot(pilot.velocity, axis);
    return speed + clamp(target - speed, -6 * dt, effort * dt);
  };
  const speed = move(ahead, pace * (1 - 0.6 * brake), 3.6 + clamp(grade) * 2);
  const sideways = move(right, step, 6);
  const horizontal = add(scale(ahead, speed), right, sideways);
  const next = add(pilot.p, horizontal, dt);
  const ground = w.surface(next.x, next.y);
  next.z = ground.height;
  const air = sub(horizontal, wind);
  const flow = Math.max(0, dot(air, ahead));
  const pressure = clamp((flow - 0.35) / 2);
  // Pulling opens the inlets. Once up, flow can keep them open as the
  // pilot releases the risers. A flat canopy cannot inflate from a run alone.
  const inlet = Math.max(pull, raised);
  for (const key of ["left", "right"] as const) {
    const vent = clamp((key === "left" ? -1 : 1) * (u.collapse ?? 0));
    const opening =
      pressure * inlet * (1 - vent) * (1 - clamp((canopy[key] - 0.4) * 1.8));
    const filling = inflation[key];
    inflation[key] = clamp(
      filling +
        dt *
          (2.35 * opening * (1 - filling) -
            (1.3 * (1 - opening) + 3.8 * vent) * filling),
    );
  }
  const full = Math.min(inflation.left, inflation.right);
  const drive = pressure * (inflation.left + inflation.right) * 0.5;
  const rest = laidOut(next, heading, w);
  const stop = rest.launch.aft;
  // A gust can surge even a fully inflated canopy past the vertical.
  // Brake or moving towards the wing counters the extra pull.
  const surge = 0.19 * (headwind - l.meanHeadwind);
  const demand =
    stop * (1 - drive) + drive * (0.78 * brake - 0.065 * pull - surge);
  l.aftRate += dt * (6.6 * (demand - l.aft) - 3.6 * l.aftRate);
  l.aft = clamp(l.aft + dt * l.aftRate, -0.45, stop);
  if (l.aft === stop) l.aftRate = Math.min(0, l.aftRate);
  // Stepping under the canopy moves the pilot relative to the wing.
  // Differential brake and an asymmetric deflation also change the roll.
  const steer = canopy.right - canopy.left + inflation.left - inflation.right;
  const lean =
    drive *
    (0.74 * steer +
      windBank +
      0.26 * canopy.weight * along -
      0.13 * dot(air, right) -
      0.06 * sideways);
  l.leanRate += dt * (6 * (lean - l.lean) - 3.3 * l.leanRate);
  l.lean = clamp(l.lean + dt * l.leanRate, -0.88, 0.88);
  s.runDistance += Math.hypot(speed, sideways) * dt;
  l.drape = clamp(1 - (stop - l.aft) / 0.88);
  const axis = add(
    add(
      v(0, 0, Math.cos(l.aft) * Math.cos(l.lean)),
      ahead,
      -Math.sin(l.aft) * Math.cos(l.lean),
    ),
    right,
    Math.sin(l.lean),
  );
  const slack =
    l.drape * (profile.line - Math.hypot(5.3, rest.wing.z - next.z));
  const center = add(next, axis, profile.line - Math.max(0, slack));
  center.z = Math.max(center.z, w.surface(center.x, center.y).height + 0.08);
  s.supportAxis = unit(sub(center, next));
  s.roll = Math.atan(cross) * l.drape + l.lean * (1 - l.drape);
  s.pitch =
    -Math.atan(grade) * l.drape + (1 - l.drape) * (0.06 * brake + 0.86 * l.aft);
  s.rollRate = l.leanRate * (1 - l.drape);
  s.pitchRate = 0.86 * l.aftRate * (1 - l.drape);
  s.flow.trimBrake = Math.min(canopy.left, canopy.right);
  const alignment = clamp(1 - (Math.hypot(l.aft, l.lean) / 0.56) ** 2);
  const loading = (s.load.pilot + s.load.equipment) / 85;
  l.support =
    ((flow / 7.25) ** 2 *
      full ** 2 *
      alignment *
      (1 - brake ** 2) *
      s.supportAxis.z) /
    loading;
  s.tension = l.support + drive * 0.16 * (1 - alignment);
  l.balanced = full > 0.9 && alignment > 0.75 && brake < 0.33;
  // Carry both actual velocities into flight, including the downhill
  // component. Integrate the first clearance before enabling swept landing.
  const slopeSpeed = (next.z - pilot.p.z) / dt;
  const clear = wind.z - profile.sink * Math.sqrt(loading) > slopeSpeed;
  const priorPilot = pilot.p,
    priorWing = wing.p;
  pilot.p = next;
  wing.p = center;
  if (
    l.turn === 0 &&
    l.support > 1 &&
    l.balanced &&
    clear &&
    !ground.water &&
    wingPose(s)
      .points()
      .every((p) => p.z > w.surface(p.x, p.y).height)
  ) {
    const rise = 9.81 * (l.support - 1) * dt ** 2;
    next.z += rise;
    center.z += rise;
    s.launch = null;
    s.takeoffTick = s.tick + 1;
  }
  pilot.velocity = scale(sub(next, priorPilot), 1 / dt);
  wing.velocity = scale(sub(center, priorWing), 1 / dt);
}
