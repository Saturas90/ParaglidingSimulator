import { hz } from "../sim/input";
import { clamp } from "../sim/math";
import type { Frame } from "../sim/session";
import { decode, SoundChannel } from "./audio";

// All gains are relative to the edited clips. Left and right refer to
// the wing as seen by a forward-facing pilot, regardless of camera.
export function flightMix(s: Frame, previous?: Frame) {
  if (!s.airborne && !s.launch) return null;
  const speed = Math.hypot(s.speed, s.vario - s.wind.z);
  const air = clamp(speed / 18);
  // A spiral goes well beyond the speed and load of normal flight.
  const rush = clamp(speed / 18, 0, 1.45);
  const load = clamp(s.tension, 0, 3.5);
  const brake = (s.canopy.left + s.canopy.right) / 2;
  const steer = s.canopy.right - s.canopy.left;
  const { left, right } = s.inflation;
  const fill = (left + right) / 2;
  const fold = 1 - Math.min(left, right);
  const slack = 1 - clamp(load / 0.75);
  const loose = s.launch
    ? 4 * fill * (1 - fill)
    : Math.max(
        fold,
        slack,
        s.flow.frontal,
        s.flow.separation,
        s.flow.parachutal,
      );

  // Follow changes per simulated second, including reinflation. A paused
  // or restarted flight has no previous frame to produce a false impulse.
  const change = (side: "left" | "right") =>
    previous && s.tick > previous.tick
      ? clamp(
          (Math.abs(s.inflation[side] - previous.inflation[side]) * hz) /
            (2 * (s.tick - previous.tick)),
        )
      : 0;
  const dl = change("left"),
    dr = change("right");
  const motion = Math.max(dl, dr);
  const exposure = clamp(speed / 7);
  return {
    wind: {
      gain: 0.48 * rush ** 1.25,
      rate: 0.65 + 0.035 * Math.min(speed, 28),
      pan: 0,
    },
    lines: {
      gain:
        0.16 *
        clamp(speed / 14) *
        Math.sqrt(load / 2) *
        fill *
        (0.72 + 0.28 * brake),
      rate: 0.65 + 0.75 * air + 0.48 * Math.min(load, 2) + 0.22 * brake,
      pan: 0.4 * (steer + right - left),
    },
    fabric: {
      gain: Math.min(
        0.38,
        exposure * (fill * (0.013 + 0.09 * brake) + 0.29 * loose) +
          0.32 * motion,
      ),
      rate: 0.68 + 0.46 * air + 0.24 * motion,
      pan: clamp(
        0.8 * (left - right) + 0.52 * (dr - dl) + 0.16 * steer,
        -0.9,
        0.9,
      ),
    },
  };
}

type Mix = NonNullable<ReturnType<typeof flightMix>>;
type Clips = Record<keyof Mix, AudioBuffer>;

function playLoops(ctx: AudioContext, clips: Clips, volume: number) {
  const output = ctx.createGain();
  output.gain.value = volume / 100;
  output.connect(ctx.destination);
  const layers = (["wind", "lines", "fabric"] as const).map((name) => {
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    const pan = ctx.createStereoPanner();
    source.buffer = clips[name];
    source.loop = true;
    gain.gain.value = 0;
    source.connect(gain).connect(pan).connect(output);
    source.start();
    return { name, source, gain, pan };
  });
  return {
    mix(target: Mix) {
      const now = ctx.currentTime;
      for (const { name, source, gain, pan } of layers) {
        const layer = target[name];
        // Audio-time ramps avoid steps between display frames, especially
        // on rapid unloading or at high simulation rates.
        gain.gain.setTargetAtTime(
          layer.gain,
          now,
          name === "fabric" ? 0.035 : 0.075,
        );
        source.playbackRate.setTargetAtTime(layer.rate, now, 0.07);
        pan.pan.setTargetAtTime(layer.pan, now, 0.05);
      }
    },
    stop() {
      const now = ctx.currentTime;
      output.gain.setValueAtTime(output.gain.value, now);
      output.gain.linearRampToValueAtTime(0, now + 0.018);
      for (const { source } of layers) source.stop(now + 0.018);
    },
  };
}

export class FlightSound extends SoundChannel<Clips> {
  private loops?: ReturnType<typeof playLoops>;
  private previous?: Frame;

  constructor() {
    super(55);
  }

  protected async load(ctx: AudioContext) {
    const samples = await import("./flight-samples");
    const [wind, lines, fabric] = await Promise.all([
      decode(ctx, samples.wind),
      decode(ctx, samples.lines),
      decode(ctx, samples.fabric),
    ]);
    return { wind, lines, fabric };
  }

  update(s: Frame) {
    const ctx = this.context;
    if (
      !ctx ||
      !this.sample ||
      !this.volume ||
      this.unavailable ||
      ctx.state !== "running"
    )
      return;
    if (this.previous?.tick === s.tick) return;
    const target = flightMix(s, this.previous);
    if (!target) return this.stop();
    this.previous = s;
    this.loops ??= playLoops(ctx, this.sample, this.volume);
    this.loops.mix(target);
  }

  stop() {
    this.loops?.stop();
    this.loops = undefined;
    this.previous = undefined;
  }
}
