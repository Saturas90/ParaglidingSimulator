import { z } from "zod";
import { centering, type Level } from "../sim/centering";
import type { Trial } from "./centering";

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

const store = "levels";
const waitMs = 3000;
function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("paragliding-simulator:trainer", 1);
    // An open queued behind another tab's upgrade can stall without a blocked event.
    const timer = setTimeout(fail, waitMs);
    function fail() {
      clearTimeout(timer);
      request.onupgradeneeded = () => request.transaction?.abort();
      request.onsuccess = () => request.result.close();
      reject();
    }
    request.onerror = request.onblocked = fail;
    request.onupgradeneeded = () => request.result.createObjectStore(store);
    request.onsuccess = () => {
      clearTimeout(timer);
      resolve(request.result);
    };
  });
}

async function persisted(key: string[], attempt?: Attempt) {
  const db = await openDatabase();
  try {
    // Keep the entire read-modify-write inside one transaction across tabs.
    return await new Promise<History>((resolve, reject) => {
      const tx = db.transaction(store, attempt ? "readwrite" : "readonly");
      const levels = tx.objectStore(store);
      const read = levels.getAll(key, 1);
      // Another writer may hold the store. Cancel before issuing any write.
      const timer = setTimeout(() => {
        read.onsuccess = null;
        reject();
        if (read.readyState === "pending") tx.abort();
      }, waitMs);
      let data: History;
      tx.onabort = () => {
        clearTimeout(timer);
        reject();
      };
      tx.oncomplete = () => resolve(data);
      read.onsuccess = () => {
        clearTimeout(timer);
        try {
          data = read.result.length
            ? history.parse(read.result[0])
            : { guided: empty(), plain: empty() };
          if (attempt) {
            append(data[attempt.mode], attempt.score);
            levels.put(history.parse(data), key);
          }
        } catch {
          // Leave malformed or incompatible records intact.
          tx.abort();
        }
      };
    });
  } finally {
    db.close();
  }
}

export class TrainerProgress {
  private readonly scope: string[];
  private readonly session = new Map<Level, History>();
  private readonly temporary = new Set<Level>();
  private pending = Promise.resolve();

  constructor(scope: readonly string[]) {
    this.scope = [...scope];
  }

  record(level: Level, mode: Trial, sample: Sample): Promise<void> {
    const score = incoming.safeParse(sample);
    if (score.success && (mode === "guided" || mode === "plain"))
      this.enqueue(level, { mode, score: score.data });
    return this.pending;
  }

  read(level: Level) {
    return this.enqueue(level);
  }

  private enqueue(level: Level, attempt?: Attempt) {
    const result = this.pending.then(async () => {
      const session = this.session.get(level) ?? {
        guided: empty(),
        plain: empty(),
      };
      if (attempt) append(session[attempt.mode], attempt.score);
      this.session.set(level, session);
      if (!this.temporary.has(level)) {
        try {
          const saved = await persisted([...this.scope, level], attempt);
          return { ...saved, temporary: false };
        } catch {
          // Stay session-only for this level. Never write a stale copy back later.
          this.temporary.add(level);
        }
      }
      return { ...structuredClone(session), temporary: true };
    });
    this.pending = result.then(() => {});
    return result;
  }
}
