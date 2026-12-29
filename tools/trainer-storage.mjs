/* global indexedDB, IDBObjectStore, KeyboardEvent, window */
import assert from "node:assert/strict";
import { limit } from "./limits.mjs";

// Only the isolated browser test profile has been opened here.
function stored(replacement) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("paragliding-simulator:trainer");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(
        "levels",
        replacement ? "readwrite" : "readonly",
      );
      const cursor = tx.objectStore("levels").openCursor();
      let data;
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (!row) return;
        if (row.key.at(-1) !== "standard") return row.continue();
        data = row.value;
        if (replacement) row.update(replacement);
      };
      tx.oncomplete = () => resolve(data);
      tx.onabort = () => reject(tx.error);
      db.close();
    };
  });
}

export async function trainerStorage(page) {
  const click = (action) =>
    page.locator('[data-action="' + action + '"]').click();
  const counts = page.locator(".comparison tbody tr:first-child td");
  async function fly() {
    // The accelerated flight can end before lazy audio assets have loaded.
    const requests = [];
    const track = (request) => requests.push(request);
    page.on("request", track);
    await click("guided");
    await page.evaluate(() => {
      const pause = new KeyboardEvent("keydown", { code: "KeyP" });
      Object.defineProperty(pause, "timeStamp", {
        value: performance.now() + 91000,
      });
      window.dispatchEvent(pause);
    });
    page.off("request", track);
    for (const request of requests)
      await (await request.response())?.finished();
  }

  const report = await page.evaluate(stored);
  report.guided = {
    count: 11,
    gainSum: 110,
    bestGain: 0,
    coreSum: 0,
    bestCore: 0,
    recent: Array.from({ length: 10 }, () => ({ gain: 0, core: 0 })),
  };
  await page.evaluate(stored, report);
  await fly();
  await click("progress");
  await page.locator(".history .temporary").waitFor({ timeout: limit(5000) });
  assert.deepEqual(await counts.allTextContents(), ["1", "0"]);
  assert.deepEqual(await page.evaluate(stored), report);

  // Eleven 0.7 m gains are valid despite floating-point accumulation.
  const s = report.guided;
  s.bestGain = 0.7;
  for (const score of s.recent) score.gain = s.bestGain;
  s.gainSum = s.recent.reduce((sum, score) => sum + score.gain, s.bestGain);
  // Reload first, the game goes on trying to store the flight.
  await page.reload();
  await page.locator('[data-action="training"]').waitFor();
  await page.evaluate(stored, report);
  await click("training");
  await click("progress");
  await counts.first().waitFor();
  assert.deepEqual(await counts.allTextContents(), ["11", "3"]);

  // Abort after a successful put request but before the transaction commits.
  // The next attempt stores the result, once.
  const aborted = await page.evaluateHandle(() => {
    let injected = false;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      IDBObjectStore.prototype.put = put;
      request.addEventListener("success", () => {
        this.transaction.abort();
        injected = true;
      });
      return request;
    };
    return () => injected;
  });
  await fly();
  await click("progress");
  await counts.filter({ hasText: "12" }).waitFor({ timeout: limit(10000) });
  assert(await aborted.evaluate((check) => check()));
  assert.deepEqual(await counts.allTextContents(), ["12", "3"]);
  assert.equal(await page.locator(".history .temporary").count(), 0);
  assert.equal((await page.evaluate(stored)).guided.count, 12);
}
