import { contains, type Terrain } from "./area";
import { add, clamp, forward, rad, v, type Vec } from "./math";
import { valleyWind, type Valley } from "./valley";

export type Source = {
  base: Vec;
  radius: number;
  strength: number;
  interval: number;
  phase: number;
  cyclic?: boolean;
};
export type Convection = {
  sources: Source[];
  drift: Vec;
  ceiling?: number;
  shift?: Vec;
  pulse?: { amplitude: number; period: number };
};
export type Section = {
  x: number;
  y: number;
  radius: number;
  lift: number;
};
export const rimRatio = 1.6;
export const cloudBase = 2160;

// Sustained plumes in the cross-country task. The cloud and lift share
// one clock, with a quiet interval between successive active phases.
export function cycleAngle(source: Source, time: number) {
  return (2 * Math.PI * (time + source.phase)) / source.interval;
}
export function cycle(source: Source, time: number) {
  return clamp(0.47 + 0.62 * Math.cos(cycleAngle(source, time)));
}

const frequency = (2 * Math.PI) / 300;
export function changingWind(c: Convection, time: number) {
  return c.shift ? add(c.drift, c.shift, Math.sin(time * frequency)) : c.drift;
}

export function plume(source: Source, c: Convection, z: number, time: number) {
  const age = Math.max(0, z - source.base.z) / 4;
  const p = add(source.base, c.drift, age);
  // Integrate the changing wind over this parcel's entire rise. A change
  // at pilot height must not instantly jump the cloud to a new position.
  if (c.shift)
    return add(
      p,
      c.shift,
      (Math.cos((time - age) * frequency) - Math.cos(time * frequency)) /
        frequency,
    );
  return p;
}

// Land-based triggers along and to either side of the launch path.
// The first source is timed for a repeatable encounter in the air start.
export function thermalSources(world: Terrain, strength: number, seed: number) {
  if (world.area.thermals) {
    return world.area.thermals.map(([x, y], i): Source => {
      const base = v(x, y, world.surface(x, y).height);
      const phase = seed + x * 0.013 + y * 0.037;
      return {
        base,
        radius: i ? 105 + 23 * Math.cos(phase) : 96,
        strength: i ? strength * (0.9 + 0.18 * Math.cos(phase)) : strength,
        interval: 98 + 15 * Math.sin(phase),
        phase: i ? 49 + 46 * Math.sin(phase * 2) : 15,
      };
    });
  }
  const start = world.area.scenarios.flight;
  const ahead = forward(start.heading * rad);
  const side = v(ahead.y, -ahead.x);
  const sources: Source[] = [];
  for (const distance of [270, 940, 1690, 2440, 3100]) {
    for (const offset of [0, -750, 750]) {
      const base = add(add(v(...start.at), ahead, distance), side, offset);
      if (!contains(world.grids.at(-1)!, base.x, base.y)) continue;
      const ground = world.surface(base.x, base.y);
      if (ground.water) continue;
      base.z = ground.height;
      const phase = seed + distance * 0.013 + offset * 0.037;
      const first = distance === 270 && offset === 0;
      sources.push({
        base,
        radius: first ? 96 : 84 + 15 * Math.cos(phase),
        strength: first ? strength : strength * (0.86 + 0.14 * Math.cos(phase)),
        interval: 128 + 16 * Math.sin(phase),
        phase: first ? 22 : 67 + 54 * Math.sin(phase * 2),
      });
    }
  }
  return sources;
}

// Evaluate the horizontal cuts through all released bubbles intersecting
// this altitude. The closed form also works before the first rendered tick
// and on replay, without integrating drift once per camera or query.
export function thermalSections(
  convection: Convection,
  valley: Valley | undefined,
  seed: number,
  z: number,
  time: number,
) {
  const sections: Section[] = [];
  for (const source of convection.sources) {
    const { base, interval, phase, strength } = source;
    const height = z - base.z;
    if (source.cyclic) {
      const activity = cycle(source, time);
      const lift =
        strength *
        activity *
        clamp(height / 60) *
        clamp(((convection.ceiling ?? cloudBase) - z) / 250);
      if (lift > 0) {
        const { x, y } = plume(source, convection, z, time);
        sections.push({
          x,
          y,
          radius: source.radius * (0.65 + 0.35 * activity),
          lift,
        });
      }
      continue;
    }
    if (height <= 0 || height >= 1600) continue;
    const rise = 1.5 + 0.3 * strength;
    // Narrow the search to pulses within one maximum half-depth.
    const first = Math.ceil((time + phase - (height + 128) / rise) / interval);
    const last = Math.floor(
      (time + phase - Math.max(0, height - 128) / rise) / interval,
    );
    for (let n = first; n <= last; n++) {
      const age = time + phase - n * interval;
      const climb = age * rise;
      const depth = Math.min(128, 72 + 0.32 * climb);
      const slice = clamp(1 - ((height - climb) / depth) ** 2);
      const fade =
        clamp(age / 12) * clamp(height / 30) * clamp((1600 - height) / 300);
      // Pulse the local updraft and width smoothly. Keep travel time and
      // the bubble's rise based on mean strength, independent of the pilot.
      const pulse = convection.pulse;
      const change = pulse
        ? pulse.amplitude * Math.sin((2 * Math.PI * age) / pulse.period)
        : 0;
      const lift = strength * (1 + change) * slice ** 2 * fade;
      if (lift <= 0) continue;
      // Transport by mean free wind and a midpoint estimate of valley
      // flow along the parcel path, independent of the pilot's position.
      let drift = convection.drift;
      if (valley) {
        const mid = add(base, drift, age / 2);
        mid.z += climb / 2;
        drift = add(drift, valleyWind(valley, mid, time - age / 2, seed));
      }
      const center = add(base, drift, age);
      const radius =
        (source.radius * (1 + change / 2) + 0.1 * Math.min(climb, 750)) *
        Math.sqrt(slice);
      sections.push({ x: center.x, y: center.y, radius, lift });
    }
  }
  return sections;
}

export function thermalVelocity(sections: readonly Section[], p: Vec) {
  let vertical = 0;
  for (const cell of sections) {
    const r = Math.hypot(p.x - cell.x, p.y - cell.y) / cell.radius;
    if (r < 1) vertical += cell.lift * (1 - r * r) ** 2;
    else if (r < rimRatio) {
      const f = (r - 1) / (rimRatio - 1);
      vertical -= cell.lift * 0.3 * (4 * f * (1 - f)) ** 2;
    }
  }
  return vertical;
}
