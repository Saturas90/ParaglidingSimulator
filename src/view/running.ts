import { MathUtils } from "three";

const { smoothstep, lerp } = MathUtils;

// Heel, flat tread, and the two edges of the toe tread, relative to the ankle.
// The boot origin and rotation in glider.ts place this tread 0.137 m below a
// neutral ankle. Project its support points to let the shoe roll on the ground.
const sole = [
  [0.13685, 0.061],
  [0.137, -0.0325],
  [0.13619, -0.18266],
  [0.13531, -0.18468],
] as const;

function rollLift(pitch: number) {
  const cos = Math.cos(pitch);
  const sin = Math.sin(pitch);
  return Math.max(...sole.map(([depth, z]) => depth * cos + z * sin)) - 0.137;
}

export function runningStep(
  side: number,
  distance: number,
  forward: number,
  right: number,
) {
  const speed = Math.hypot(forward, right);
  if (speed <= 0.12) return { x: 0, z: 0, lift: 0, pitch: 0, drop: 0 };

  const movement = smoothstep(speed, 0.12, 1.8);
  const running = smoothstep(speed, 2.4, 8);
  const fore = forward / speed;
  const lateral = right / speed;
  // Start with short steps and settle to a full stride. Using distance alone
  // here keeps the phase moving forward even when the pilot brakes.
  const acceleration = Math.max(0, distance - 9);
  const cycles =
    distance / 2.15 +
    0.18 * (1 - Math.exp(-distance / 0.62)) -
    (1 / 2.15 - 1 / 3.6) *
      (acceleration - 2 * (1 - Math.exp(-acceleration / 2)));
  const phase = (cycles + (side < 0 ? 0.5 : 0)) % 1;
  const support = lerp(0.6 - 0.28 * smoothstep(speed, 1, 2.8), 0.25, running);
  const load = (cycles % 0.5) / Math.min(0.5, support);
  const drop =
    movement *
    lerp(0.025, 0.068, running) *
    smoothstep(load, 0, 0.28) *
    (1 - smoothstep(load, 0.28, 0.83));

  const heel = (fore < 0 ? 0.15 : 0.24) * fore * movement;
  const toe = -(fore < 0 ? 0.3 : lerp(0.36, 0.61, running)) * fore * movement;
  let travel: number;
  let pitch: number;
  let clearance = 0;
  let opening = 0;
  if (phase < support) {
    const contact = phase / support;
    travel = lerp(1, -1, lerp(contact, smoothstep(contact, 0, 1), 0.22));
    pitch =
      heel * (1 - smoothstep(contact, 0, 0.34)) +
      toe * smoothstep(contact, 0.55, 1);
  } else {
    const swing = (phase - support) / (1 - support);
    travel = lerp(-1, 1, smoothstep(swing, 0, 1));
    pitch = lerp(toe, heel, smoothstep(swing, 0.08, 0.84));
    opening = Math.sin(Math.PI * swing) ** 2 * movement;
    clearance = opening * lerp(0.085, 0.27, running);
  }

  const z =
    -fore *
    travel *
    movement *
    lerp(0.2 + 0.104 * smoothstep(speed, 1, 2.8), 0.41, running);
  const x =
    side *
    MathUtils.clamp(
      lateral * side * travel * movement * lerp(0.12, 0.2, running) +
        opening * 0.018,
      -0.07,
      0.2,
    );
  // A shuffle has shorter, offset foot tracks. During support the shoe
  // moves back by exactly the distance covered by the body. Blend poses,
  // not phase, so changing direction after a long run cannot skip cycles.
  const shuffle = smoothstep(Math.abs(lateral), 0.55, 1);
  if (!shuffle) return { x, z, lift: clearance + rollLift(pitch), pitch, drop };
  const path = (distance + (side < 0 ? 0.52 : 0)) % 1.04;
  const swing = smoothstep(path, 0.35, 1.04);
  const along = 0.175 - Math.min(path, 0.35) + 0.35 * swing;
  const offset = (side * 0.107 + Math.sign(right) * along) * movement;
  const lateralLift = 0.095 * Math.sin(Math.PI * swing) ** 2 * movement;
  const lateralDrop =
    0.045 * Math.sin((Math.PI * (path % 0.52)) / 0.52) ** 2 * movement;
  const angle = pitch * (1 - shuffle);
  return {
    x: lerp(x, offset, shuffle),
    z: z * (1 - shuffle),
    lift: lerp(clearance, lateralLift, shuffle) + rollLift(angle),
    pitch: angle,
    drop: lerp(drop, lateralDrop, shuffle),
  };
}
