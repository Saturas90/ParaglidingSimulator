import { hz } from "./input";
import { bubbleWeather } from "./air";
import type { Terrain } from "./area";
import type { Flight } from "./session";
import { thermalSections } from "./thermals";

export const centering = {
  id: "thermal-centering@2",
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

// Nominal radius is half the source radius. The bubble's actual cut at
// pilot height also depends on age, growth and vertical separation.
export const levels = {
  easy: {
    core: 65,
    strength: 4.5,
    swing: 0.4,
    period: 42,
    speed: 0.8,
    from: 0,
  },
  standard: {
    core: 48,
    strength: centering.wind.thermals,
    swing: 0,
    period: 0,
    speed: centering.wind.speed,
    from: 0,
  },
  expert: {
    core: 34,
    strength: 4,
    swing: 1.2,
    period: 25,
    speed: 3.2,
    from: -22,
  },
} as const;
export type Level = keyof typeof levels;

export function trainerWeather(world: Terrain, level: Level) {
  const { core, strength, swing, period, speed, from } = levels[level];
  const weather = bubbleWeather(world, {
    ...centering.wind,
    speed,
    from,
    thermals: strength,
  });
  const cells = weather.convection;
  if (cells && level !== "standard") {
    for (const source of cells.sources)
      source.radius *= core / levels.standard.core;
    cells.pulse = { amplitude: swing / strength, period };
  }
  return weather;
}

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
