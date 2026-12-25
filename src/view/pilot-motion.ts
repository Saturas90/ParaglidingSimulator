import { Euler, MathUtils, Matrix4, Vector3 } from "three";
import type { Frame } from "../sim/session";
import { pilotControls } from "./pilot-controls";

export type PilotMotionFrame = Pick<
  Frame,
  | "canopy"
  | "controls"
  | "ground"
  | "heading"
  | "height"
  | "launch"
  | "p"
  | "pitchRate"
  | "rollRate"
  | "runDistance"
  | "takeoffTick"
  | "tension"
  | "tick"
  | "wing"
  | "yawRate"
>;

const { clamp, smoothstep } = MathUtils;
const pelvis = new Vector3(0, 0.59, 0);
const neck = new Vector3(0, 1.19, -0.025);
// Ankle to boot origin plus the tread depth below that origin.
const standingAnkle = 0.055 + 0.082;

function legPose(side: number) {
  const hip = new Vector3(side * 0.129, 0.59, 0);
  const knee = new Vector3(side * 0.228, 0.819 + side * 0.006, -0.51);
  const ankle = new Vector3(side * 0.148, 0.589 - side * 0.008, -0.97);
  const thigh = knee.clone().sub(hip);
  const shin = ankle.clone().sub(knee);
  const result = {
    hip: hip.clone(),
    knee: knee.clone(),
    ankle: ankle.clone(),
    footPitch: 0,
    footYaw: 0,
  };
  const angles = new Euler(0, 0, 0, "YXZ");
  const target = new Vector3();
  const axis = new Vector3(),
    bend = new Vector3();
  const thighLength = thigh.length(),
    shinLength = shin.length();
  return (
    seat: Matrix4,
    lateral: number,
    fore: number,
    turn: number,
    standing: number,
    departing: number,
    stride: number,
    phase: number,
  ) => {
    const brace = side * lateral;
    const thighPitch = 0.075 * fore - 0.09 * brace;
    // Let each rising knee open out as the thigh takes load. The lower leg
    // follows the change of direction without extending either segment.
    const opening =
      0.15 * Math.abs(lateral) +
      0.045 * Math.abs(turn) +
      0.65 * Math.max(0, thighPitch);
    const thighYaw = -0.045 * lateral - 0.025 * turn - side * opening;
    const shinPitch = 0.22 * fore + 0.18 * brace;
    result.hip.copy(hip).applyMatrix4(seat);
    result.knee
      .copy(thigh)
      .applyEuler(angles.set(thighPitch, thighYaw, 0))
      .add(hip);
    result.ankle
      .copy(shin)
      .applyEuler(angles.set(shinPitch, thighYaw * 1.25, 0))
      .add(result.knee)
      .applyMatrix4(seat);
    result.knee.applyMatrix4(seat);

    if (standing > departing) {
      // Bring the heel under the seat. Find the knee on the circle where
      // the thigh and shin can meet, on the side of the seated knee.
      const lowering = (standing - departing) / (1 - departing);
      result.ankle.lerp(
        target.set(side * 0.14, standingAnkle, 0.045),
        lowering,
      );
      axis.subVectors(result.ankle, result.hip);
      const distance = axis.length();
      axis.divideScalar(distance);
      const along =
        (distance ** 2 + thighLength ** 2 - shinLength ** 2) / (2 * distance);
      bend.subVectors(result.knee, result.hip).projectOnPlane(axis).normalize();
      result.knee
        .copy(result.hip)
        .addScaledVector(axis, along)
        .addScaledVector(
          bend,
          Math.sqrt(Math.max(0, thighLength ** 2 - along ** 2)),
        );
    }

    const sweep = side * Math.sin(phase) * stride;
    const lift = Math.max(0, side * Math.cos(phase)) * stride;
    result.knee.lerp(
      target.set(side * 0.145, 0.37 + lift * 0.12, -0.1 - sweep * 0.16),
      departing,
    );
    result.ankle.lerp(
      target.set(
        side * 0.14,
        standingAnkle + 0.16 * lift - 0.1 * sweep,
        -0.29 * sweep,
      ),
      departing,
    );
    result.footPitch =
      (1 - standing) * (0.9 + shinPitch * 0.7) + standing * sweep * 0.35;
    result.footYaw = side * -0.052 + thighYaw * (1 - standing);
    return result;
  };
}

