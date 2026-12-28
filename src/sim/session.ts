import {
  initial,
  step,
  type Contact,
  type Scenario,
  type State,
} from "./flight";
import { type Terrain } from "./area";
import { Clock, Keys, dt, hz, neutral, type Controls } from "./input";
import { mix, type Vec } from "./math";
import { atCanopy, sampleAtmosphere, type Weather } from "./air";
import { daySections } from "./thermal-day";
import type { Section } from "./thermals";
import { isWing, suspension, type Wing } from "./canopy";
import { readRotation } from "./rotation";
import { readParachutal } from "./manoeuvres";
export function snapshot(s: State) {
  return structuredClone(s);
}
export function restore(w: Terrain, s: State) {
  const base = initial(w, "flight");
  for (const k of ["format", "model", "dt", "profile", "area", "task"] as const)
    if (s[k] !== base[k]) throw Error("Incompatible flight");
  if (!isWing(s.wingClass)) throw Error("Incompatible flight");
  return snapshot(s);
}
const mapRange = 9000;
export function frame(s: State, w: Terrain, controls: Controls) {
  const { p, velocity } = s.pilot,
    {
      wind: air,
      lee,
      thermal,
      cells,
      valley,
    } = sampleAtmosphere(
      s.weather,
      atCanopy(s.weather) ? s.wing.p : p,
      s.tick * dt,
      w,
    );
  const canopy = Object.freeze({ ...s.canopy });
  const ground = w.surface(p.x, p.y);
  const { x, y, z } = ground.normal;
  const heading = s.heading + (s.launch?.turn ?? s.twist);
  const sin = Math.sin(heading),
    cos = Math.cos(heading);
  const hit = s.pilotHit;
  // Maps show thermals far beyond the ones the wing can feel. Their shapes
  // are only needed for a displayed frame, not at every tick.
  const { weather, tick } = s,
    at = s.wing.p;
  let visible: readonly Section[] | undefined;
  const contact =
    hit &&
    Object.freeze({
      age: (s.tick - hit.tick) * dt,
      distance: Math.hypot(p.x - hit.position.x, p.y - hit.position.y),
      normalSpeed: hit.normalSpeed,
      water: hit.water,
    });
  return Object.freeze({
    p: Object.freeze({ ...p }),
    wing: Object.freeze({ ...s.wing.p }),
    heading: s.heading,
    wind: Object.freeze({ ...air }),
    gust: s.weather.gust?.peak ?? 0,
    terrainWind: !!s.weather.terrain,
    thermal,
    convection: !!(weather.convection || weather.day),
    get cells() {
      return (visible ??= Object.freeze(
        (weather.day
          ? daySections(weather.day, at, tick * dt, mapRange)
          : cells
        ).map((cell) => Object.freeze(cell)),
      ));
    },
    valley: valley && Object.freeze(valley),
    lee,
    roll: s.roll,
    pitch: s.pitch,
    rollRate: s.rollRate,
    pitchRate: s.pitchRate,
    yawRate: s.yawRate,
    suspension: Object.freeze(suspension(s)),
    flow: Object.freeze({ ...s.flow }),
    launch: s.launch && Object.freeze({ ...s.launch }),
    runDistance: s.runDistance,
    takeoffTick: s.takeoffTick,
    rotation: Object.freeze(readRotation(s, air)),
    parachutal: Object.freeze(readParachutal(s, air)),
    airborne: !s.launch && !s.pilotHit && !s.wingHit,
    fill: s.fill,
    inflation: Object.freeze({ ...s.inflation }),
    tension: s.tension,
    canopy,
    controls: Object.freeze({ ...controls }),
    wingContact:
      s.wingHit &&
      Object.freeze({
        age: (s.tick - s.wingHit.tick) * dt,
        normalSpeed: s.wingHit.normalSpeed,
        water: s.wingHit.water,
      }),
    height: p.z - ground.height,
    // Velocity and downhill slope along the pilot's current axes.
    travel: Object.freeze({
      forward: velocity.x * sin + velocity.y * cos,
      right: velocity.x * cos - velocity.y * sin,
      grade: (x * sin + y * cos) / z,
      cross: (x * cos - y * sin) / z,
      contact,
    }),
    vario: velocity.z,
    ground: Math.hypot(velocity.x, velocity.y),
    speed: Math.hypot(velocity.x - air.x, velocity.y - air.y),
    tick: s.tick,
  });
}
export type Frame = ReturnType<typeof frame>;
export type TrackPoint = {
  tick: number;
  position: Readonly<Vec>;
  wind: Pick<Vec, "x" | "y">;
  vario: number | null;
};
export class Flight {
  state: State;
  clock = new Clock();
  // One entry per tick for replays.
  inputs: Controls[] = [];
  recording = true;
  events: Contact[] = [];
  track: TrackPoint[] = [];
  previous: Frame;
  current: Frame;
  constructor(
    readonly world: Terrain,
    scenario: Scenario,
    weather?: Weather,
    save?: State,
    wing?: Wing,
  ) {
    this.state = save
      ? restore(world, save)
      : initial(world, scenario, weather, undefined, wing);
    this.previous = this.current = frame(this.state, world, neutral());
  }
  advance(seconds: number, rate: number, read: (tick: number) => Controls) {
    const s = this.state;
    const alpha = this.clock.advance(seconds, rate, () => {
      if (s.finished) return;
      const input = { ...read(s.tick) };
      if (this.recording) this.inputs.push(input);
      this.previous = this.current;
      step(s, input, this.world);
      this.current = frame(s, this.world, input);
      for (const event of [s.wingHit, s.pilotHit])
        if (event && event.tick >= s.tick - 1 && !this.events.includes(event))
          this.events.push(event);
      if (s.tick % 60 === 0) {
        const { p, wind, airborne, vario } = this.current;
        this.track.push({
          tick: s.tick,
          position: p,
          wind: { x: wind.x, y: wind.y },
          vario: airborne ? vario : null,
        });
      }
    });
    const { previous: a, current: b } = this;
    // The terrain solver supports this exact fabric shape and position.
    // Interpolating only its centre can put the displayed skin below ground.
    if (!a.airborne || !b.airborne) return b;
    return Object.freeze({
      ...b,
      p: Object.freeze(mix(a.p, b.p, alpha)),
      wing: Object.freeze(mix(a.wing, b.wing, alpha)),
      heading: a.heading + alpha * (b.heading - a.heading),
    });
  }
}
// DOM timestamps and rAF use the same monotonic time origin. Always finish
// the interval with the OLD controls and scale before applying an event.
export class KeyboardFlight {
  readonly keys: Keys;
  private analog?: Pick<Controls, "left" | "right" | "weight">;
  rate = 1;
  private paused = false;
  constructor(
    public flight: Flight,
    private last: number,
    private readonly endTick = Infinity,
  ) {
    this.keys = new Keys(flight.state.wingClass === "A");
  }
  advanceTo(ms: number) {
    if (this.paused) return this.flight.current;
    // Clip the last input interval as well as the last display frame.
    const remaining = Math.max(0, this.endTick - this.flight.state.tick);
    const elapsed = Math.min(
      Math.max(0, ms - this.last) / 1000,
      remaining / (hz * this.rate),
    );
    this.last = Math.max(ms, this.last);
    return this.flight.advance(elapsed, this.rate, () => {
      const keys = this.keys.read();
      return this.analog ? { ...keys, ...this.analog } : keys;
    });
  }
  // The new reading belongs to subsequent ticks, including ticks advanced
  // by a key or a collapse slider event before the next display frame.
  sample(ms: number, axes: Pick<Controls, "left" | "right" | "weight">) {
    const state = this.advanceTo(ms);
    if (!this.paused) this.analog = { ...axes };
    return state;
  }
  input(ms: number, code: string, down: boolean) {
    this.advanceTo(ms);
    if (code === "KeyT") {
      if (down) this.rate = this.rate === 64 ? 1 : this.rate * 4;
    } else if (code === "KeyX") {
      // Latch even a tap shorter than one physics tick.
      if (down) this.keys.turnRequested = true;
    } else if (down) this.keys.held.add(code);
    else this.keys.held.delete(code);
  }
  disturb(ms: number, value: number | null) {
    this.advanceTo(ms);
    this.keys.disturbance = value;
  }
  grip(ms: number, axes: Keys["grip"]) {
    this.advanceTo(ms);
    if (!this.paused) this.keys.grip = axes;
  }
  pause(ms: number) {
    this.advanceTo(ms);
    this.keys.clear();
    this.analog = undefined;
    this.paused = true;
  }
  // Let time pass without flying, keeping the keys that are held.
  wait(ms: number) {
    this.last = ms;
  }
  resume(ms: number) {
    this.paused = false;
    this.keys.clear();
    this.last = ms;
  }
}
