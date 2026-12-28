import type { Terrain } from "./area";
import { add, dot, forward, rad, scale, v, type Vec } from "./math";
import { terrainWind } from "./terrain-wind";
import {
  thermalSections,
  thermalSources,
  thermalVelocity,
  type Convection,
} from "./thermals";
import {
  changingWind,
  daySections,
  thermalDay,
  type ThermalDay,
} from "./thermal-day";
import { valleyProfile, valleyWind, type Valley } from "./valley";
export type WindSettings = {
  speed: number;
  from: number;
  gust: number;
  terrain?: boolean;
};
export type Weather = {
  seed: number;
  wind: Vec;
  terrain?: boolean;
  gust?: { heading: number; peak: number };
  thermal?: { center: Vec; radius: number; speed: number };
  // Released bubbles and cycling plumes of the thermal exercises.
  convection?: Convection;
  // Sustained thermals that follow the time of day.
  day?: ThermalDay;
  valley?: Valley;
};
export const atCanopy = (w: Weather) =>
  !!(w.terrain || w.convection || w.day || w.valley);
export const calm = (): Weather => ({ seed: 17, wind: v() });
// "From" is clockwise from the launch axis in degrees. Once set, wind
// stays in world coordinates even when the pilot or the wing turns.
export function practiceWeather(
  launch: number,
  settings: WindSettings,
): Weather {
  const heading = launch + settings.from * rad;
  return {
    ...calm(),
    wind: scale(forward(heading), -settings.speed),
    ...(settings.terrain ? { terrain: true } : {}),
    ...(settings.gust > 0 ? { gust: { heading, peak: settings.gust } } : {}),
  };
}
// A light steady breeze down the final. It gives the landing pattern its
// downwind side and still lets a hands-off glide pass far over the field.
export const landingWeather = (world: Terrain) =>
  practiceWeather(world.area.scenarios.approach.heading * rad, {
    speed: 2,
    from: 0,
    gust: 0,
  });
type AreaSettings = WindSettings & { thermals: number; valley: number };
function valleyWeather(world: Terrain, settings: AreaSettings) {
  const weather = practiceWeather(
    world.area.scenarios.flight.heading * rad,
    settings,
  );
  if (settings.valley) weather.valley = valleyProfile(world, settings.valley);
  // Transport uses the mean of the squared gust pulse. Instantaneous
  // gusts and lee eddies still act on the wing at the current tick.
  const drift = weather.gust
    ? add(
        weather.wind,
        forward(weather.gust.heading),
        -0.375 * weather.gust.peak,
      )
    : weather.wind;
  return { weather, drift };
}
// Repeated bubbles for the centring exercise.
export function bubbleWeather(world: Terrain, settings: AreaSettings) {
  const { weather, drift } = valleyWeather(world, settings);
  if (settings.thermals > 0)
    weather.convection = {
      sources: thermalSources(world, settings.thermals, weather.seed),
      drift,
    };
  return weather;
}
export function areaWeather(
  world: Terrain,
  settings: AreaSettings & { hour?: number; shift?: Vec },
) {
  const { weather, drift } = valleyWeather(world, settings);
  const { thermals: strength, shift } = settings;
  const hour = settings.hour ?? world.area.day?.hour ?? 13;
  const { valley, seed } = weather;
  if (strength > 0)
    weather.day = thermalDay(world, {
      hour,
      strength,
      drift,
      seed,
      ...(shift ? { shift } : {}),
      ...(valley ? { valley } : {}),
    });
  return weather;
}

export function sampleAir(
  weather: Weather,
  p: Vec,
  time: number,
  terrain: Terrain,
) {
  return sampleAtmosphere(weather, p, time, terrain).wind;
}

export function sampleAtmosphere(
  weather: Weather,
  p: Vec,
  time: number,
  terrain: Terrain,
) {
  let wind = weather.day
    ? changingWind(weather.wind, weather.day, time)
    : weather.wind;
  if (weather.gust) {
    const { heading, peak } = weather.gust;
    // Two travelling waves make smooth pulses with a varying spacing and
    // a small lateral component. Sampling has no effect on future gusts.
    const t = time + dot(p, forward(heading)) / 9;
    const phase = t * 1.08 + weather.seed + 0.7 * Math.sin(t * 0.39);
    const pulse = (0.5 + 0.5 * Math.sin(phase)) ** 2;
    const veer = 0.36 * Math.sin(t * 0.73 + weather.seed * 2);
    wind = add(wind, forward(heading + veer), -peak * pulse);
  }
  const valley = weather.valley
    ? valleyWind(weather.valley, p, time, weather.seed)
    : undefined;
  if (valley) wind = add(wind, valley);
  const local = weather.terrain
    ? terrainWind(terrain, p, wind, time, weather.seed)
    : { wind, lee: 0 };
  const cells = weather.convection
    ? thermalSections(
        weather.convection,
        weather.valley,
        weather.seed,
        p.z,
        time,
      )
    : weather.day
      ? daySections(weather.day, p, time)
      : [];
  let thermal = 0;
  if (
    (cells.length || weather.thermal) &&
    p.z >= terrain.surface(p.x, p.y).height
  ) {
    thermal = thermalVelocity(cells, p);
    // The isolated stationary column remains available for test scenarios.
    const cell = weather.thermal;
    if (cell) {
      const r =
        Math.hypot(p.x - cell.center.x, p.y - cell.center.y) / cell.radius;
      const pulse = 1 + 0.1 * Math.sin(time * 0.2 + weather.seed);
      if (r < 1) thermal += cell.speed * (1 - r * r) ** 2 * pulse;
    }
    if (thermal) local.wind = add(local.wind, v(0, 0, thermal));
  }
  return { wind: local.wind, lee: local.lee, thermal, cells, valley };
}
