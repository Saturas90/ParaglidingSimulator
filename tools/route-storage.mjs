/* global indexedDB, IDBObjectStore, window, KeyboardEvent */
import assert from "node:assert/strict";
import { limit } from "./limits.mjs";

// The isolated profile holds a free flight in Fassatal and, for Monte Baldo,
// a free flight and one completed open route.
function stored(replacement) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("paragliding-simulator:routes");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(
        "attempts",
        replacement ? "readwrite" : "readonly",
      );
      const cursor = tx.objectStore("attempts").openCursor();
      let recent;
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (!row) return;
        if (!JSON.stringify(row.key).includes("monte-baldo"))
          return row.continue();
        recent = row.value;
        if (replacement) row.update(replacement);
      };
      tx.oncomplete = () => resolve(recent);
      tx.onabort = () => reject(tx.error);
      db.close();
    };
  });
}

// Another tab can hold the store for long, like the disk of a busy computer.
function hold() {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("paragliding-simulator:routes");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const attempts = open.result
        .transaction("attempts", "readwrite")
        .objectStore("attempts");
      const spin = () => {
        attempts.count().onsuccess = () => {
          if (!window.released) spin();
        };
      };
      spin();
      open.result.close();
      resolve();
    };
  });
}

export async function routeStorage(page) {
  const click = (action) =>
    page.locator('[data-action="' + action + '"]').click();
  const rows = page.locator(".route-history tbody tr");
  async function fly() {
    const requests = [];
    const track = (request) => requests.push(request);
    page.on("request", track);
    await click("planner");
    await page.locator('[data-kind="open"]').click();
    await page.locator('[data-sky="calm"]').click();
    await click("flyRoute");
    await page.evaluate(() => {
      const pause = new KeyboardEvent("keydown", { code: "KeyP" });
      Object.defineProperty(pause, "timeStamp", {
        value: performance.now() + 400000,
      });
      window.dispatchEvent(pause);
    });
    page.off("request", track);
    for (const request of requests)
      await (await request.response())?.finished();
  }

  await click("menu");
  const recent = await page.evaluate(stored);
  assert.equal(recent.length, 2);
  const [free, flight] = recent;
  assert.equal(free.outcome, "ended");
  assert.equal(free.plan.kind, "free");
  assert.equal(free.score.kind, "free");
  assert.equal(flight.score, null);
  assert.equal(flight.outcome, "success");
  assert.equal(flight.plan.kind, "open");
  assert.equal(flight.plan.points.length, 3);
  assert.deepEqual(Object.keys(flight).sort(), [
    "elapsed",
    "entry",
    "outcome",
    "plan",
    "reached",
    "score",
  ]);
  assert.deepEqual(Object.keys(flight.plan).sort(), [
    "hour",
    "kind",
    "minutes",
    "points",
    "radius",
    "weather",
  ]);

  // An open task cannot have a triangle's entry time. Preserve the whole row.
  const malformed = [...recent, { ...flight, entry: 0.5 }];
  await page.evaluate(stored, malformed);
  await fly();
  await click("logbook");
  await page
    .locator(".route-history .temporary")
    .waitFor({ timeout: limit(5000) });
  assert.equal(await rows.count(), 1);
  assert.deepEqual(await page.evaluate(stored), malformed);

  // Reload first, the game goes on trying to store the flight.
  await page.reload();
  await page.locator('[data-action="planner"]').waitFor();
  await page.evaluate(stored, recent);
  // A successful put is not durable until the enclosing transaction commits.
  // The flight of an aborted one is stored by the next attempt, once.
  const aborted = await page.evaluateHandle(() => {
    let injected = false;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (this.name === "attempts") {
        IDBObjectStore.prototype.put = put;
        request.addEventListener("success", () => {
          this.transaction.abort();
          injected = true;
        });
      }
      return request;
    };
    return () => injected;
  });
  await fly();
  await click("logbook");
  await rows.nth(2).waitFor({ timeout: limit(10000) });
  assert(await aborted.evaluate((check) => check()));
  assert.equal(await page.locator(".route-history .temporary").count(), 0);
  const repeated = await page.evaluate(stored);
  assert.equal(repeated.length, 3);
  assert.deepEqual(repeated.slice(0, 2), recent);

  // A flight that ends while the store is blocked is stored later by itself.
  const other = await page.context().newPage();
  await other.goto(new URL(page.url()).origin + new URL(page.url()).pathname);
  await other.evaluate(hold);
  await page.bringToFront();
  await fly();
  await click("logbook");
  await page
    .locator(".route-history .temporary")
    .waitFor({ timeout: limit(8000) });
  await other.evaluate(() => {
    window.released = true;
  });
  let late;
  for (let i = 0; i < limit(60) && late?.length !== 4; i++) {
    await page.waitForTimeout(500);
    late = await page.evaluate(stored);
  }
  assert.equal(late.length, 4);
  assert.deepEqual(late.slice(0, 3), repeated);
  await other.close();
}
