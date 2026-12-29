import { z } from "zod";
import { centering, type Level } from "../sim/centering";
import type { Trial } from "./centering";
import { LocalStore } from "./local-store";

const limit = 10;
const core = z.number().min(0).max(centering.seconds).multipleOf(0.5);
const sample = z.strictObject({
  gain: z.number().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER),
  core,
});
const incoming = sample.strip();
type Sample = z.infer<typeof sample>;
type Attempt = { mode: Trial; score: Sample };

const summary = z.strictObject({
  count: z.int().nonnegative(),
  gainSum: z.number(),
  coreSum: z.number().nonnegative().multipleOf(0.5),
  bestGain: sample.shape.gain,
  bestCore: core,
  recent: z.array(sample).max(limit),
});
export type Series = z.infer<typeof summary>;

function empty(): Series {
  return {
    count: 0,
    gainSum: 0,
    coreSum: 0,
    bestGain: 0,
    bestCore: 0,
    recent: [],
  };
}

function append(s: Series, score: Sample) {
  s.bestGain = s.count ? Math.max(s.bestGain, score.gain) : score.gain;
  s.bestCore = Math.max(s.bestCore, score.core);
  s.gainSum += score.gain;
  s.coreSum += score.core;
  s.count++;
  s.recent.push(score);
  if (s.recent.length > limit) s.recent.shift();
}

const series = summary.refine((s) => {
  if (s.recent.length !== Math.min(s.count, limit)) return false;
  const known = empty();
  for (const score of s.recent) append(known, score);
  const older = s.count - known.count;
  if (!older)
    return (
      s.gainSum === known.gainSum &&
      s.coreSum === known.coreSum &&
      s.bestGain === known.bestGain &&
      s.bestCore === known.bestCore
    );
  const earlierCore = s.coreSum - known.coreSum;
  // An all-time best missing from the last ten must occur among the older flights.
  const lowest =
    s.bestGain > known.bestGain
      ? s.bestGain + (older - 1) * Number.MIN_SAFE_INTEGER
      : older * Number.MIN_SAFE_INTEGER;
  const highest = older * s.bestGain;
  // Allow for repeated addition in the older sum, then replay the known tail
  // in its original order to avoid cancellation when subtracting two totals.
  const error = older * Number.EPSILON;
  const total = (initial: number) =>
    s.recent.reduce((sum, score) => sum + score.gain, initial);
  return (
    Math.abs(s.gainSum) <= s.count * Number.MAX_SAFE_INTEGER &&
    s.bestGain >= known.bestGain &&
    s.gainSum >= total(lowest - Math.abs(lowest) * error) &&
    s.gainSum <= total(highest + Math.abs(highest) * error) &&
    s.bestCore >= known.bestCore &&
    earlierCore >= (s.bestCore > known.bestCore ? s.bestCore : 0) &&
    earlierCore <= older * s.bestCore
  );
});
const history = z.strictObject({ guided: series, plain: series });
type History = z.infer<typeof history>;

export class TrainerProgress {
  private readonly scope: string[];
  private readonly levels = new Map<Level, LocalStore<History, Attempt>>();

  constructor(scope: readonly string[]) {
    this.scope = [...scope];
  }

  private level(level: Level) {
    let log = this.levels.get(level);
    if (!log) {
      log = new LocalStore(
        {
          database: "paragliding-simulator:trainer",
          store: "levels",
          empty: () => ({ guided: empty(), plain: empty() }),
          parse: (value) => history.parse(value),
          add: (data, { mode, score }) => append(data[mode], score),
        },
        [...this.scope, level],
      );
      this.levels.set(level, log);
    }
    return log;
  }

  async record(level: Level, mode: Trial, sample: Sample) {
    const score = incoming.safeParse(sample);
    if (score.success && (mode === "guided" || mode === "plain"))
      await this.level(level).record({ mode, score: score.data });
  }

  async read(level: Level) {
    const { data, temporary } = await this.level(level).read();
    return { ...data, temporary };
  }

  async flush() {
    await Promise.all([...this.levels.values()].map((log) => log.flush()));
  }
}
