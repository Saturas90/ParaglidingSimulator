import { center, type Terrain } from "./area";
import { areaWeather, practiceWeather, type Weather } from "./air";
import { hz } from "./input";
import { add, forward, rad, v, type Vec } from "./math";
import type { Flight } from "./session";
import { fullStrength } from "./thermal-day";
import { cloudBase, cycle, cycleAngle, plume } from "./thermals";

// The sky of the free cross-country flights: every trigger of the area works
// at its time of day. In changing weather the wind swings and the thermals
// lean and breathe with it.
export function daySky(world: Terrain, hour: number, changing = false) {
  const heading = world.area.scenarios.flight.heading * rad;
  return areaWeather(world, {
    speed: 0.55,
    from: 0,
    gust: 0,
    thermals: fullStrength,
    valley: 0,
    hour,
    ...(changing ? { shift: add(v(), forward(heading + 2.25), 2.2) } : {}),
  });
}

export const task = {
  id: "baldo-cloud-run@1",
  gain: 65,
  radius: 220,
  goalRadius: 150,
  goalHeight: 1650,
  seconds: 900,
} as const;

export function crossCountry(world: Terrain) {
  if (world.area.id !== "monte-baldo" || world.area.version !== 2) return;
  const start = world.area.scenarios.flight;
  const heading = start.heading * rad;
  const wind = practiceWeather(heading, { speed: 0.55, from: 0, gust: 0 });
  const drift = wind.wind;
  // Distance along the launch axis, period, first peak, radius, peak lift.
  const sources = [
    [355, 210, 45, 154, 4.5],
    [1490, 245, 190, 149, 5],
    [2600, 225, 335, 145, 5.2],
  ].map(([distance, interval, peak, radius, strength]) => {
    const base = add(v(...start.at), forward(heading), distance);
    base.z = world.surface(base.x, base.y).height;
    return { base, interval, phase: -peak, radius, strength, cyclic: true };
  });
  const convection = { sources, drift };
  const weather: Weather = { ...wind, convection };
  // Fix the task cylinders at launch-altitude cuts. The actual lift is
  // displaced with height and can disappear before a pilot gets there.
  const stations = sources.map((source) => {
    const { x, y } = plume(source, convection, start.altitude);
    return { x, y, z: world.surface(x, y).height, radius: task.radius };
  });
  const goal = {
    ...center(world.area.task.polygon),
    z: task.goalHeight,
    radius: task.goalRadius,
  };
  return {
    weather,
    stations,
    goal,
    clouds(time: number) {
      return sources.map((source) => ({
        ...plume(source, convection, cloudBase),
        z: cloudBase,
        activity: cycle(source, time),
        growing: Math.sin(cycleAngle(source, time)) < 0,
      }));
    },
  };
}

export type Course = NonNullable<ReturnType<typeof crossCountry>>;
type Sample = { tick: number; position: Readonly<Vec> };
export type Checkpoint = Vec & { radius: number };
export function distanceTo(a: Vec, b: Vec) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// Consume the existing 2 Hz track exactly once, including all the samples
// crossed during a long frame or an accelerated keyboard event.
export class Attempt {
  readonly passes: { tick: number; gain: number; altitude: number }[] = [];
  private next = 0;
  private low = Infinity;
  private completedVisit?: { station: Checkpoint; low: number };
  gain = 0;
  outcome?: "success" | "low" | "timeout" | "contact" | "outside";
  last: Sample;
  constructor(
    readonly route: Course,
    start: Vec,
  ) {
    this.last = { tick: 0, position: start };
  }
  get target(): Checkpoint {
    return this.route.stations[this.passes.length] ?? this.route.goal;
  }
  update({ state, track }: Pick<Flight, "state" | "track">) {
    if (this.outcome) return;
    const deadline = task.seconds * hz;
    for (; this.next < track.length; this.next++) {
      const sample = track[this.next];
      if (sample.tick > deadline) break;
      if (sample.vario === null) {
        this.outcome = "contact";
        return;
      }
      if (state.outside && sample.tick === state.tick) {
        this.outcome = "outside";
        return;
      }
      this.last = sample;
      const { tick, position: p } = sample;
      // Guide the pilot to the next station immediately, but retain the
      // highest point reached before leaving this visit for the debrief.
      if (this.completedVisit) {
        const { station, low } = this.completedVisit;
        const peak = this.passes.at(-1)!;
        if (distanceTo(p, station) > station.radius)
          this.completedVisit = undefined;
        else if (p.z > peak.altitude) {
          peak.tick = tick;
          peak.altitude = p.z;
          peak.gain = p.z - low;
        }
      }
      const target = this.target;
      if (distanceTo(p, target) > target.radius) {
        this.low = Infinity;
        this.gain = 0;
      } else if (target === this.route.goal) {
        this.outcome = p.z >= task.goalHeight ? "success" : "low";
        return;
      } else {
        this.low = Math.min(this.low, p.z);
        this.gain = p.z - this.low;
        if (this.gain >= task.gain) {
          this.passes.push({ tick, gain: this.gain, altitude: p.z });
          this.completedVisit = { station: target, low: this.low };
          this.low = Infinity;
          this.gain = 0;
        }
      }
    }
    if (state.outside) this.outcome = "outside";
    else if (state.pilotHit || state.wingHit) this.outcome = "contact";
    else if (state.tick >= deadline) this.outcome = "timeout";
  }
}
