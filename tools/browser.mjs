import { chromium } from "playwright";
import { preview } from "vite";
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
import { exercise } from "./exercise.mjs";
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
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.log(e.message);
  });
  page.on("console", (e) => {
    if (e.type() === "error") errors.push(e.text());
  });
  page.on("requestfailed", (r) => errors.push(r.url()));
  page.on("response", (r) => {
    if (!r.ok()) errors.push(r.url());
    resources.push(r.url());
  });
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
