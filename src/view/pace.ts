import type { Quality } from "./atmosphere";

// How finely a small high-density screen is drawn. The ratio is relative to
// CSS pixels, the pixel limit also covers tablets.
export type Detail = { quality: Quality; ratio: number; pixels: number };
export const touchDetail: Record<Quality, Detail> = {
  low: { quality: "low", ratio: 1.3, pixels: 800000 },
  medium: { quality: "medium", ratio: 1.7, pixels: 1300000 },
  high: { quality: "high", ratio: 2, pixels: 1900000 },
  ultra: { quality: "ultra", ratio: 3, pixels: 3600000 },
};
export const steps: readonly Detail[] = [
  { quality: "medium", ratio: 2, pixels: 1600000 },
  { quality: "medium", ratio: 1.5, pixels: 1000000 },
  { quality: "low", ratio: 1.4, pixels: 850000 },
  { quality: "low", ratio: 1.1, pixels: 550000 },
  { quality: "low", ratio: 0.85, pixels: 330000 },
  { quality: "low", ratio: 0.65, pixels: 200000 },
];

// The speed of a phone cannot be queried, so the time between pictures
// decides. A step that was too slow is not tried again, which keeps the
// sharpness from swinging back and forth.
export class Pace {
  private step = 1;
  private best = 0;
  private times: number[] = [];
  private elapsed = 0;
  private smooth = 0;
  private settled = false;
  /** Forget which steps were too slow. */
  restart() {
    this.best = 0;
    this.reset();
  }
  get detail() {
    return steps[this.step];
  }
  reset() {
    this.times = [];
    this.elapsed = 0;
    this.smooth = 0;
    this.settled = false;
  }
  /** Takes the milliseconds since the last picture, reports a new step. */
  sample(ms: number) {
    this.times.push(ms);
    this.elapsed += ms;
    // Three pictures are enough where each of them takes a second.
    if (this.times.length < 3 || this.elapsed < (this.settled ? 1500 : 500))
      return false;
    if (!this.settled) {
      // The first pictures after a change still load textures or programs.
      this.times = [];
      this.elapsed = 0;
      this.settled = true;
      return false;
    }
    const typical = this.times.sort((a, b) => a - b)[this.times.length >> 1];
    this.times = [];
    this.elapsed = 0;
    const before = this.step;
    if (typical > 36) {
      this.step = Math.min(steps.length - 1, before + (typical > 75 ? 2 : 1));
      this.best = Math.min(steps.length - 1, before + 1);
      this.smooth = 0;
    } else if (typical < 20 && before > this.best) {
      if (++this.smooth >= 3) this.step--;
    } else this.smooth = 0;
    if (this.step === before) return false;
    this.reset();
    return true;
  }
}
