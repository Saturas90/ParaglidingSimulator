import { z } from "zod";
import type { Terrain } from "../sim/area";
import { hz } from "../sim/input";
import {
  maxPoints,
  outcomes,
  planIssue,
  planSchema,
  routePoints,
  isScored,
  type RouteResult,
} from "../sim/route";
import { xcKinds, xcPoints } from "../sim/xc-score";

const limit = 30;
const result = z.strictObject({
  plan: planSchema,
  outcome: z.enum(outcomes),
  elapsed: z.number().nonnegative(),
  reached: z.int().nonnegative(),
  entry: z
    .number()
    .min(0.5)
    .refine((t) => Number.isInteger(t * 2))
    .nullable(),
  score: z
    .strictObject({
      kind: z.enum(xcKinds),
      metres: z.int().positive(),
      points: z.number().positive(),
    })
    .refine(({ kind, metres, points }) => points === xcPoints(kind, metres))
    .nullable(),
});
const incoming = result.strip();
const history = z.array(result);

// IndexedDB can also hold sparse arrays and arrays with extra properties.
// Bound their size before parsing and don't silently discard unknown fields.
function plainList(value: unknown, max: number) {
  if (
    !Array.isArray(value) ||
    value.length > max ||
    Object.keys(value).length !== value.length
  )
    throw Error("Invalid route history");
  return value;
}

function stored(value: unknown) {
  const rows = plainList(value, limit);
  for (const row of rows)
    for (const point of plainList(row?.plan?.points, maxPoints))
      plainList(point, 2);
  return history.parse(rows);
}

function valid(world: Terrain, attempt: RouteResult) {
  const { plan, outcome, reached, entry, elapsed, score } = attempt;
  if (planIssue(world, plan)) return false;
  // No wing covers more than 40 m of ground in a second.
  if (score && (!isScored(plan) || score.metres > 40 * elapsed)) return false;
  const total = routePoints(plan).length;
  if (plan.kind === "free" ? reached > 0 : reached > total) return false;
  if ((outcome === "success") !== (total > 0 && reached === total))
    return false;
  if ((entry !== null) !== (plan.kind === "triangle" && reached > 0))
    return false;
  // Each target requires a distinct sample. Contact can occur between ticks.
  const earliest = entry === null ? reached / 2 : entry + (reached - 1) / 2;
  const end = plan.minutes * 60;
  if (elapsed < earliest || elapsed > end) return false;
  switch (outcome) {
    case "success":
      return Number.isInteger(elapsed * 2);
    case "timeout":
      return elapsed === end;
    case "outside":
    case "ended":
      return elapsed > earliest && Math.round(elapsed * hz) / hz === elapsed;
    case "contact":
      return true;
  }
}

function append(recent: RouteResult[], attempt: RouteResult) {
  recent.push(attempt);
  if (recent.length > limit) recent.shift();
}

const store = "attempts";
const waitMs = 3000;
function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("paragliding-simulator:routes", 1);
    // An open can be queued behind a blocked upgrade in another tab.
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

async function persisted(world: Terrain, key: string[], attempt?: RouteResult) {
  const db = await openDatabase();
  try {
    return await new Promise<RouteResult[]>((resolve, reject) => {
      // Read and append in one transaction so concurrent tabs retain both flights.
      const tx = db.transaction(store, attempt ? "readwrite" : "readonly");
      const attempts = tx.objectStore(store);
      // Distinguish a missing key from an invalid stored undefined value.
      const read = attempts.getAll(key, 1);
      const timer = setTimeout(() => {
        read.onsuccess = null;
        reject();
        if (read.readyState === "pending") tx.abort();
      }, waitMs);
      let recent: RouteResult[];
      tx.onabort = () => {
        clearTimeout(timer);
        reject();
      };
      tx.oncomplete = () => resolve(recent);
      read.onsuccess = () => {
        clearTimeout(timer);
        try {
          recent = read.result.length ? stored(read.result[0]) : [];
          if (recent.some((r) => !valid(world, r))) return tx.abort();
          if (attempt) {
            append(recent, attempt);
            attempts.put(recent, key);
          }
        } catch {
          tx.abort();
        }
      };
    });
  } finally {
    db.close();
  }
}

export class RouteHistory {
  private readonly scope: string[];
  private readonly session: RouteResult[] = [];
  private temporary = false;
  private pending = Promise.resolve();

  constructor(
    private readonly world: Terrain,
    scope: readonly string[],
  ) {
    this.scope = [...scope];
  }

  record(attempt: RouteResult): Promise<void> {
    const parsed = incoming.safeParse(attempt);
    if (parsed.success && valid(this.world, parsed.data))
      this.enqueue(parsed.data);
    return this.pending;
  }

  read() {
    return this.enqueue();
  }

  private enqueue(attempt?: RouteResult) {
    const next = this.pending.then(async () => {
      if (attempt) append(this.session, attempt);
      if (!this.temporary) {
        try {
          const recent = await persisted(this.world, this.scope, attempt);
          return { recent, temporary: false };
        } catch {
          // Keep this session's own flights. Never write a stale copy back.
          this.temporary = true;
        }
      }
      return { recent: structuredClone(this.session), temporary: true };
    });
    this.pending = next.then(() => {});
    return next;
  }
}
