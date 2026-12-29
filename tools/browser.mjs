/* global document */
import { chromium } from "playwright";
import { preview } from "vite";
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
import {
  backDuringFlight,
  chooseArea,
  exercise,
  failedLoad,
  savedProgress,
  fassaFlight,
  regionFlight,
} from "./exercise.mjs";
import bassano from "./bassano.json" with { type: "json" };
import nebelhorn from "./nebelhorn.json" with { type: "json" };
import { trainerStorage } from "./trainer-storage.mjs";
import { routeStorage } from "./route-storage.mjs";
import { halveResolution, limit, software } from "./limits.mjs";
const base = process.env.VITE_BASE || "/ParaglidingSimulator/";
const server = await preview({ base, preview: { host: "127.0.0.1", port: 0 } });
const url = server.resolvedUrls.local[0];
// Mesa draws a picture about three times faster than Chromium's own software
// renderer.
const browser = await chromium.launch({
  channel: "chromium",
  args: software ? ["--use-angle=gl-egl", "--ignore-gpu-blocklist"] : [],
});
// Shows in the log of a stopped run how far it came and what took how long.
const started = Date.now();
const step = (label) =>
  console.log(`${((Date.now() - started) / 60000).toFixed(1)} min: ${label}`);
try {
  await mkdir("test-results", { recursive: true });
  const context = await browser.newContext({
    viewport: { width: 1360, height: 768 },
  });
  const page = await context.newPage();
  console.log(
    "Renderer",
    await page.evaluate(() => {
      const gl = document.createElement("canvas").getContext("webgl2");
      const info = gl?.getExtension("WEBGL_debug_renderer_info");
      return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "unknown";
    }),
  );
  const errors = [],
    resources = [];
  function monitor(tab) {
    tab.setDefaultTimeout(limit(30000));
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
  step("choice of area");
  await page.goto(url);
  await page.locator(".area-card").first().waitFor();
  await page.screenshot({ path: "test-results/web-areas.png" });
  // The start page has to stay light: neither the game nor area data.
  assert(!resources.some((u) => /\/areas\/|\/game-/.test(u)));
  await chooseArea(page, "monte-baldo", "Monte Baldo");
  assert(resources.some((u) => u.includes("/game-")));
  // The back button returns to the choice, forward to the same area.
  await page.goBack();
  await page.locator(".area-card").first().waitFor();
  await page.goForward();
  step("Monte Baldo");
  await exercise(page, "web");
  if (software) await context.addInitScript(halveResolution);
  console.log(resources);
  assert(resources.every((u) => u.startsWith(url)));
  assert.deepEqual(
    [...new Set(resources.filter((u) => u.endsWith(".bin")))].sort(),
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
  step("results after a reload");
  await page.reload();
  await savedProgress(page);
  step("Fassatal");
  await fassaFlight(page);
  step("Bassano");
  await regionFlight(page, bassano, "Bassano", "Tappeti", "web");
  step("Nebelhorn");
  await regionFlight(page, nebelhorn, "Nebelhorn", "Probst", "web");
  step("back button during a flight");
  await backDuringFlight(page, "nebelhorn", "Nebelhorn");
  step("failed load");
  // Its errors are intended, so this page is not monitored.
  const offline = await browser.newPage();
  if (software) await offline.addInitScript(halveResolution);
  offline.setDefaultTimeout(limit(30000));
  await failedLoad(offline, url);
  await offline.close();
  // Corrupt only a copy of the test profile, with its own resource cache.
  const profile = await browser.newContext({
    storageState: await context.storageState({ indexedDB: true }),
  });
  const isolated = await profile.newPage();
  if (software) await isolated.addInitScript(halveResolution);
  monitor(isolated);
  await isolated.goto(url + "?area=monte-baldo");
  await savedProgress(isolated);
  step("storage of the trainer");
  await trainerStorage(isolated);
  step("storage of the flights");
  await routeStorage(isolated);
  await profile.close();
  step("test area");
  await page.goto(url + "?area=test");
  await page.getByText("Valley Lab").waitFor();
  await page.getByRole("button", { name: "Start flight" }).click();
  await page.locator("#hud").waitFor();
  assert.deepEqual(errors, []);
  step("done");
  console.log("Passed", url);
} finally {
  await browser.close();
  await server.close();
}
