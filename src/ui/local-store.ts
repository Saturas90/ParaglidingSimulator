/** What one kind of result needs to be kept in IndexedDB. */
type Kind<Data, Entry> = {
  database: string;
  store: string;
  empty(): Data;
  /** Throws for stored values that must stay untouched. */
  parse(value: unknown): Data;
  add(data: Data, entry: Entry): void;
};

const waitMs = 3000;
const retryMs = [2000, 4000, 8000, 15000];
const tooSlow = Error("The database takes too long to answer");

/**
 * Waits for time in which the page runs. A heavy picture can hold a slow
 * computer for many seconds, and no answer of the database arrives meanwhile.
 * Such a stop uses up one step only.
 */
export async function runningTime(ms: number) {
  const step = 500;
  for (let left = ms; left > 0; left -= step)
    await new Promise((resolve) => setTimeout(resolve, Math.min(step, left)));
}

/** Tells the open page that results have been stored after all. */
export const stores = new EventTarget();

/**
 * Personal results under one key. A busy computer can take many seconds to
 * answer. Nobody waits that long for a page, but no result may be lost by it:
 * what has not been stored yet is tried again until it is.
 */
export class LocalStore<Data, Entry> {
  private readonly session: Data;
  private unsaved: Entry[] = [];
  private pending: Promise<unknown> = Promise.resolve();
  private opening?: Promise<IDBDatabase>;
  private timer?: ReturnType<typeof setTimeout>;
  private failures = 0;
  private failed = -1;
  private slow = false;

  constructor(
    private readonly kind: Kind<Data, Entry>,
    private readonly key: string[],
  ) {
    this.session = kind.empty();
  }

  async record(entry: Entry) {
    await this.enqueue(entry);
  }

  read() {
    return this.enqueue();
  }

  /**
   * Before the page goes away: one more attempt for what is still missing, and
   * further ones as long as the database is only slow.
   */
  async flush() {
    await this.pending;
    if (this.unsaved.length)
      do await this.read();
      while (this.unsaved.length && this.slow);
  }

  private async retry() {
    const { temporary } = await this.read();
    if (!temporary) stores.dispatchEvent(new Event("saved"));
  }

  private enqueue(entry?: Entry) {
    const asked = performance.now();
    const result = this.pending.then(async () => {
      if (entry !== undefined) {
        this.kind.add(this.session, entry);
        this.unsaved.push(entry);
      }
      clearTimeout(this.timer);
      // Whoever asked before the last failure has waited long enough.
      if (asked >= this.failed)
        try {
          const data = await this.transact(await this.open());
          this.unsaved = [];
          this.failures = 0;
          return { data, temporary: false };
        } catch (error) {
          this.slow = error === tooSlow;
          this.failed = performance.now();
          this.failures++;
        }
      if (this.unsaved.length) {
        const wait = retryMs[Math.min(this.failures, retryMs.length) - 1];
        this.timer = setTimeout(() => void this.retry(), wait);
      }
      // Until then only the results of this session are known.
      return { data: structuredClone(this.session), temporary: true };
    });
    this.pending = result;
    return result;
  }

  private async open() {
    const { database, store } = this.kind;
    this.opening ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(database, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(store);
      request.onsuccess = () => {
        const db = request.result;
        // A connection that came too late may wait here for its next use.
        db.onversionchange = () => db.close();
        resolve(db);
      };
      request.onerror = () => {
        this.opening = undefined;
        reject(request.error);
      };
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let slow = false;
    const patience = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        slow = true;
        reject(tooSlow);
      }, waitMs);
    });
    try {
      return await Promise.race([this.opening, patience]);
    } finally {
      clearTimeout(timer);
      // A slow request goes on and serves the next attempt. Starting over
      // each time might never succeed.
      if (!slow) this.opening = undefined;
    }
  }

  private async transact(db: IDBDatabase) {
    const { store, empty, parse, add } = this.kind;
    const entries = this.unsaved;
    try {
      // Read and append in one transaction so concurrent tabs keep all results.
      return await new Promise<Data>((resolve, reject) => {
        const tx = db.transaction(
          store,
          entries.length ? "readwrite" : "readonly",
        );
        const objects = tx.objectStore(store);
        // Distinguish a missing key from an invalid stored undefined value.
        const read = objects.getAll(this.key, 1);
        // Another writer may hold the store. Cancel before issuing any write,
        // so that a later attempt cannot store an entry twice. The reading
        // starts over each time and therefore gets more time after a failure.
        const patience = waitMs * Math.min(1 + this.failures, 3);
        const timer = setTimeout(() => {
          read.onsuccess = null;
          reject(tooSlow);
          if (read.readyState === "pending") tx.abort();
        }, patience);
        let data: Data;
        tx.onabort = () => {
          clearTimeout(timer);
          reject();
        };
        tx.oncomplete = () => resolve(data);
        read.onsuccess = () => {
          clearTimeout(timer);
          try {
            data = read.result.length ? parse(read.result[0]) : empty();
            for (const entry of entries) add(data, entry);
            if (entries.length) objects.put(parse(data), this.key);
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
}
