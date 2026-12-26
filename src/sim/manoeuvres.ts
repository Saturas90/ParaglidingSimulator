import { profile, wings } from "./canopy";
import { effectiveArea } from "./collapse";
import type { State } from "./flight";
import { dt } from "./input";
import { add, clamp, dot, forward, mix, scale, sub, v, type Vec } from "./math";

export const initialFlow = () => ({
  trimBrake: 0,
  transfer: 0,
  parachutal: 0,
  separation: 0,
  frontal: 0,
  spiral: 0,
  momentum: 0,
  turned: 0,
  spin: 0,
  sat: 0,
});

// Reduced unsteady aerodynamics for the Lago profile. The steady polar
// cannot describe a change of loading faster than the wing can settle.
// A spiral has turned the same way for some time. Swings to alternating
// sides in a wingover never add up to one.
export const established = ({ flow, wingClass }: State) =>
  clamp((flow.momentum / wings[wingClass].spiral - 0.3) / 0.1) *
  clamp(Math.abs(flow.turned) - 2.5);

export function updateFlow(s: State, wind: Vec, speedFactor: number) {
  const { canopy: c, flow } = s;
  const common = Math.min(
    c.left * effectiveArea(s.inflation.left),
    c.right * effectiveArea(s.inflation.right),
  );
  const trimSpeed = profile.trim * speedFactor;
  const air = sub(
    mix(s.pilot.velocity, s.wing.velocity, profile.wingFraction),
    wind,
  );
  const along = dot(air, forward(s.heading)) / trimSpeed;
  const line = s.supportAxis;
  const wingAir = sub(s.wing.velocity, wind);
  // After first contact ground drag and fabric settling take over.
  if (s.pilotHit || s.wingHit)
    return { surge: 0, cross: 0, air, line, wingAir };
  // Air striking the upper surface of a surging, unloaded nose can
  // fold the leading edge. Positive inlet pressure can open it again.
  const exposure = clamp((dot(line, forward(s.heading)) - 0.55) / 0.35);
  const adverse = clamp((dot(wingAir, line) / trimSpeed - 0.2) / 0.6);
  const unload = clamp(1 - s.tension / 0.3);
  const opening =
    clamp(dot(wingAir, forward(s.heading)) / trimSpeed) *
    clamp(s.tension) *
    (1 - common);
  flow.frontal = clamp(
    flow.frontal +
      dt *
        (8 * exposure * adverse * unload * (1 - flow.frontal) -
          1.65 * opening * flow.frontal),
  );
  flow.trimBrake += (common - flow.trimBrake) * dt;
  // Rotating at speed, a wing answers the outside brake with less bank
  // before it can swing over to the other side.
  const calm = 1 - established(s);
  const surge =
    (common - flow.trimBrake) *
    calm *
    Math.min(s.inflation.left, s.inflation.right) ** 2;
  const steer = c.right - c.left;
  // The braked side can change before the banked wing has rolled level.
  const cross = clamp(-steer * s.roll * 4) * calm;
  const changing = clamp(Math.max(Math.abs(surge) * 5, cross));
  flow.transfer +=
    (changing - flow.transfer) * dt * (changing > flow.transfer ? 9 : 0.26);

  // Slow, symmetric flight can lose forward drive while the loaded
  // canopy stays open. Once descending nearly vertically, less brake
  // can sustain that flow than was needed to enter it.
  const horizontal = Math.hypot(air.x, air.y) / trimSpeed;
  const entry =
    clamp((common - 0.79) / 0.04) * clamp((0.76 - horizontal) / 0.12);
  const sustain =
    clamp((common - 0.48) / 0.12) *
    clamp((0.36 - horizontal) / 0.2) *
    clamp((-air.z / trimSpeed - 0.25) / 0.15);
  const open =
    clamp((Math.min(s.inflation.left, s.inflation.right) - 0.8) / 0.15) *
    clamp((line.z - 0.65) / 0.25) *
    clamp((s.tension - 0.2) / 0.35) *
    clamp((0.16 - Math.abs(steer)) / 0.1) *
    clamp((0.6 - Math.abs(s.yawRate)) / 0.4);
  const descent = open * Math.max(entry, sustain);
  // The full stall removes support even from a parachuting wing.
  // Exchange fractions continuously so increasing the pull cannot
  // briefly reinstate normal lift between the two states.
  const detached = clamp((common - 0.9) / 0.05) * clamp((0.88 - along) / 0.22);
  const inflow = clamp(Math.max(along, -air.z / trimSpeed) * 2);
  const reattach = clamp((0.95 - common) / 0.28) * inflow;
  const full = 2.8 * detached;
  const returning = 1.8 * reattach * flow.separation;
  const attached = 1 - flow.separation - flow.parachutal;
  flow.separation = clamp(
    flow.separation + dt * (full * (1 - flow.separation) - returning),
  );
  flow.parachutal = clamp(
    flow.parachutal +
      dt *
        (descent * (1.7 * attached + returning) -
          (full + 1.8 * (1 - descent)) * flow.parachutal),
    0,
    1 - flow.separation,
  );
  if (!descent && flow.parachutal < 1e-6) flow.parachutal = 0;
  return { surge, cross, air, line, wingAir };
}

