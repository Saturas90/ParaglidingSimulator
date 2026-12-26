import { pilotStance, uprightFraction } from "./stance";
import { Euler, Quaternion, Vector3 } from "three";
import type { Frame } from "../sim/session";
import { add, dot, forward, sub, v, type Vec } from "../sim/math";
export type Head = { offset: Vec; yaw: number; pitch: number; roll: number };
export const straight = (): Head => ({
  offset: v(),
  yaw: 0,
  pitch: 0,
  roll: 0,
});
export function attitude(s: Frame, seated = false) {
  if (seated && s.launch)
    return new Quaternion().setFromEuler(
      new Euler(0, -s.heading - s.launch.turn, 0, "YXZ"),
    );
  const { trim, angle, east, north, nose } = s.suspension;
  const freedom = seated ? 1 - uprightFraction(s) : 1;
  const pitch =
    (s.pitch * trim * (seated ? 0.45 : 1) + (seated ? 0 : nose)) * freedom;
  const bank = seated
    ? s.roll * trim * (0.24 + 0.58 * s.flow.spiral) + 0.11 * s.canopy.weight
    : s.roll * trim;
  const local = new Quaternion().setFromEuler(
    new Euler(pitch, -s.heading - s.suspension.twist, -bank * freedom, "YXZ"),
  );
  const tilt = new Quaternion().setFromAxisAngle(
    new Vector3(-north, 0, -east),
    angle * freedom,
  );
  return tilt.multiply(local);
}
export const harness = (s: Frame) => attitude(s, true);
export function eyes(s: Frame, head: Head, seat = v(0, 0, 1.3)) {
  const offset = add(seat, head.offset);
  const rotation = harness(s);
  const local = new Vector3(offset.x, offset.z, -offset.y).applyQuaternion(
    rotation,
  );
  const p = add(s.p, v(local.x, -local.z, local.y + pilotStance(s).rise));
  // Follow the rise through the vertical. Keep the signed fore/aft
  // distance so a surge stays visible, with manual look still available.
  const lookUp = s.launch?.turn
    ? (s.launch.turn / Math.PI) *
      (Math.atan2(s.wing.z - p.z, -dot(sub(s.wing, p), forward(s.heading))) +
        0.16)
    : 0;
  const relative = new Quaternion().setFromEuler(
    new Euler(head.pitch + lookUp, -head.yaw, head.roll, "YXZ"),
  );
  return { p, rotation: rotation.multiply(relative) };
}
