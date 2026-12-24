import type { Frame } from "../sim/session";
import { decode, SoundChannel } from "./audio";
import beep from "./vario.wav?inline";

type Reading = Pick<Frame, "airborne" | "vario">;

// Hysteresis keeps a small fluctuation near the onset from repeatedly
// restarting the pulse train. Use the same signed m/s as the visual vario.
export function climbCue({ airborne, vario }: Reading, climbing: boolean) {
  if (!airborne || vario < (climbing ? 0.1 : 0.2)) return null;
  const climb = Math.min(6, vario);
  return {
    rate: 1.2 + 0.26 * climb,
    interval: 1 / (1.1 + 0.85 * climb),
  };
}

export class Vario extends SoundChannel<AudioBuffer> {
  private pulse?: { source: AudioBufferSourceNode; gain: GainNode };
  private last: number | null = null;
  constructor() {
    super(40);
  }

  protected load(context: AudioContext) {
    return decode(context, beep);
  }

  stop() {
    this.last = null;
    if (!this.pulse) return;
    const { source, gain } = this.pulse;
    this.pulse = undefined;
    const now = source.context.currentTime;
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(0, now + 0.008);
    source.stop(now + 0.008);
  }

  update(reading: Reading) {
    const ctx = this.context;
    if (
      !ctx ||
      !this.sample ||
      !this.volume ||
      this.unavailable ||
      ctx.state !== "running"
    )
      return;
    const cue = climbCue(reading, this.last !== null);
    if (!cue) return this.stop();
    // Pace by real audio time even at 64x. Do not queue future beeps or
    // play missed ones in a burst after a slow render frame.
    const now = ctx.currentTime;
    if (this.pulse || (this.last !== null && now - this.last < cue.interval))
      return;
    const source = ctx.createBufferSource();
    source.buffer = this.sample;
    source.playbackRate.value = cue.rate;
    const gain = ctx.createGain();
    gain.gain.value = this.volume / 100;
    source.connect(gain).connect(ctx.destination);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      if (this.pulse?.source === source) this.pulse = undefined;
    };
    source.start();
    this.pulse = { source, gain };
    this.last = now;
  }
}
