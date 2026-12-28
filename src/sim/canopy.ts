import { dt } from "./input";
import { clamp, unit, v, type Vec } from "./math";
import type { State } from "./flight";
export const profile = {
  id: "lago-a",
  version: 9,
  massRange: [70, 105],
  span: 10.8,
  chord: 2.9,
  line: 6.5,
  // Combined extent of the seated pilot and centre section of the fabric.
  bodyClearance: 2.2,
  trim: 9.8,
  sink: 1.08,
  brakeDrag: 2.9,
  brakeResponse: 3.6,
  rollSpring: 4.7,
  rollDamping: 3.15,
  pitchSpring: 6,
  pitchDamping: 3.1,
  // Swings die away over a few cycles. Swinging sideways meets the arched
  // wing broadside, with drag growing with its speed.
  settling: 0.6,
  sideDamping: 0.2,
  // An open wing flies faster and settles sooner than a braked one. A pull
  // on both sides keeps more of a pitch swing.
  openRollSettling: 0.8,
  openPitchSettling: 0.6,
  brakedPitchSettling: 0.6,
  // A wing surging ahead against pulled brakes is stopped by their drag.
  surgeBrake: 40,
  // Swing of the wing against the pilot and turn towards the lifted half
  // for each m/s by which the lift of a thermal changes.
  thermalPitch: 1.4,
  thermalYaw: 0.03,
  // The same drag fore and aft limits how far a pitch swing can grow.
  foreDamping: 0.17,
  // Part of a change of brake drag that tilts the lines. The rest slows
  // wing and pilot together, so a single pull starts only a small swing.
  brakeLeverage: 0.45,
  // Sideslip turns the nose into the airflow, the stronger the faster.
  weathercock: 0.25,
  // Leaving a spiral. Sink that the bank no longer needs becomes speed,
  // speed beyond the need of the bank becomes a climb, and the climb uses it
  // up. Until that energy fades, little of a pitch swing is lost. Brakes let
  // go by more than ease at once make the wing snap out of the turn.
  pullOut: 3,
  zoom: 6,
  slowing: 4,
  loose: 0.95,
  fade: 0.4,
  ease: 0.4,
  snap: 1,
  wingFraction: 0.23,
};
// Game classes of the same wing, not certified ratings. Travel is the part
// of the pilot's full pull that stalls the wing. A wing with more than the
// whole range cannot be stalled by the brakes alone. Damping scales the
// loss of energy in a swing, spiral the tendency to tighten a held turn.
export const wings = {
  A: { travel: 1.28, damping: 1.5, spiral: 0.6, stay: 0 },
  B: { travel: 1, damping: 1, spiral: 1, stay: 0 },
  C: { travel: 0.87, damping: 0.85, spiral: 1, stay: 0.6 },
  D: { travel: 0.75, damping: 0.75, spiral: 1, stay: 0.8 },
};
export type Wing = keyof typeof wings;
// One value for each class, made on first use.
export function perWing<T>(make: (wing: Wing) => T) {
  const made: Partial<Record<Wing, T>> = {};
  return (wing: Wing) => (made[wing] ??= make(wing));
}
export const isWing = (id: unknown): id is Wing =>
  typeof id === "string" && Object.hasOwn(wings, id);
export const sections = 32 * 6,
  slices = 16;
// Right / up / aft metres in the local wing frame (also the Three.js mesh).
export function foil(u: number, t: number) {
  const arch = 1 - Math.sqrt(Math.max(0, 1 - 0.94 * u * u));
  const chord = profile.chord * (1 - 0.47 * arch);
  const bulge = 1 - 0.12 * Math.cos(32 * Math.PI * u);
  const z = -Math.cos(t) * 0.5;
  const y = 0.18 * Math.sin(t) * (0.7 - z * 0.65) * bulge + 0.045 * Math.cos(t);
  return {
    x: (u * profile.span) / 2,
    y: -2.45 * arch + chord * y,
    z: z * chord + 0.63 * arch,
    u,
    nose: 0.5 - z,
    drop: Math.max(0, z + 0.04) ** 2 * 1.35,
    pleat: Math.sin(18 * Math.PI * Math.abs(u)),
  };
}
// One material point for the mesh, line anchors and contact samples.
// As filling drops the crease travels inboard and the nose tucks under.
export function deform(
  node: ReturnType<typeof foil>,
  brake: number,
  fill: number,
  flow: Pick<State["flow"], "separation" | "frontal" | "spin" | "parachutal">,
  drape = 0,
): Vec {
  if (drape > 0) {
    // The laid-out cloth keeps its width, even with no inlet pressure.
    // Blend the same material points for skin, suspension and ground pose.
    const lifted = deform(node, brake, fill, flow);
    return v(
      lifted.x + drape * (node.x * 0.96 - lifted.x),
      lifted.y +
        drape *
          (0.036 * node.pleat + 0.06 * node.nose + 0.06 * node.y - lifted.y),
      lifted.z + drape * (node.z + 0.042 * node.pleat - lifted.z),
    );
  }
  const { spin, frontal } = flow;
  // In a spin the stalled half trails and wrinkles while the other flies.
  const separation = Math.max(
    flow.separation,
    Math.abs(spin) * clamp(Math.sign(spin) * node.u * 2),
  );
  const tuck = frontal * Math.max(0, node.nose) ** 2;
  const tip = separation * node.u ** 2;
  // The open wing in parachutal descent retains its span. Only the
  // loaded trailing edge scallops, unlike the swept tips of a full stall.
  const scallop = 0.17 * flow.parachutal * node.drop;
  const creaseDepth =
    (0.045 * separation + 0.06 * tip + 0.1 * tuck + scallop) * node.pleat;
  const y = node.y - brake * node.drop - 1.15 * tuck - 0.6 * tip - creaseDepth;
  const z = node.z * (1 - 0.24 * separation) + 1.35 * tuck + 1.6 * tip;
  const x = node.x * (1 - 0.2 * tip);
  if (fill === 1) return v(x, y, z);
  const hinge = 0.18 + 0.52 * fill;
  const outer = Math.max(0, (Math.abs(node.u) - hinge) / (1 - hinge));
  const fold = (1 - fill) * outer;
  const crease = fold * (2 - outer);
  return v(
    x * (1 - 0.75 * fold) + Math.sign(node.u) * 0.085 * crease * node.pleat,
    y * (1 - 0.76 * crease) -
      fold * 3.55 -
      crease * (0.72 * node.nose + 0.12 * node.pleat),
    z + crease * (1.42 * node.nose + 0.22 * node.pleat),
  );
}
export const scaleWing = (fill: number) =>
  v(Math.max(0.12, fill), Math.max(0.06, fill), Math.max(0.15, fill));