// Force per total mass, applied to the wing. Direction changes and
// tension are resolved by the two moving bodies, never by setting angles.
export function manoeuvreForce(
  s: State,
  lift: Vec,
  relative: ReturnType<typeof updateFlow>,
  gravity: number,
) {
  const { transfer, separation, parachutal } = s.flow;
  if (!transfer && !separation && !parachutal) return lift;
  const { air, surge, cross, line } = relative;
  const right = forward(s.heading + Math.PI / 2);
  const ahead = forward(s.heading);
  const authority =
    clamp(Math.hypot(air.x, air.y) / profile.trim, 0, 1.25) *
    Math.min(s.inflation.left, s.inflation.right);
  const sweep = dot(sub(s.wing.velocity, s.pilot.velocity), ahead);
  const drag =
    -(3 + 5 * clamp(Math.abs(sweep) / profile.trim)) * surge * authority;
  const side = 9 * cross * (s.canopy.right - s.canopy.left) * authority;
  const turn = dot(lift, right);
  const tilt = 0.34 * transfer;
  const result = add(
    add(add(lift, ahead, drag), right, side - 0.72 * transfer * turn),
    line,
    tilt * gravity,
  );
  result.z -= tilt * gravity + 0.22 * (Math.abs(side) + Math.abs(drag));
  const stalled = add(scale(air, -0.95), v(0, 0, 0.1 * gravity));
  if (!parachutal) return mix(result, stalled, separation);
  // Nearly vertical airflow acts on the broad, open wing. Quadratic
  // vertical drag balances weight at 5.4 m/s for the 85 kg game profile.
  const mass = s.load.pilot + s.load.equipment;
  const dragWing = scale(air, -1.35);
  dragWing.z = -(gravity * 85 * air.z * Math.abs(air.z)) / (mass * 5.4 ** 2);
  return add(
    add(scale(result, 1 - separation - parachutal), stalled, separation),
    dragWing,
    parachutal,
  );
}

// Indicate an established descent only when the observed motion agrees.
// Wind can carry a parachuting wing across the ground at considerable speed.
export function readParachutal(s: State, wind: Vec) {
  if (
    s.pilotHit ||
    s.wingHit ||
    s.flow.parachutal < 0.5 ||
    s.flow.frontal > 0.1 ||
    Math.min(s.inflation.left, s.inflation.right) < 0.9 ||
    s.tension < 0.4 ||
    s.supportAxis.z < 0.9 ||
    Math.abs(s.yawRate) > 0.2
  )
    return null;
  // The pilot still swings under the canopy. Detect descent from their
  // combined motion to avoid flashing the label on each pendulum pass.
  const air = sub(
    mix(s.pilot.velocity, s.wing.velocity, profile.wingFraction),
    wind,
  );
  if (Math.hypot(air.x, air.y) >= 0.6 || air.z >= -3.5) return null;
  const pilot = sub(s.pilot.velocity, wind);
  return { horizontal: Math.hypot(pilot.x, pilot.y), sink: -pilot.z };
}
