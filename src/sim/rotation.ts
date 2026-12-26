import { profile, wings } from "./canopy";
import type { State } from "./flight";
import { established } from "./manoeuvres";
import { dt } from "./input";
import { add, clamp, dot, forward, mix, scale, sub, type Vec } from "./math";

// Reduced dynamic polar for the Lago profile. Spin and SAT moments are
// signed (positive to the right). Extra spiral loading is unsigned.
export function updateRotation(
  s: State,
  air: Vec,
  wingAir: Vec,
  speedFactor: number,
  loadingRate: number,
) {
  if (s.pilotHit || s.wingHit) return;
  const { canopy: c, flow } = s;
  const difference = c.right - c.left;
  const side = Math.sign(difference);
  const inside = Math.max(c.left, c.right);
  const outside = Math.min(c.left, c.right);
  const speed = profile.trim * speedFactor;
  const ahead = forward(s.heading);
  const along = dot(air, ahead);
  const yaw = s.yawRate * side;
  const area = Math.min(s.inflation.left, s.inflation.right);
  const grip =
    clamp((area - 0.55) / 0.35) * (1 - flow.separation - flow.parachutal);
  const loaded = clamp((s.tension - 0.35) / 0.55);
  // The inside half sees less incident flow as the glider turns.
  const local = (dot(wingAir, ahead) - (yaw * profile.span) / 4) / speed;
  // Full travel stalls the inside half at a higher speed. The fast air in
  // an established spiral keeps it attached.
  const deep = clamp((inside - 0.9) / 0.08);
  const slow =
    clamp((0.86 + 0.18 * deep - along / speed) / 0.12) *
    clamp((0.84 + 0.18 * deep - local) / 0.14);
  const asymmetric =
    clamp((inside - 0.83) / 0.13) * clamp((Math.abs(difference) - 0.12) / 0.12);
  const spinDrive =
    asymmetric *
    grip *
    (1 - Math.abs(flow.sat)) *
    slow *
    Math.max(
      loaded * Math.max(clamp((outside - 0.25) / 0.2), deep),
      clamp(side * flow.spin * 3),
    );
  flow.spin += (side * spinDrive - flow.spin) * dt * 3;
  if (!spinDrive && Math.abs(flow.spin) < 1e-6) flow.spin = 0;

  // Tightening the turn while already banked and loaded supplies angular
  // momentum. Once rotating, continued pressure can sustain it at low speed.
  const entry =
    clamp((yaw - 0.7) / 0.3) *
    clamp((s.tension - 1.1) / 0.4) *
    clamp((side * s.roll - 0.52) / 0.2) *
    clamp((along / speed - 0.85) / 0.15) *
    clamp((loadingRate - 0.05) / 0.2) *
    // Once the spiral has settled, more inside brake only tightens it.
    clamp((0.7 - flow.spiral) / 0.15);
  const sustain =
    clamp((side * flow.sat - 0.08) * 3) * clamp((yaw - 0.5) / 0.5) * loaded;
  const drive =
    grip *
    (1 - Math.abs(flow.spin)) *
    clamp((Math.abs(difference) - 0.82) / 0.1) *
    clamp((c.weight * side - 0.25) / 0.5) *
    Math.max(entry, sustain);
  flow.sat += (side * drive - flow.sat) * dt * 3;
  if (!drive && Math.abs(flow.sat) < 1e-6) flow.sat = 0;

  // A held, moderate to strong one-sided pull tightens over one or two
  // turns. How far depends on the difference between the two brakes. Once
  // rotating, the spiral carries on: the inside brake holds it and outside
  // brake makes it shallower, until there is too little left of it. A wing
  // of a higher class stays in a deep one until the pilot steers against it.
  const type = wings[s.wingClass];
  const way = Math.sign(s.yawRate);
  const pull = way * difference + 0.08 * way * c.weight;
  const inner = way > 0 ? c.right : c.left;
  const outer =
    (way > 0 ? c.left : c.right) + 0.2 * Math.max(0, -way * c.weight);
  // Radians turned one way, up to four. A continued turn keeps them, turning
  // back removes them three times as fast and flying straight lets them fade.
  const back = s.yawRate * flow.turned < 0 ? 3 : 1;
  const straight = 1 - clamp(Math.abs(s.yawRate) / 0.3);
  flow.turned += (back * s.yawRate - 0.3 * straight * flow.turned) * dt;
  flow.turned = Math.max(-4, Math.min(4, flow.turned));
  if (Math.abs(flow.turned) < 1e-6) flow.turned = 0;
  const running = established(s);
  const build =
    0.75 * clamp((pull - 0.45) / 0.22) + 0.25 * clamp((pull - 0.68) / 0.2);
  const carry =
    running *
    clamp(
      0.75 * clamp((inner - 0.1) / 0.5) +
        0.25 * clamp((inner - 0.68) / 0.2) -
        0.9 * outer,
    );
  const stay =
    Math.min(type.stay, flow.spiral) *
    clamp((flow.spiral - 0.4) / 0.1) *
    (1 - clamp((outer - 0.03) / 0.32));
  const spiral =
    Math.max(type.spiral * Math.max(build, carry), stay) *
    grip *
    (1 - Math.abs(flow.spin)) *
    (1 - Math.abs(flow.sat)) *
    clamp((Math.abs(s.yawRate) - 0.18) / 0.25) *
    clamp((along / speed - 0.8 + 0.25 * running) / 0.15);
  // Eased off gradually it runs out slowly. Let go at once, or steered
  // against, the wing rolls out fast and keeps its speed.
  const abrupt = clamp((flow.spiral - spiral - profile.ease) / 0.3);
  const fall = 1.1 + (0.12 + profile.snap * abrupt - 1.1) * running;
  flow.spiral +=
    (spiral - flow.spiral) *
    dt *
    (spiral > flow.spiral
      ? 0.3
      : fall + 2 * (Math.abs(flow.sat) + Math.abs(flow.spin)));
  // Its speed outlasts the bank when the pilot leaves it too quickly.
  flow.momentum = Math.max(
    flow.spiral,
    flow.momentum * (1 - profile.fade * dt),
  );
  if (flow.momentum < 1e-6) flow.momentum = 0;
  if (!spiral && flow.spiral < 1e-6) flow.spiral = 0;
}