// Transforms use the rest coordinates of each mesh, with a pivot at the
// pelvis or neck. All pose inputs belong to the same simulation frame.
export function pilotMotion() {
  const torso = new Matrix4(),
    head = new Matrix4(),
    seat = new Matrix4();
  const left = legPose(-1),
    right = legPose(1);
  const angles = new Euler(0, 0, 0, "YXZ");
  const pivot = new Vector3();
  const shift = new Vector3();
  const shoulder = new Vector3();
  const leftArm = pilotControls(-1),
    rightArm = pilotControls(1);
  return (s: PilotMotionFrame) => {
    const departing = s.launch
      ? 1
      : s.takeoffTick
        ? 1 - smoothstep(s.tick - s.takeoffTick, 0, 100)
        : 0;
    const standing = Math.max(departing, 1 - smoothstep(s.height, 0.25, 2.1));
    const seated = 1 - standing;
    const dx = s.wing.x - s.p.x,
      dy = s.wing.y - s.p.y;
    const rise = Math.max(3, s.wing.z - s.p.z);
    const sin = Math.sin(s.heading),
      cos = Math.cos(s.heading);
    const lateralSwing = (dx * cos - dy * sin) / rise;
    const forwardSwing = (dx * sin + dy * cos) / rise;
    const lateral =
      clamp(
        0.82 * s.canopy.weight + 0.23 * s.rollRate - 0.38 * lateralSwing,
        -1,
        1,
      ) * seated;
    const fore =
      clamp(-0.75 * s.pitchRate - 0.8 * forwardSwing, -1, 1) * seated;
    const turn = clamp(s.yawRate, -1, 1) * seated;
    const compression = clamp(s.tension - 1, -1, 1.5) * seated;

    const seatRoll = -0.1 * lateral;
    seat.makeRotationFromEuler(angles.set(0.027 * fore, 0, seatRoll));
    seat.setPosition(
      pivot
        .copy(pelvis)
        .negate()
        .applyMatrix4(seat)
        .add(pelvis)
        .add(shift.set(0.028 * lateral, -0.019 * compression, -0.013 * fore)),
    );
    const pull = s.launch ? (s.controls.risers ?? 0) : 0;
    const clearsRiser = (arm: typeof leftArm, brake: number, side: number) => {
      shoulder.copy(arm.shoulder).applyMatrix4(torso);
      const { wrist, elbow } = arm.pose(brake, pull, shoulder);
      const riserX =
        arm.hip.x + ((elbow.y - arm.hip.y) * arm.direction.x) / arm.direction.y;
      return (
        shoulder.distanceTo(wrist) < arm.armReach - 0.002 &&
        side * (elbow.x - riserX) > 0.091
      );
    };
    // Pivot about the loaded hip. If either arm would reach across a
    // riser, counter the seat tilt with the torso, leaving both hands on
    // their rails and the pilot's weight on the same side of the seat.
    const lean = (amount: number) => {
      torso.makeRotationFromEuler(
        angles.set(
          0.13 * fore * amount,
          -0.11 * turn * amount,
          -0.23 * lateral * amount - seatRoll * (1 - amount),
        ),
      );
      torso.setPosition(
        pivot.copy(pelvis).negate().applyMatrix4(torso).add(pelvis),
      );
      torso.premultiply(seat);
      return (
        clearsRiser(leftArm, s.controls.left, -1) &&
        clearsRiser(rightArm, s.controls.right, 1)
      );
    };
    let amount = 1;
    if (!lean(amount)) {
      let limit = 1;
      amount = 0;
      for (let i = 0; i < 9; i++) {
        const candidate = (amount + limit) / 2;
        if (lean(candidate)) amount = candidate;
        else limit = candidate;
      }
      lean(amount);
    }

    head.makeRotationFromEuler(
      angles.set(
        -0.08 * fore,
        -0.21 * turn - 0.06 * lateral,
        0.12 * lateral * amount,
      ),
    );
    head.setPosition(pivot.copy(neck).negate().applyMatrix4(head).add(neck));

    const stride = departing * clamp(s.ground / 2.5, 0, 1);
    const phase = s.runDistance * 3.8;
    return {
      torso,
      head,
      seat,
      left: left(seat, lateral, fore, turn, standing, departing, stride, phase),
      right: right(
        seat,
        lateral,
        fore,
        turn,
        standing,
        departing,
        stride,
        phase,
      ),
    };
  };
}
