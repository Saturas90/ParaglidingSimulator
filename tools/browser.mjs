import { chromium } from "playwright";
import { preview } from "vite";
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
import { exercise, savedProgress, fassaFlight } from "./exercise.mjs";
import { trainerStorage } from "./trainer-storage.mjs";
import { routeStorage } from "./route-storage.mjs";
const base = process.env.VITE_BASE || "/ParaglidingSimulator/";
const server = await preview({ base, preview: { host: "127.0.0.1", port: 0 } });
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch({ channel: "chromium" });
try {
  await mkdir("test-results", { recursive: true });
  const context = await browser.newContext({
    viewport: { width: 1360, height: 768 },
  });
  const page = await context.newPage();
  const errors = [],
    resources = [];
  function monitor(tab) {
    tab.on("pageerror", (e) => {
      errors.push(e.message);
      console.log(e.message);
    });
    tab.on("console", (e) => {
      if (e.type() === "error") errors.push(e.text());
    });
    tab.on("requestfailed", (r) => errors.push(r.url()));
    tab.on("response", (r) => {
      if (!r.ok()) errors.push(r.url());
      resources.push(r.url());
    });
  }
  monitor(page);
  await page.goto(url);
  await exercise(page, "web");
  console.log(resources);
  assert(resources.every((u) => u.startsWith(url)));
  assert.deepEqual(
    resources.filter((u) => u.endsWith(".bin")).sort(),
    [
      "buildings.bin",
      "ortho.bin",
      "part-roofs.bin",
      "parts.bin",
      "profiles.bin",
      "roads.bin",
      "roofs.bin",
      "terrain-120.bin",
      "terrain-30.bin",
      "terrain-5.bin",
      "vegetation.bin",
    ].map((name) => url + "areas/monte-baldo/" + name),
  );
  await page.reload();
  await savedProgress(page);
  await fassaFlight(page);
  // Corrupt only a copy of the test profile, with its own resource cache.
  const isolated = await browser.newPage({
    storageState: await context.storageState({ indexedDB: true }),
  });
  monitor(isolated);
  await isolated.goto(url);
  await savedProgress(isolated);
  await trainerStorage(isolated);
  await routeStorage(isolated);
  await isolated.close();
  await page.goto(url + "?area=test");
  await page.getByText("Valley Lab").waitFor();
  await page.getByRole("button", { name: "Start flight" }).click();
  await page.locator("#hud").waitFor();
  assert.deepEqual(errors, []);
  console.log("Passed", url);
} finally {
  await browser.close();
  await server.close();
}
