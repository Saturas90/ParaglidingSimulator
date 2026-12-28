import { chromium } from "playwright";
import { once } from "node:events";
import { createServer } from "node:net";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { resolve, join } from "node:path";
import {
  mkdir,
  mkdtemp,
  copyFile,
  readFile,
  readdir,
  rename,
} from "node:fs/promises";
import assert from "node:assert/strict";
import {
  chooseArea,
  exercise,
  savedProgress,
  fassaFlight,
  regionFlight,
} from "./exercise.mjs";
import bassano from "./bassano.json" with { type: "json" };
import nebelhorn from "./nebelhorn.json" with { type: "json" };

// Complementary test on a development host. CDP and a rejecting proxy
// cannot establish a disconnected, clean Windows installation.
const logs = resolve(".gate-logs/ISSUE-0002");
await mkdir(logs, { recursive: true });
const run = await mkdtemp(join(logs, "check-exe-"));
const profile = join(run, "empty-profile"),
  exe = "ParaglidingSimulator.exe";
const first = join(run, "first", exe);
const checksum = (
  await readFile(join("release", exe + ".sha256"), "utf8")
).trim();
await mkdir("test-results", { recursive: true });
await mkdir(profile);
assert.deepEqual(await readdir(profile), []);
console.log("New profile and isolated portable test", run);

// Refuse proxied connections from process launch, before CDP can attach.
// Never forward traffic or change system proxy settings.
let attempts = 0;
const reject = createServer((socket) => {
  attempts++;
  socket.destroy();
});
reject.listen(0, "127.0.0.1");
await once(reject, "listening");
try {
  for (const folder of ["first", "moved"]) await launch(folder);
  assert.equal(attempts, 0, "Unexpected connection to the rejecting proxy");
  console.log("Proxy connections", attempts);
} finally {
  reject.close();
}

async function launch(folder) {
  const dir = join(run, folder);
  await mkdir(dir);
  const file = join(dir, exe);
  if (folder === "first") await copyFile(join("release", exe), file);
  else {
    await rename(first, file);
    assert(!(await readdir(join(run, "first"))).includes(exe));
  }
  assert.deepEqual(await readdir(dir), [exe]);
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  assert.equal(hash.digest("hex") + "  " + exe, checksum);
  const netlog = join(run, folder + ".json");
  const temp = join(run, folder + "-temp");
  await mkdir(temp);
  const system = process.env.SystemRoot;
  const env = {
    ...process.env,
    PATH: join(system, "System32") + ";" + system,
    TEMP: temp,
    TMP: temp,
  };
  const app = spawn(
    file,
    [
      "--user-data-dir=" + profile,
      "--log-net-log=" + netlog,
      "--disable-http-cache",
      "--proxy-server=http://127.0.0.1:" + reject.address().port,
      "--remote-debugging-port=0",
      "--remote-debugging-address=127.0.0.1",
    ],
    { cwd: dir, env, windowsHide: true, stdio: "ignore" },
  );
  const closed = once(app, "exit");
  let browser;
  for (let i = 0; i < 60 && !browser && app.exitCode === null; i++) {
    await delay(500);
    try {
      const port = (
        await readFile(join(profile, "DevToolsActivePort"), "utf8")
      ).split(/\s/)[0];
      browser = await chromium.connectOverCDP("http://127.0.0.1:" + port, {
        timeout: 1500,
      });
    } catch {
      /* portable launcher is extracting */
    }
  }
  assert(browser, "Could not attach to portable app");
  const context = browser.contexts()[0];
  const page = context.pages()[0] || (await context.waitForEvent("page"));
  try {
    const errors = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (req) => {
      if (!req.url().startsWith("paragliding://game/")) errors.push(req.url());
    });
    await page.waitForURL("paragliding://game/index.html");
    page.on("console", (m) => console.log(m.type(), m.text().slice(0, 300)));
    page.on("pageerror", (e) => console.log("Error", e.message));
    page.on("response", (r) => console.log(r.status(), r.url()));
    page.on("requestfailed", (r) => errors.push(r.url()));
    await context.setOffline(true);
    await chooseArea(page, "monte-baldo", "Monte Baldo");
    await page.locator('[data-action="flight"]').waitFor({ timeout: 15000 });
    const lang = await page.locator("html").getAttribute("lang");
    assert.equal(lang, folder === "first" ? "de" : "en");
    console.log("First navigation", folder, page.url(), lang);
    if (folder === "first") {
      await exercise(page, "desktop");
      assert.deepEqual(
        JSON.parse(await readFile("test-results/desktop-trace.json", "utf8")),
        JSON.parse(await readFile("test-results/web-trace.json", "utf8")),
      );
      assert.equal(
        await readFile("test-results/desktop-plan.txt", "utf8"),
        await readFile("test-results/web-plan.txt", "utf8"),
      );
    } else {
      await page.getByText("Start flight", { exact: false }).waitFor();
      console.log("EN persisted");
    }
    // Retain the separate offline reload check and verify all area assets.
    const assets = [];
    page.on("response", (response) => {
      if (!response.ok()) errors.push(response.url());
      assets.push(new URL(response.url()).pathname);
    });
    await page.reload();
    await page.getByText("Start flight", { exact: false }).waitFor();
    await savedProgress(page);
    assert.deepEqual(
      assets.filter((p) => p.startsWith("/areas/")).sort(),
      [
        "area.json",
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
      ].map((name) => "/areas/monte-baldo/" + name),
    );
    if (folder === "first") {
      await fassaFlight(page);
      await regionFlight(page, bassano, "Bassano", "Tappeti", "desktop");
      await regionFlight(page, nebelhorn, "Nebelhorn", "Probst", "desktop");
    }
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
    await browser.close();
    assert.deepEqual(await closed, [0, null]);
  }
  // Inspect the network service log from process start, including the time
  // before the page listeners were attached. Never print addresses or URLs.
  const { constants, events } = JSON.parse(await readFile(netlog, "utf8"));
  const names = new Map(
    Object.entries(constants.logEventTypes).map(([name, id]) => [id, name]),
  );
  assert(events.length > 0, "Empty Chromium NetLog");
  const activity = events
    .filter(
      (e) =>
        /^(TCP_CONNECT|UDP_CONNECT|DNS_TRANSACTION|HOST_RESOLVER_MANAGER_REQUEST|HTTP_TRANSACTION_SEND_REQUEST|QUIC_SESSION$)/.test(
          names.get(e.type),
        ) || /^(https?|wss?):/i.test(e.params?.url ?? ""),
    )
    .map((e) => names.get(e.type));
  console.log(
    folder,
    events.length,
    "NetLog events, matching network events",
    activity.length,
  );
  assert.deepEqual(activity, []);
}