// In a spin the stalled half supplies drag and little forward drive.
// In a SAT the canopy can still fly forward while the pilot moves
// backwards. Resolve drag on the wing and side force on the combined
// mass. Neither the axis of rotation nor either orbit is prescribed.
export function rotationForce(
  s: State,
  lift: Vec,
  air: Vec,
  wingAir: Vec,
  gravity: number,
  speedFactor: number,
) {
  const { spin, sat } = s.flow;
  if (!spin && !sat) return lift;
  const ahead = forward(s.heading),
    right = forward(s.heading + Math.PI / 2);
  const lateral = dot(air, right);
  const slow = add(scale(air, -1.6), ahead, 1.8 * speedFactor);
  slow.z = gravity + (-6.2 * speedFactor - air.z) * 1.6;
  const wingSpeed = dot(wingAir, ahead);
  const rotating = add(
    scale(ahead, (0.43 * profile.trim * speedFactor - wingSpeed) * 0.9),
    right,
    -9 * sat - 1.8 * lateral,
  );
  rotating.z = gravity + (-3.9 * speedFactor - air.z) * 2;
  return mix(mix(lift, slow, Math.abs(spin)), rotating, Math.abs(sat));
}

// Instrument readings use observed air-relative motion. Pressure alone
// cannot identify a completed transition or a rotation about a shared axis.
export function readRotation(s: State, wind: Vec) {
  const { spin, sat, spiral } = s.flow;
  if (s.pilotHit || s.wingHit || s.tension <= 0 || Math.abs(s.yawRate) < 0.8)
    return null;
  const ahead = forward(s.heading);
  const pilot = sub(s.pilot.velocity, wind),
    wing = sub(s.wing.velocity, wind);
  const pilotForward = dot(pilot, ahead),
    wingForward = dot(wing, ahead);
  const rate = s.yawRate;
  const horizontalDot = pilot.x * wing.x + pilot.y * wing.y;
  const product = Math.hypot(pilot.x, pilot.y) * Math.hypot(wing.x, wing.y);
  if (
    sat * rate > 1 &&
    pilotForward < -1 &&
    wingForward > 1 &&
    horizontalDot < -0.8 * product
  )
    return { mode: "sat", rate, pilotForward, wingForward } as const;
  if (
    spin * rate > 1 &&
    Math.abs(wingForward) < (Math.abs(rate) * profile.span) / 4
  )
    return { mode: "spin", rate } as const;
  if (
    spiral > 0.3 &&
    s.roll * rate > 0 &&
    pilotForward > profile.trim &&
    wingForward > 0 &&
    pilot.z < -3
  )
    return { mode: "spiral", rate } as const;
  return null;
}
