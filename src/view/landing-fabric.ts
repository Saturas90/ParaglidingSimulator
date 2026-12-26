import { MathUtils, type Vector3 } from "three";
import { foil, scaleWing } from "../sim/canopy";
import type { Frame } from "../sim/session";
import { foldedThickness } from "./canopy-cloth";

const { clamp, lerp, smoothstep } = MathUtils;

// Work in physical metres so the pressure-dependent collision scale does not
// shrink the footprint of the grounded fabric. Height becomes relief above
// the surface as the tip, inlets and trailing hem finish settling.
export function landingFabric(s: Frame) {
  const scale = scaleWing(s.fill);
  const pilotAge = s.travel.contact?.age ?? 0;
  const surface = s.wingContact;
  const age = surface?.age ?? 0;
  const wet = surface?.water ? 0.65 : 1;
  const impact = clamp((surface?.normalSpeed ?? 0) / 8, 0, 1);
  const settle = 1 - smoothstep(age, 0.16, 0.92);
  const restoreSpan = Math.max(0, 0.88 - scale.x);
  const restoreChord = Math.max(0, 0.88 - scale.z);
  let span = Number.NaN;
  let noseY = 0;
  let hemY = 0;
  let vent = 0;
  let ears = 0;
  let remaining = 1;
  let gather = 0;
  let cross = 0;
  let crease = 0;
  let lay = 0;
  let buckle = 0;
  const slack = 1 - smoothstep(s.fill, 0.18, 0.96);
  const phase = Math.min(2.5, pilotAge) * 4.2;

  return (node: ReturnType<typeof foil>, point: Vector3) => {
    point.multiply(scale);
    if (pilotAge <= 0.04 && age <= 0) return;
    const { u, nose } = node;
    if (u !== span) {
      span = u;
      noseY = foil(u, 0).y;
      hemY = foil(u, Math.PI).y;
      remaining =
        scale.y *
        foldedThickness(u, u < 0 ? s.inflation.left : s.inflation.right);
      ears = smoothstep(Math.abs(u), 0.48, 1);
      vent = smoothstep(pilotAge, 0.09 + 0.045 * u, 0.9 + 0.19 * u);
      buckle =
        slack *
        (0.27 * Math.sin(9 * u + phase) +
          0.16 * Math.sin(15 * u - 0.6 * phase + 1.4));
      // The soft outer bays reach their resting state before the centre.
      lay = smoothstep(age, 0, 0.66 - 0.18 * ears - 0.11 * impact + 0.05 * u);
      gather = 0.046 * Math.sin(17 * u) + 0.016 * Math.sin(39 * u + 1);
      cross = 0.21 * u + 0.18 * u * u;
      crease = 24 * u + 1.15 * Math.sin(10 * u + 0.4);
    }

    // Both skins share the fold lines. Retain a little space between them
    // using the signed thickness relative to the line from nose to hem.
    const thickness = node.y - lerp(hemY, noseY, nose);
    point.x += vent * (node.x * (restoreSpan - 0.055 * ears) + 0.38 * buckle);
    point.y -=
      vent * (0.66 * remaining * thickness + (0.18 + 0.36 * nose) * ears);
    point.z += vent * (node.z * restoreChord + 0.27 * ears * nose);
    // With no line load, adjacent bays sag at different rates. Carry the
    // creases into the resting cloth rather than deflating a rigid arch.
    const furrow = Math.sin(crease - 3.7 * nose + 0.48 * settle);
    point.y +=
      vent *
      (buckle * (1.3 - 0.65 * nose) +
        slack * (0.12 * furrow + 0.52 * (nose - 0.65)));
    point.z += vent * (0.38 * buckle + slack * (0.09 * furrow + 0.12 * u));
    if (!lay) return;

    // A broad, staggered set of folds runs roughly along the chord. Wind
    // trapped at the inlet bleeds out while the shallow wrinkles remain.
    const ridge = 0.5 + 0.5 * furrow;
    const ripple = 0.5 + 0.5 * Math.sin(51 * u + 8.5 * nose + 1.2);
    const wrinkle = Math.sin(72 * u - 5 * nose + 1.8 * furrow);
    const relief =
      0.04 +
      wet *
        (0.19 * ridge ** 3 * (0.58 + 0.42 * nose) +
          0.046 * ripple ** 2 +
          0.018 * (1 + wrinkle) * (1 - 0.7 * ridge) +
          0.075 * thickness +
          ears * 0.018 * nose +
          settle * (0.09 * nose * nose + 0.025 * ridge));
    point.set(
      lerp(point.x, node.x * (0.8 - 0.065 * ears) + gather * nose, lay),
      lerp(point.y, relief, lay),
      lerp(
        point.z,
        0.78 * node.z +
          cross +
          0.17 * ridge * nose +
          0.09 * Math.sin(13 * u + 1.6) +
          0.11 * ripple,
        lay,
      ),
    );
  };
}
