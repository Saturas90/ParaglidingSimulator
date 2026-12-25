import { hz } from "./input";
import type { Flight } from "./session";
import { thermalSections } from "./thermals";

export const centering = {
  id: "thermal-centering@1",
  seconds: 90,
  window: 20,
  wind: {
    speed: 1.5,
    from: 0,
    gust: 0,
    terrain: false,
    thermals: 4,
    valley: 0,
  },
} as const;

// Evaluate after the attempt only. The assistant never sees the model's
// centres. A half-second belongs to the sample at the end of that interval.
export function evaluateCentering({ state, world, track }: Flight) {
  const { seconds, window } = centering;
  const { convection, seed, valley } = state.weather;
  if (
    !convection ||
    state.outside ||
    state.pilotHit ||
    state.wingHit ||
    track.length !== seconds * 2
  )
    return;
  const start = world.area.scenarios.flight.altitude;
  const heights = [0];
  let climbing = 0,
    core = 0,
    best = -Infinity;
  for (const [i, sample] of track.entries()) {
    const { tick, position: p, vario } = sample;
    if (vario === null || tick !== ((i + 1) * hz) / 2) return;
    if (vario > 0) climbing += 0.5;
    const cells = thermalSections(convection, valley, seed, p.z, tick / hz);
    if (cells.some((c) => Math.hypot(p.x - c.x, p.y - c.y) <= c.radius / 2))
      core += 0.5;
    const height = p.z - start;
    heights.push(height);
    const before = heights[i + 1 - window * 2];
    if (before !== undefined) best = Math.max(best, (height - before) / window);
  }
  const gain = heights[heights.length - 1];
  return { heights, gain, mean: gain / seconds, best, climbing, core };
}
export type CenteringScore = NonNullable<ReturnType<typeof evaluateCentering>>;
