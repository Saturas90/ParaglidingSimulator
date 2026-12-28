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

export async function routeStorage(page) {
  const click = (action) =>
    page.locator('[data-action="' + action + '"]').click();
  async function sessionFlight(expected) {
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
    await click("logbook");
    await page
      .locator(".route-history .temporary")
      .waitFor({ timeout: limit(5000) });
    assert.equal(await page.locator(".route-history tbody tr").count(), 1);
    assert.deepEqual(await page.evaluate(stored), expected);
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
  await sessionFlight(malformed);

  await page.evaluate(stored, recent);
  await page.reload();
  // A successful put is not durable until the enclosing transaction commits.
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
  await sessionFlight(recent);
  assert(await aborted.evaluate((check) => check()));
}
