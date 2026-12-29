import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LocalStore, runningTime, stores } from "../src/ui/local-store";

// The few parts of IndexedDB that the game uses, with delays and failures.
// The browser exercise repeats the important cases with the real one.
function database() {
  const rows = new Map<string, unknown>();
  const disk = { rows, opens: 0, openMs: 0, readMs: 0, abortCommits: 0 };
  function transaction(_store: string, mode: string) {
    let staged: [string, unknown] | undefined;
    let ended = false;
    const read = {
      readyState: "pending",
      result: [] as unknown[],
      onsuccess: null as null | (() => void),
    };
    const tx = {
      onabort: null as null | (() => void),
      oncomplete: null as null | (() => void),
      abort() {
        ended = true;
        setTimeout(() => tx.onabort?.());
      },
      objectStore: () => ({
        getAll(key: string[]) {
          setTimeout(() => {
            if (ended) return;
            const id = JSON.stringify(key);
            read.result = rows.has(id) ? [structuredClone(rows.get(id))] : [];
            read.readyState = "done";
            read.onsuccess?.();
            setTimeout(() => {
              if (ended) return;
              if (staged && disk.abortCommits-- > 0) return tx.abort();
              if (staged) rows.set(...staged);
              tx.oncomplete?.();
            });
          }, disk.readMs);
          return read;
        },
        put(value: unknown, key: string[]) {
          expect(mode).toBe("readwrite");
          staged = [JSON.stringify(key), structuredClone(value)];
        },
      }),
    };
    return tx;
  }
  vi.stubGlobal("indexedDB", {
    open() {
      disk.opens++;
      const request = {
        result: { transaction, close() {}, onversionchange: null },
        onsuccess: null as null | (() => void),
      };
      setTimeout(() => request.onsuccess?.(), disk.openMs);
      return request;
    },
  });
  return disk;
}

const key = ["area", "wing-B"];
const log = () =>
  new LocalStore<number[], number>(
    {
      database: "test",
      store: "numbers",
      empty: () => [],
      parse(value) {
        if (!Array.isArray(value)) throw Error("Malformed");
        return value as number[];
      },
      add: (data, entry) => void data.push(entry),
    },
    key,
  );
const saved = (disk: ReturnType<typeof database>) =>
  disk.rows.get(JSON.stringify(key));

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("stores results once and in order when the store opens slowly", async () => {
  const disk = database();
  disk.openMs = 10_000;
  const results = log();
  void results.record(1);
  void results.record(2);
  const early = results.read();
  await vi.advanceTimersByTimeAsync(3100);
  // No page waits longer for the disk, and nothing is lost meanwhile.
  expect(await early).toEqual({ data: [1, 2], temporary: true });
  expect(saved(disk)).toBeUndefined();
  await vi.advanceTimersByTimeAsync(27_000);
  expect(saved(disk)).toEqual([1, 2]);
  expect(disk.opens).toBe(1);
  disk.openMs = 0;
  void results.record(3);
  await vi.advanceTimersByTimeAsync(100);
  expect(saved(disk)).toEqual([1, 2, 3]);
  const later = log().read();
  await vi.advanceTimersByTimeAsync(100);
  expect(await later).toEqual({ data: [1, 2, 3], temporary: false });
});

it("keeps the results of another tab when it stores late", async () => {
  const disk = database();
  disk.readMs = 5000;
  const results = log();
  void results.record(1);
  await vi.advanceTimersByTimeAsync(4000);
  disk.rows.set(JSON.stringify(key), [7]);
  disk.readMs = 0;
  await vi.advanceTimersByTimeAsync(20_000);
  expect(saved(disk)).toEqual([7, 1]);
});

it("repeats an aborted commit without storing a result twice", async () => {
  const disk = database();
  disk.abortCommits = 2;
  const results = log();
  void results.record(1);
  await vi.advanceTimersByTimeAsync(100);
  expect(saved(disk)).toBeUndefined();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(saved(disk)).toEqual([1]);
  await vi.advanceTimersByTimeAsync(100_000);
  expect(saved(disk)).toEqual([1]);
});

it("stores what is missing before the page goes away", async () => {
  const disk = database();
  disk.abortCommits = 1;
  const results = log();
  void results.record(1);
  const left = results.flush();
  await vi.advanceTimersByTimeAsync(50);
  await left;
  expect(saved(disk)).toEqual([1]);
});

it("waits before the page goes away while the store is only slow", async () => {
  const disk = database();
  disk.openMs = 7000;
  const results = log();
  void results.record(1);
  let left = false;
  void results.flush().then(() => (left = true));
  await vi.advanceTimersByTimeAsync(6900);
  expect(left).toBe(false);
  await vi.advanceTimersByTimeAsync(300);
  expect(left).toBe(true);
  expect(saved(disk)).toEqual([1]);
});

it("does not count the time in which the page stands still", async () => {
  vi.useRealTimers();
  let over = false;
  const waiting = runningTime(1000).then(() => (over = true));
  const start = performance.now();
  while (performance.now() - start < 1200);
  // The timers that are due by now have had their turn.
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(over).toBe(false);
  await waiting;
});

it("does not hold the page back when there is no store at all", async () => {
  vi.stubGlobal("indexedDB", undefined);
  const results = log();
  void results.record(1);
  let left = false;
  void results.flush().then(() => (left = true));
  await vi.advanceTimersByTimeAsync(10);
  expect(left).toBe(true);
});

it("tells the open page once a late result is stored", async () => {
  const disk = database();
  disk.abortCommits = 1;
  const told = vi.fn();
  stores.addEventListener("saved", told, { once: true });
  const results = log();
  void results.record(1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(told).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(2000);
  expect(told).toHaveBeenCalledOnce();
  expect(saved(disk)).toEqual([1]);
});

it("never overwrites malformed results", async () => {
  const disk = database();
  disk.rows.set(JSON.stringify(key), "older format");
  const results = log();
  void results.record(1);
  await vi.advanceTimersByTimeAsync(200_000);
  const seen = results.read();
  await vi.advanceTimersByTimeAsync(100);
  expect(await seen).toEqual({ data: [1], temporary: true });
  expect(saved(disk)).toBe("older format");
});