// In a wingover either skin can be the first to touch the ground.
const skin = Array.from({ length: (sections + 1) * slices }, (_, k) => {
  const u = (2 * Math.floor(k / slices)) / sections - 1;
  const t = (2 * Math.PI * (k % slices)) / slices;
  return foil(u, t);
});

const inverted = (z: number) => clamp((-z - 0.7) / 0.28);
// At the lower vertical the horizontal projection has no unique bearing.
// Carry the previous orientation through this region. A tilt by pi around
// a rotating horizontal axis adds twice its bearing change to the frame,
// so compensate that twist locally and relax it on the way out.
export function updateSupport(s: State, line: Vec) {
  const prev = s.supportAxis,
    next = unit(line);
  s.supportAxis = next;
  const weight = inverted((prev.z + next.z) / 2);
  if (!weight && !s.twist) return;
  const bearing = (p: Vec) => Math.atan2(p.x, p.y);
  const delta = bearing(next) - bearing(prev);
  const twist =
    s.twist + 2 * weight * Math.atan2(Math.sin(delta), Math.cos(delta));
  const correction = (1 - weight) * 2 * dt;
  s.twist = Math.atan2(Math.sin(twist), Math.cos(twist));
  s.twist -= clamp(s.twist, -correction, correction);
}

// Rotate about the horizontal axis normal to the suspension plane.
// The same rotation is used for contact samples, harness and visible fabric.
export function suspension(s: State) {
  const line = s.supportAxis;
  const horizontal = Math.hypot(line.x, line.y);
  const angle = Math.atan2(horizontal, line.z);
  const share =
    Math.max(
      inverted(line.z),
      Math.abs(s.flow.sat),
      clamp(s.flow.transfer * (2 - line.z)),
    ) * s.fill;
  return {
    east: horizontal ? line.x / horizontal : 0,
    north: horizontal ? line.y / horizontal : 1,
    angle: angle * share,
    twist: s.twist,
    trim: 1 - share,
    // In a spiral the wing lies on its nose, the leading edge towards the
    // ground. Outside brake keeps it further from the vertical.
    nose: -1.4 * s.flow.spiral ** 1.2 * (1 - share),
  };
}
export function wingPose(s: State) {
  const { x, y, z } = scaleWing(s.fill);
  const { east, north, angle, trim, nose } = suspension(s);
  const ct = Math.cos(angle),
    st = Math.sin(angle);
  const cr = Math.cos(s.roll * trim),
    sr = Math.sin(s.roll * trim),
    cp = Math.cos(s.pitch * trim + nose),
    sp = Math.sin(s.pitch * trim + nose);
  const ch = Math.cos(s.heading + s.twist),
    sh = Math.sin(s.heading + s.twist);
  const p = s.wing.p,
    flow = {
      separation: s.flow.separation,
      parachutal: s.flow.parachutal,
      frontal: s.flow.frontal,
      spin: s.flow.spin,
    },
    drape = s.launch?.drape ?? 0,
    { left, right } = s.canopy,
    { left: leftFill, right: rightFill } = s.inflation;
  // Same YXZ rotation as the scene, converted to east / north / altitude.
  function rotate(lateral: number, up: number, aft: number) {
    const dx = ch * lateral - sh * aft,
      dy = -sh * lateral - ch * aft;
    const along = dx * east + dy * north;
    const shift = (ct - 1) * along + st * up;
    return v(dx + shift * east, dy + shift * north, ct * up - st * along);
  }
  function materialPoint(node: ReturnType<typeof foil>) {
    const point =
      node.u < 0
        ? deform(node, left, leftFill, flow, drape)
        : deform(node, right, rightFill, flow, drape);
    const u = point.x * x,
      h = point.y * y;
    const lateral = cr * u + sr * h,
      up = cr * h - sr * u;
    const altitude = cp * up - sp * point.z * z;
    const aft = sp * up + cp * point.z * z;
    const offset = rotate(lateral, altitude, aft);
    return v(p.x + offset.x, p.y + offset.y, p.z + offset.z);
  }
  return {
    p,
    materialPoint,
    angles() {
      // Scoring takes the inclination of the wing at contact, including
      // motion of the suspension, in the same axes as the steady polar.
      const normal = rotate(sr, cp * cr, sp * cr);
      return {
        bank: Math.asin(clamp(normal.x * ch - normal.y * sh, -1, 1)),
        pitch: Math.atan2(-normal.x * sh - normal.y * ch, normal.z),
      };
    },
    points() {
      const points: Vec[] = [p];
      for (const node of skin) points.push(materialPoint(node));
      return points;
    },
  };
}
