import { Euler, MathUtils, Matrix4, Vector3 } from "three";
import type { Frame } from "../sim/session";
import { pilotControls } from "./pilot-controls";
import { pilotStance, type StanceFrame } from "./stance";

export type PilotMotionFrame = Pick<
  Frame,
  | "canopy"
  | "controls"
  | "heading"
  | "launch"
  | "p"
  | "pitchRate"
  | "rollRate"
  | "tension"
  | "wing"
  | "yawRate"
> &
  StanceFrame;

const { clamp, lerp } = MathUtils;
const pelvis = new Vector3(0, 0.59, 0);
const neck = new Vector3(0, 1.19, -0.025);
const panHinge = new Vector3(0, 0.49, 0.108);

function legPose(side: -1 | 1) {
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
  const standingBend = new Vector3(side * 0.18, 0, -1).normalize();
  const thighLength = thigh.length(),
    shinLength = shin.length();
  return (
    seat: Matrix4,
    lateral: number,
    fore: number,
    turn: number,
    upright: number,
    foot: ReturnType<typeof pilotStance>["left"],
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
    result.hip.copy(hip);
    result.knee
      .copy(thigh)
      .applyEuler(angles.set(thighPitch, thighYaw, 0))
      .add(hip);
    result.ankle
      .copy(shin)
      .applyEuler(angles.set(shinPitch, thighYaw * 1.25, 0))
      .add(result.knee);

    if (upright > 0) {
      // Move the ankle towards its standing or running target while the
      // knee stays forward and slightly open. Both segments stay rigid.
      result.ankle.lerp(target.set(foot.x, foot.y, foot.z), upright);
      axis.subVectors(result.ankle, hip).normalize();
      const distance = clamp(
        result.ankle.distanceTo(hip),
        Math.abs(thighLength - shinLength) + 1e-6,
        thighLength + shinLength - 1e-6,
      );
      result.ankle.copy(hip).addScaledVector(axis, distance);
      const along =
        (distance ** 2 + thighLength ** 2 - shinLength ** 2) / (2 * distance);
      bend
        .subVectors(result.knee, hip)
        .normalize()
        .lerp(standingBend, upright)
        .projectOnPlane(axis)
        .normalize();
      result.knee
        .copy(hip)
        .addScaledVector(axis, along)
        .addScaledVector(
          bend,
          Math.sqrt(Math.max(0, thighLength ** 2 - along ** 2)),
        );
    }

    result.hip.applyMatrix4(seat);
    result.knee.applyMatrix4(seat);
    result.ankle.applyMatrix4(seat);
    result.footPitch = lerp(0.9 + shinPitch * 0.7, foot.pitch, upright);
    result.footYaw = side * -0.052 + thighYaw * (1 - upright);
    return result;
  };
}

// Transforms use the rest coordinates of each mesh, with a pivot at the
// pelvis or neck. All pose inputs belong to the same simulation frame.
export function pilotMotion() {
  const torso = new Matrix4(),
    head = new Matrix4(),
    seat = new Matrix4(),
    pan = new Matrix4();
  const left = legPose(-1),
    right = legPose(1);
  const angles = new Euler(0, 0, 0, "YXZ");
  const pivot = new Vector3();
  const shift = new Vector3();
  const shoulder = new Vector3();
  const leftArm = pilotControls(-1),
    rightArm = pilotControls(1);
  return (s: PilotMotionFrame) => {
    const stance = pilotStance(s);
    const { upright } = stance;
    const seated = 1 - upright;
    const dx = s.wing.x - s.p.x,
      dy = s.wing.y - s.p.y;
    const wingRise = Math.max(3, s.wing.z - s.p.z);
    const sin = Math.sin(s.heading),
      cos = Math.cos(s.heading);
    const lateralSwing = (dx * cos - dy * sin) / wingRise;
    const forwardSwing = (dx * sin + dy * cos) / wingRise;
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
    // Swing the front of the seat pan up and behind the hips.
    pan.makeRotationX((Math.PI / 2 - 0.1) * upright);
    pan.setPosition(
      pivot
        .copy(panHinge)
        .negate()
        .applyMatrix4(pan)
        .add(panHinge)
        .add(shift.set(0, 0, 0.095 * upright)),
    );
    pan.premultiply(seat);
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
    // Pivot about the loaded hip. Limit the torso lean and counter seat
    // roll if either arm would reach across its riser.
    const lean = (amount: number) => {
      torso.makeRotationFromEuler(
        angles.set(
          (0.13 * fore - stance.lean) * amount,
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
        -0.08 * fore + stance.lean * amount,
        -0.21 * turn - 0.06 * lateral,
        0.12 * lateral * amount,
      ),
    );
    head.setPosition(pivot.copy(neck).negate().applyMatrix4(head).add(neck));

    return {
      torso,
      head,
      seat,
      pan,
      upright,
      rise: stance.rise,
      left: left(seat, lateral, fore, turn, upright, stance.left),
      right: right(seat, lateral, fore, turn, upright, stance.right),
    };
  };
}
