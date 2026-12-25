import { hz } from "../sim/input";
import { clamp, type Vec } from "../sim/math";
import type { TrackPoint } from "../sim/session";

type Point = Pick<Vec, "x" | "y">;
type Sample = Point & { climb: number };
type Circle = Point & { mean: number; core?: Point };

// Coordinates on a heading-up instrument. Positive y points down the screen.
export function relativePoint(origin: Point, target: Point, heading: number) {
  const east = target.x - origin.x,
    north = target.y - origin.y;
  const c = Math.cos(heading),
    s = Math.sin(heading);
  return { x: east * c - north * s, y: -east * s - north * c };
}

// Work backwards at the track's 2 Hz cadence. Move each observation with
// the horizontal wind measured since then, into the current air mass.
export function thermalAssistant(track: readonly TrackPoint[], tick: number) {
  const samples: Sample[] = [];
  let time = tick,
    driftX = 0,
    driftY = 0;
  let turn = 0,
    total = 0,
    length = 0,
    previous = 0;
  let circle: Circle | undefined;
  for (let i = track.length - 1; i >= 0; i--) {
    const { tick: t, position, wind, vario } = track[i];
    const dt = (time - t) / hz;
    if (vario === null || dt > 0.5 || dt < 0 || tick - t > 45 * hz) break;
    driftX += wind.x * dt;
    driftY += wind.y * dt;
    time = t;
    const point = {
      x: position.x + driftX,
      y: position.y + driftY,
      climb: vario,
    };
    const last = samples.at(-1);
    samples.push(point);
    if (!last) continue;
    const x = point.x - last.x,
      y = point.y - last.y;
    const angle = Math.atan2(y, x);
    length += Math.hypot(x, y);
    if (samples.length > 2) {
      const delta = angle - previous;
      const change = Math.atan2(Math.sin(delta), Math.cos(delta));
      turn += change;
      total += Math.abs(change);
    }
    previous = angle;
    // Successive chords omit one turn increment at the join. Stop at
    // the most recent revolution and reject reversals and open spirals.
    const n = samples.length - 1;
    if (n >= 16 && Math.abs(turn) >= 2 * Math.PI * (1 - 1.5 / n)) {
      const gap = Math.hypot(point.x - samples[0].x, point.y - samples[0].y);
      if (length >= 65 && gap < 0.14 * length && Math.abs(turn) > 0.8 * total) {
        samples.pop(); // Do not count the join twice.
        circle = estimate(samples);
      }
      break;
    }
  }
  return { samples, circle };
}

function estimate(samples: Sample[]): Circle {
  const n = samples.length;
  const orbit = { x: 0, y: 0, mean: 0 };
  for (const p of samples) {
    orbit.x += p.x / n;
    orbit.y += p.y / n;
    orbit.mean += p.climb / n;
  }
  // Trim the highest and lowest of five neighbouring readings to prevent
  // a single pitch surge from pulling the estimate across the circle.
  const lift = samples.map((_, i) => {
    const window: number[] = [];
    for (let j = -2; j <= 2; j++)
      window.push(clamp(samples[(i + j + n) % n].climb, -5, 5));
    window.sort((a, b) => a - b);
    return (window[1] + window[2] + window[3]) / 3;
  });
  // Require four seconds of lift. Check freshness with filtered windows
  // contained in the latest ten seconds, without wrapping to the old arc.
  const positive = (v: number) => v > 0.3;
  const recent = lift.slice(2, Math.min(20, n) - 2);
  const base = Math.max(0, Math.min(...lift));
  if (
    lift.filter(positive).length < 8 ||
    !recent.some(positive) ||
    Math.max(...lift) - base < 0.25
  )
    return orbit;
  // Emphasise stronger sectors. This centroid stays inside the sampled
  // area even on a grazing encounter, so the shift can be conservative.
  let x = 0,
    y = 0,
    weight = 0;
  for (const [i, p] of samples.entries()) {
    const w = Math.max(0, lift[i]) ** 4;
    x += p.x * w;
    y += p.y * w;
    weight += w;
  }
  return { ...orbit, core: { x: x / weight, y: y / weight } };
}
