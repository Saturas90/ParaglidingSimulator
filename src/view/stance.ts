import { MathUtils } from "three";
import { dt } from "../sim/input";
import type { Frame } from "../sim/session";
import { runningStep } from "./running";

const { smoothstep, clamp } = MathUtils;
export type StanceFrame = Pick<
  Frame,
  | "height"
  | "ground"
  | "launch"
  | "runDistance"
  | "takeoffTick"
  | "tick"
  | "travel"
  | "vario"
>;

function sinceLift(s: StanceFrame) {
  return s.takeoffTick ? (s.tick - s.takeoffTick) * dt : Infinity;
}

export function uprightFraction(s: StanceFrame) {
  if (s.launch || s.travel.contact) return 1;
  const age = sinceLift(s);
  // Rise out of the seat again on a short hop. Use clearance rather
  // than its derivative, which can jump when a wingtip hits the slope.
  const departing =
    (1 - smoothstep(age, 4, 7)) * smoothstep(s.height, 1.55, 3.55);
  const ready = 3 + clamp(-s.vario - 1.5, 0, 2);
  const landing = 1 - smoothstep(s.height, ready, ready + 6);
  return Math.max(1 - smoothstep(age, 0.32, 1.65), landing * (1 - departing));
}

export function pilotStance(s: StanceFrame) {
  const upright = uprightFraction(s);
  const { contact, forward, right, grade, cross } = s.travel;
  const age = sinceLift(s);
  const follow = 1 - smoothstep(age, 0, 0.48);
  const stride = s.launch
    ? 1
    : contact
      ? contact.water
        ? 0
        : smoothstep(contact.age, 0, 0.12)
      : follow;
  const distance =
    contact?.distance ??
    s.runDistance + (s.launch ? 0 : s.ground * Math.min(age, 0.48));
  const load =
    contact && !contact.water
      ? smoothstep(contact.age, 0, 0.14) *
        (1 - smoothstep(contact.age, 0.14, 0.65)) *
        clamp(0.055 + 0.06 * contact.normalSpeed, 0.055, 0.23)
      : 0;
  const slope = 1 - smoothstep(s.height, 0.05, 0.85);
  const down = clamp(grade, -1, 1) * slope;
  const across = clamp(cross, -1, 1) * slope;
  const foot = (side: number) => {
    const step = runningStep(side, distance, forward, right);
    const x = side * 0.14 + stride * step.x;
    const z = stride * step.z;
    const y =
      (0.137 + stride * step.lift) * Math.hypot(1, down) +
      down * z -
      across * x;
    // Keep a little flex even in the supporting knee on a steep slope.
    const reach =
      y + Math.sqrt(1.078 ** 2 - z ** 2 - (x - side * 0.129) ** 2) - 0.59;
    return {
      x,
      y,
      z,
      pitch: stride * step.pitch - Math.atan(down),
      reach,
      drop: stride * step.drop,
    };
  };
  const left = foot(-1),
    rightFoot = foot(1);
  const rise = Math.min(0.62 - left.drop, left.reach, rightFoot.reach) - load;
  left.y -= rise;
  rightFoot.y -= rise;
  return {
    upright,
    rise: rise * upright,
    lean: stride * clamp(0.037 * forward, -0.08, 0.25) + load * 0.7,
    left,
    right: rightFoot,
  };
}
