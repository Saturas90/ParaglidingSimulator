import { MathUtils } from "three";
import { sections } from "../sim/canopy";
import { dt } from "../sim/input";
import type { Frame } from "../sim/session";
import { brakeStations } from "./canopy-cloth";

const { smoothstep, clamp, lerp } = MathUtils;
const spanwise = Array.from({ length: sections + 1 }, (_, row) => {
  const u = (2 * row) / sections - 1;
  const span = Math.abs(u);
  const station = Math.min(...brakeStations.map((tab) => Math.abs(span - tab)));
  // The cascade loads a fan of cloth that releases again at the tips.
  const fan = smoothstep(span, 0.04, 0.37) * (1 - smoothstep(span, 0.67, 1));
  return {
    u,
    outboard: u * u,
    blend: smoothstep(u, -0.28, 0.28),
    pull: fan * (0.25 - 0.36 * station),
    hem: smoothstep(station, 0, 0.09),
  };
});

export function wingMotion(s: Frame, tension: number) {
  const { left, right } = s.canopy;
  const { frontal, separation, spin, parachutal } = s.flow;
  // Fade with clearance and during takeoff. Pilot contact alone can happen
  // several seconds before the canopy reaches the ground.
  const clearance = s.height + (s.wing.z - s.p.z);
  const afterTakeoff = s.takeoffTick ? (s.tick - s.takeoffTick) * dt : 1;
  const freedom = s.launch
    ? 0
    : smoothstep(clearance, 2.5, 5.2) * smoothstep(afterTakeoff, 0, 0.4);
  const load = freedom * smoothstep(tension, 0.18, 0.82);
  const heave = load * 0.16 * smoothstep(tension, 1, 2.1);
  const roll = load * 0.14 * clamp(s.rollRate, -1.3, 1.3);
  const pitch = load * 0.11 * clamp(s.pitchRate, -1.4, 1.4);
  const yaw = load * 0.12 * clamp(s.yawRate, -1.2, 1.2);
  const movingAir = smoothstep(Math.hypot(s.speed, s.vario), 0.8, 6);
  const slack = (1 - smoothstep(tension, 0.14, 0.65)) * 0.72;
  function loose(fill: number, stalled: number) {
    const lostPressure = Math.max(
      slack,
      (1 - fill) * 1.25,
      frontal,
      separation,
      stalled,
      parachutal * 0.58,
    );
    return freedom * movingAir * smoothstep(lostPressure, 0.12, 0.85);
  }
  const flutterLeft = loose(s.inflation.left, -spin);
  const flutterRight = loose(s.inflation.right, spin);
  const time = flutterLeft || flutterRight ? s.tick * dt : 0;
  const key = [
    freedom,
    heave,
    roll,
    pitch,
    yaw,
    flutterLeft,
    flutterRight,
    time,
  ];

  function row(index: number) {
    const { u, outboard, blend, pull, hem } = spanwise[index];
    const brake = lerp(left, right, blend);
    const brakeAtCenter = lerp(u < 0 ? left : right, brake, freedom);
    const curl = freedom * brake ** 1.35 * pull;
    const bend = (heave - roll * u) * outboard;
    const twist = pitch * (0.25 + 0.75 * outboard) - yaw * u;
    const flutter = lerp(flutterLeft, flutterRight, blend);
    // Two travelling ripples with different speeds across the partly empty cells.
    // Fade the loose hem wrinkles at the gathered brake tabs.
    const trailing = flutter
      ? flutter *
        hem *
        (0.105 * Math.sin(24 * u - 31 * time) +
          0.045 * Math.sin(47 * u + 43 * time))
      : 0;
    const leading = flutter
      ? flutter *
        Math.max(frontal, 0.36) *
        (0.065 * Math.sin(17 * u + 26 * time) +
          0.027 * Math.sin(36 * u - 35 * time))
      : 0;
    return { brakeAtCenter, curl, bend, twist, trailing, leading };
  }

  return { key, row };
}
