/* global requestAnimationFrame, window, document, CanvasRenderingContext2D, KeyboardEvent, IDBFactory */
import { writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import lidar from "./fassa-lidar.json" with { type: "json" };
import osm from "./fassa-osm.json" with { type: "json" };
import { halveResolution, limit, software } from "./limits.mjs";

/** The start page offers every area. Nothing of one loads before the click. */
export async function chooseArea(page, area, name) {
  const cards = page.locator(".area-card");
  await cards.first().waitFor({ timeout: limit(15000) });
  assert.deepEqual(
    await cards.evaluateAll((all) => all.map((card) => card.dataset.area)),
    ["monte-baldo", "fassatal", "bassano", "nebelhorn"],
  );
  assert.equal(await page.locator("canvas").count(), 0);
  await page.locator(`[data-area="${area}"]`).click();
  // Tens of megabytes to decode take a while on a busy computer.
  await page.getByRole("heading", { name }).waitFor({ timeout: limit(60000) });
}
const changeArea = async (page, area, name) => {
  await page.locator('[data-action="areas"]').click();
  await chooseArea(page, area, name);
};

const expectHud = (page, pattern) =>
  page.evaluate(
    async ({ source, wait }) => {
      const match = new RegExp(source);
      const context = CanvasRenderingContext2D.prototype;
      const text = context.fillText;
      let seen = false;
      context.fillText = function (value, ...args) {
        if (this.canvas.id === "hud" && match.test(value)) seen = true;
        return text.call(this, value, ...args);
      };
      try {
        const deadline = window.performance.now() + wait;
        while (!seen && window.performance.now() < deadline)
          await new Promise((resolve) => requestAnimationFrame(resolve));
        if (!seen) throw Error("Missing HUD reading: " + source);
      } finally {
        context.fillText = text;
      }
    },
    { source: pattern.source, wait: limit(15000) },
  );

// Enter from the existing progress page so the same check also runs in
// the portable app with external connections disabled.
export async function fassaFlight(page) {
  const click = (id) => page.locator(`[data-action="${id}"]`).click();
  await click("menu");
  await changeArea(page, "fassatal", "Fassatal");
  await page.locator(".loading").waitFor({ state: "detached" });
  assert.match(await page.locator(".facts").innerText(), /Col Rodella/);
  await click("legal");
  await page.locator("details:has(#volume-data) summary").click();
  const volumes = JSON.parse(await page.locator("#volume-data").inputValue());
  assert.deepEqual(volumes.sources, [
    osm.source,
    lidar.source,
    lidar.southTyrol,
  ]);
  const { profiles, roofs, parts, "part-roofs": partRoofs } = lidar.layers;
  assert.equal(
    Object.keys(volumes.profiles).length,
    profiles.expected.profiles,
  );
  assert.equal(Object.keys(volumes.roofs).length, roofs.expected.roofs);
  assert.equal(Object.keys(volumes.parts).length, parts.expected.buildings);
  assert.equal(
    Object.values(volumes.parts).flat().length,
    parts.expected.parts,
  );
  assert.equal(Object.keys(volumes.partRoofs).length, partRoofs.expected.roofs);
  await click("back");
  await click("soar");
  await page.locator("#hud").waitFor();
  await page.keyboard.press("t");
  await expectHud(page, /^(Thermal|Thermik)\s+\+[1-9]/);
  await page.keyboard.press("p");
  // Ending a free flight in the air shows its rating.
  await click("endFlight");
  await page.locator('[data-result="ended"] .score-map').waitFor();
  assert.match(await page.locator(".score-sum").innerText(), /km × 1[.,]50 = /);
  await click("menu");
  await click("flight");
  await page.keyboard.press("p");
  await click("menu");
  await click("wind");
  await page.locator('[data-demo="valley"]').click();
  await click("practice");
  await expectHud(page, /(Valley wind|Talwind) E/);
  await page.keyboard.press("p");
  await click("menu");
  await click("planner");
  await page.locator('[data-kind="triangle"]').click();
  await page.locator('[data-sky="thermal"][aria-pressed="true"]').waitFor();
  assert.match(await page.locator(".plan-score").innerText(), /FAI/);
  await click("flyRoute");
  await page.locator(".timer").waitFor();
  await page.keyboard.press("p");
  await click("menu");
}

/** One flight, one landing exercise and one plan in an imported region. */
export async function regionFlight(page, manifest, name, launch, build) {
  const click = (id) => page.locator(`[data-action="${id}"]`).click();
  await changeArea(page, manifest.area, name);
  await page
    .locator(".loading")
    .waitFor({ state: "detached", timeout: limit(60000) });
  assert((await page.locator(".facts").innerText()).includes(launch));
  await page.screenshot({
    path: `test-results/${build}-${manifest.area}.png`,
  });
  await click("legal");
  for (const [id, key, count] of [
    ["building-data", "buildings", manifest.buildings.expected.buildings],
    ["volume-data", "roofs", manifest.roofs.expected.roofs],
  ]) {
    await page.locator(`details:has(#${id}) summary`).click();
    const data = JSON.parse(await page.locator("#" + id).inputValue());
    assert.equal(Object.keys(data[key]).length, count);
  }
  await click("back");
  await click("soar");
  await page.locator("#hud").waitFor();
  await page.keyboard.press("t");
  await expectHud(page, /^(Thermal|Thermik)\s+\+[1-9]/);
  await page.keyboard.press("p");
  await click("menu");
  await click("landing");
  await click("land");
  await page.locator("#hud").waitFor();
  await page.keyboard.press("p");
  await click("menu");
  await click("planner");
  await page.locator('[data-kind="triangle"]').click();
  assert.match(await page.locator(".plan-score").innerText(), /FAI/);
  await click("menu");
}

// The back button of a phone ends the flight. Its points must not be lost, nor
// counted twice, even if the database answers late like on a busy computer.
export async function backDuringFlight(page, area, name) {
  await page.locator('[data-action="soar"]').click();
  await page.locator("#hud").waitFor();
  await page.evaluate(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...args) {
      IDBFactory.prototype.open = open;
      const request = open.apply(this, args);
      let done;
      request.addEventListener("success", () => setTimeout(() => done(), 4000));
      Object.defineProperty(request, "onsuccess", {
        set(fn) {
          done = fn;
        },
      });
      return request;
    };
    const pause = new KeyboardEvent("keydown", { code: "KeyP" });
    Object.defineProperty(pause, "timeStamp", {
      value: window.performance.now() + 200000,
    });
    window.dispatchEvent(pause);
  });
  // Leave while the flight goes on.
  await page.locator('[data-action="resume"]').click();
  await page.goBack();
  await chooseArea(page, area, name);
  await page.locator('[data-action="planner"]').click();
  await page.locator('[data-action="logbook"]').click();
  await page
    .locator(".route-history [data-load]")
    .waitFor({ timeout: limit(10000) });
  assert.equal(await page.locator(".route-history tbody tr").count(), 1);
}

// Without the game file the start page explains the failure, both after a
// click and for a direct link. The next choice loads the page afresh.
export async function failedLoad(page, url) {
  const game = "**/assets/game-*.js";
  await page.route(game, (route) => route.abort());
  const failure = page.locator(".notice").getByText("wähle noch einmal");
  await page.goto(url);
  await page.locator('[data-area="bassano"]').click();
  await failure.waitFor({ timeout: limit(15000) });
  await page.goto(url + "?area=bassano");
  await failure.waitFor({ timeout: limit(15000) });
  await page.unroute(game);
  await chooseArea(page, "bassano", "Bassano");
}

// Check the totals after the game has reopened with the same local profile.
export async function savedProgress(page) {
  await page.locator('[data-action="planner"]').click();
  await page.locator('[data-kind="open"]').click();
  // Panning back to the starting pixel must not place a waypoint.
  const map = await page.locator(".map-box canvas").boundingBox();
  const x = map.x + map.width * 0.4,
    y = map.y + map.height * 0.25;
  const count = await page.locator(".waypoint").count();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 50, y);
  await page.mouse.move(x, y);
  await page.mouse.up();
  assert(count > 0);
  assert.equal(await page.locator(".waypoint").count(), count);
  await page.locator('[data-action="logbook"]').click();
  await page
    .locator(".route-history [data-load]")
    .first()
    .waitFor({ timeout: limit(10000) });
  // The free flight and the open route.
  assert.equal(await page.locator(".route-history tbody tr").count(), 2);
  await page.locator('[data-action="menu"]').click();
  await page.locator('[data-action="training"]').click();
  await page.locator('[data-action="progress"]').click();
  const counts = page.locator(".comparison tbody tr:first-child td");
  await counts.first().waitFor({ timeout: limit(10000) });
  assert.deepEqual(await counts.allTextContents(), ["1", "3"]);
  assert.equal(await page.locator('[data-action="comparison"]').count(), 0);
}
export async function exercise(page, build) {
  const click = (name) =>
    page
      .locator('[data-action="' + name + '"]')
      .click({ timeout: limit(15000) });
  const key = (code) => page.keyboard.press(code);
  const snap = async (label) => {
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => resolve(true)),
          ),
        ),
    );
    await page.screenshot({
      path: "test-results/" + build + "-" + label + ".png",
    });
  };
  await page
    .locator('[data-action="flight"]')
    .waitFor({ timeout: limit(15000) });
  await page
    .locator(".loading")
    .waitFor({ state: "detached", timeout: limit(15000) });
  await snap("menu");
  const graphics = page.locator(".graphics-open");
  const options = page.locator("#graphics select");
  await graphics.click();
  const quality = options.first(),
    daylight = options.last();
  const imageWidth = () => page.locator("#sky").evaluate((sky) => sky.width);
  const full = await imageWidth();
  await quality.selectOption("low");
  assert((await imageWidth()) < full);
  await daylight.selectOption("evening");
  await snap("evening");
  await key("Escape");
  await click("legal");
  assert.match(await page.locator("pre").innerText(), /Copernicus/);
  await page.locator(".road-data summary").click();
  const routes = JSON.parse(
    await page.locator(".road-data textarea").inputValue(),
  );
  assert.equal(routes.source.license, "ODbL 1.0");
  assert.equal(routes.roads.length, routes.counts.roads);
  assert(routes.roads.some((r) => r.kind === "path"));
  await click("back");
  await click("language");
  await page.getByText("Start flight", { exact: false }).waitFor();
  await graphics.click();
  assert.equal(await quality.inputValue(), "low");
  assert.equal(await daylight.inputValue(), "evening");
  await quality.selectOption("high");
  assert.equal(await imageWidth(), full);
  if (software) await page.evaluate(halveResolution);
  await daylight.selectOption("noon");
  await key("Escape");
  await click("wind");
  await page.locator('[data-facing="forward"]').click();
  await page.locator('[data-wind="crosswind"]').click();
  await page.locator("#from").press("ArrowRight");
  assert.equal(await page.locator("#from-value").innerText(), "25° left");
  await page.locator("#thermals").press("ArrowRight");
  await page.locator("#valley").press("ArrowLeft");
  assert.equal(await page.locator("#thermals-value").innerText(), "0.5 m/s");
  assert.match(
    await page.locator("#valley-value").innerText(),
    /0\.5 m\/s .*south/i,
  );
  await page.locator("#thermals").press("ArrowLeft");
  await page.locator("#valley").press("ArrowRight");
  await snap("wind");
  await click("back");
  await click("help");
  await snap("controls");
  await click("back");
  // Verify the native API is exposed in this build. The device itself is a
  // fixture so the same calibration and disconnect can run without hardware.
  await page.evaluate(() => {
    window.navigator.getGamepads();
    const pad = {
      id: "Test controller",
      index: 1,
      connected: true,
      mapping: "standard",
      axes: [-0.55, 0.2, 0, 0],
      buttons: Array.from({ length: 8 }, (_, i) => ({
        value: i === 7 ? 0.515 : 0,
      })),
    };
    Object.defineProperty(window.navigator, "getGamepads", {
      configurable: true,
      value: () => [{ ...pad, index: 0, id: "Other" }, pad],
    });
  });
  await click("gamepad");
  await page.locator(".pad-device select").selectOption({ index: 1 });
  const left = page.locator(".pad-channels fieldset").first();
  await left.locator("select").selectOption("a1");
  await left.locator('[data-point="zero"]').click();
  await page.evaluate(() => {
    window.navigator.getGamepads()[1].axes[1] = -0.8;
  });
  await left.locator('[data-point="full"]').click();
  await page.evaluate(() => {
    window.navigator.getGamepads()[1].axes[1] = -0.0725;
  });
  await left.getByText("25%", { exact: true }).waitFor();
  await snap("gamepad");
  await page.locator(".pad-apply").click();
  await click("gamepad");
  assert.equal(await left.locator("select").inputValue(), "a1");
  await click("back");
  await click("flight");
  const checkAnalogHud = () =>
    page.evaluate(async () => {
      const context = CanvasRenderingContext2D.prototype;
      const text = context.fillText;
      const seen = new Set();
      context.fillText = function (value, ...args) {
        if (this.canvas.id === "hud") seen.add(value);
        return text.call(this, value, ...args);
      };
      try {
        for (let i = 0; i < 10; i++) {
          await new Promise((resolve) => requestAnimationFrame(resolve));
          if (
            seen.has("L 25%") &&
            seen.has("R 50%") &&
            seen.has("Weight shift -50%")
          )
            return;
        }
        throw Error("Gamepad input missing on HUD: " + [...seen].join(", "));
      } finally {
        context.fillText = text;
      }
    });
  await checkAnalogHud();
  await key("h");
  await page.evaluate(() => {
    delete window.navigator.getGamepads;
  });
  await page
    .locator('[data-action="resume"]')
    .waitFor({ timeout: limit(5000) });
  assert.match(await page.locator(".pad-open").innerText(), /disconnected/);
  await click("resume");
  await key("h");
  await key("p");
  await click("gamepad");
  await page.locator(".pad-keyboard").click();
  await click("menu");
  // Two identical handles, each on axis zero. Keep a gap in the indices
  // and a fourth, unused device to catch selection by list position.
  await page.evaluate(() => {
    const pad = (index, id, value) => ({
      id,
      index,
      connected: true,
      mapping: "",
      axes: [value],
      buttons: [],
    });
    const slots = [
      pad(0, "Other", 1),
      pad(1, "USB Grip", 0.9),
      null,
      pad(3, "USB Grip", 0.03),
      pad(4, "Seat", -0.55),
    ];
    Object.defineProperty(window.navigator, "getGamepads", {
      configurable: true,
      value: () => slots,
    });
  });
  await click("gamepad");
  await page.locator(".pad-multi").click();
  const unit = page.locator(".pad-unit");
  for (const [channel, index] of [2, 3, 4].entries())
    await unit.nth(channel).selectOption({ index });
  // A short travel sensor must be identifiable before calibrating it.
  await page.evaluate(() => {
    window.navigator.getGamepads()[4].axes[0] = -0.45;
  });
  await page
    .locator(".pad-motion")
    .filter({ hasText: "Device 5 · Axis 0" })
    .waitFor({ timeout: limit(5000) });
  await page.evaluate(() => {
    window.navigator.getGamepads()[4].axes[0] = -0.55;
  });
  await left.locator('[data-point="zero"]').click();
  await page.evaluate(() => {
    window.navigator.getGamepads()[1].axes[0] = -0.7;
  });
  await left.locator('[data-point="full"]').click();
  await page.evaluate(() => {
    window.navigator.getGamepads()[1].axes[0] = 0.464;
  });
  await left.getByText("25%", { exact: true }).waitFor();
  assert.match(
    await page.locator(".pad-motion").innerText(),
    /Device 2 · Axis 0/,
  );
  await snap("usb");
  await page.locator(".pad-apply").click();
  await click("flight");
  await page.evaluate(() => {
    window.navigator.getGamepads()[0] = null;
  });
  await checkAnalogHud();
  await key("h");
  await page.evaluate(() => {
    window.navigator.getGamepads()[3] = null;
  });
  await page
    .locator('[data-action="resume"]')
    .waitFor({ timeout: limit(5000) });
  assert.match(await page.locator(".pad-open").innerText(), /USB disconnected/);
  await page.evaluate(() => {
    delete window.navigator.getGamepads;
  });
  await click("gamepad");
  await page.locator(".pad-keyboard").click();
  await click("resume");
  await key("h");
  await key("p");
  await click("menu");
  await click("flight");
  await snap("flight");
  const slider = page.getByRole("slider", { name: "Collapse left / right" });
  // Once airborne, arrow keys must still operate the focused range input.
  await slider.focus();
  await page.keyboard.down("ArrowLeft");
  assert(Number(await slider.inputValue()) < 0);
  await page.keyboard.up("ArrowLeft");
  await slider.blur();
  await key("r");
  const box = await slider.boundingBox();
  assert(box);
  const x = box.x + box.width * 0.22,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.keyboard.down("e");
  await page.locator("#sky").dispatchEvent("pointerup", {
    pointerType: "touch",
    pointerId: 777,
    isPrimary: false,
    bubbles: true,
  });
  await page.keyboard.up("e");
  // Read both sides in one picture. A side held in folds the whole wing after
  // about four seconds, which can pass between two slow pictures.
  const reading = await page.waitForFunction(
    () => {
      const fills = [...document.querySelectorAll(".disturbance output")].map(
        (side) => side.value,
      );
      return parseInt(fills[0]) < 55 && fills;
    },
    undefined,
    { timeout: limit(10000) },
  );
  const pull = Number(await slider.inputValue());
  assert(pull < -0.5 && pull > -0.7);
  const fills = await reading.jsonValue();
  assert(parseInt(fills[0]) < 90 && fills[1] === "100%");
  await page.mouse.move(x + box.width, y);
  await page.mouse.up();
  await page.waitForFunction(
    () => document.querySelector(".disturbance input").valueAsNumber === 0,
  );
  await key("r");
  await page.keyboard.down("l");
  await page.waitForTimeout(1120);
  await snap("collapse");
  await page.keyboard.up("l");
  await key("r");
  await page.keyboard.down("Space");
  await page.waitForTimeout(300);
  await page.keyboard.up("Space");
  await page.keyboard.down("3");
  await page.waitForTimeout(120);
  await page.keyboard.up("3");
  await snap("brakes");
  await key("r");
  await page.keyboard.down("d");
  await page.keyboard.down("e");
  await page.waitForTimeout(2000);
  await snap("steep");
  await page.keyboard.up("d");
  await page.keyboard.up("e");
  await snap("bank");
  await key("r");
  await key("c");
  await key("h");
  await snap("cockpit");
  await key("i");
  await snap("instrument");
  assert(await page.locator("#hud").isHidden());
  await key("m");
  await snap("navigation");
  await key("i");
  await snap("map-cockpit");
  await key("i");
  await key("m");
  await key("i");
  await page.mouse.move(640, 610);
  await page.mouse.down();
  await page.mouse.move(640, 110, { steps: 5 });
  await page.mouse.up();
  await snap("lookup");
  await key("f");
  await key("h");
  await key("c");
  await page.keyboard.down("a");
  await page.keyboard.down("d");
  await page.keyboard.down("q");
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.locator('[data-action="resume"]').waitFor();
  for (const k of ["a", "d", "q"]) await page.keyboard.up(k);
  await graphics.click();
  await daylight.selectOption("morning");
  await snap("morning");
  await daylight.selectOption("noon");
  await key("Escape");
  assert(await page.locator('[data-action="resume"]').isVisible());
  const volume = page.getByRole("slider", { name: "Vario volume" });
  await volume.press("Home");
  await volume.press("ArrowRight");
  const level = Number(await volume.inputValue());
  assert(level > 0);
  await click("sound");
  assert.equal(await volume.inputValue(), "0");
  await key("v");
  assert.equal(Number(await volume.inputValue()), level);
  const ambience = page.getByRole("slider", { name: "Flight sound volume" });
  await ambience.press("ArrowLeft");
  const flightLevel = Number(await ambience.inputValue());
  assert(flightLevel > 0);
  await key("g");
  assert.equal(await ambience.inputValue(), "0");
  assert.equal(Number(await volume.inputValue()), level);
  await click("ambience");
  assert.equal(Number(await ambience.inputValue()), flightLevel);
  await snap("volume");
  await click("resume");
  await key("r");
  await key("p");
  await click("menu");
  // The exercise draws its wind unless the pilot sets it.
  await click("landing");
  assert.equal(await page.locator("#landing-speed").isVisible(), false);
  await click("land");
  const windOfFlight = async () => {
    await key("p");
    const label = await page.locator(".panel .row b").first().innerText();
    return parseInt(label);
  };
  const drawn = [await windOfFlight()];
  // Equal draws in a row are possible, six of them are not.
  while (new Set(drawn).size < 2 && drawn.length < 6) {
    await click("restart");
    drawn.push(await windOfFlight());
  }
  assert(new Set(drawn).size > 1, "Same wind at every start");
  assert(
    drawn.every((wind) => wind >= 0 && wind <= 30),
    drawn.join(),
  );
  await click("landing");
  await page.locator('[data-random="false"]').click();
  await page.locator("#landing-speed").fill("7");
  await snap("landing-wind");
  await click("land");
  await snap("landing");
  // Hands off, the glide passes high over the field and ends in the lake.
  await key("t");
  await key("t");
  await key("t");
  await page
    .locator('[data-action="restart"]')
    .waitFor({ timeout: limit(24000) });
  await snap("result");
  await click("restart");
  assert.equal(await windOfFlight(), 7);
  await click("resume");
  await page.locator('[data-action="view"]').waitFor();
  await page.exposeFunction("lookAtCanopy", async () => {
    await page.mouse.move(640, 490);
    await page.mouse.down();
    await page.mouse.move(640, 150, { steps: 4 });
    await page.mouse.up();
  });
  const trace = await page.evaluate(async () => {
    // Supply a synthetic display clock, not a simulator shortcut. Capture only
    // visible instrument readings and the result of dispatching real key bindings.
    const oldFrame = window.requestAnimationFrame.bind(window);
    const oldText = CanvasRenderingContext2D.prototype.fillText;
    const audio = window.AudioBufferSourceNode.prototype;
    const play = audio.start;
    const pulses = [];
    const loops = new Set();
    audio.start = function (...args) {
      play.apply(this, args);
      if (
        this.context.state === "running" &&
        this.buffer?.getChannelData(0).some((sample) => Math.abs(sample) > 0.01)
      ) {
        if (this.loop) loops.add(this.buffer);
        else pulses.push(this.playbackRate.value);
      }
    };
    let callback,
      values = [];
    let panel;
    window.requestAnimationFrame = (fn) => {
      callback = fn;
      return 1;
    };
    await new Promise((resolve) => oldFrame(resolve));
    let now = performance.now();
    let shiftKey = false;
    const key = (code, type = "keydown") => {
      if (code === "ShiftRight") shiftKey = type === "keydown";
      const event = new KeyboardEvent(type, {
        code,
        shiftKey,
        cancelable: true,
      });
      Object.defineProperty(event, "timeStamp", { value: now });
      return !window.dispatchEvent(event);
    };
    const display = (ms) => {
      values = [];
      now += ms;
      callback(now);
      return values;
    };
    try {
      Object.defineProperty(performance, "now", {
        configurable: true,
        value: () => now,
      });
      CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) {
        if (this.canvas.id === "hud")
          values.push(text === "◆" ? text + rest[0] : text);
        else if (panel) panel.push(text);
        return oldText.call(this, text, ...rest);
      };
      key("KeyR");
      const blocked = ["KeyA", "KeyD", "KeyQ", "KeyJ"].map((k) => key(k));
      const axis = () =>
        document.querySelector(".disturbance input").valueAsNumber;
      const held = display(250);
      const pressed = axis();
      window.dispatchEvent(new Event("blur"));
      key("KeyP");
      const cleared = display(250);
      const centred = axis();
      for (const k of ["KeyA", "KeyD", "KeyQ", "KeyJ"]) key(k, "keyup");
      key("ShiftRight");
      key("KeyR");
      key("KeyA");
      const resumedFine = display(100);
      key("KeyA", "keyup");
      key("ShiftRight", "keyup");
      key("KeyR");
      key("Space");
      display(400);
      key("Space", "keyup");
      for (const code of ["Digit1", "ShiftRight", "KeyD"])
        blocked.push(key(code));
      display(100);
      for (const code of ["Digit1", "ShiftRight", "KeyD"]) key(code, "keyup");
      const latched = display(1000);
      blocked.push(key("Digit3"));
      display(200);
      key("Digit3", "keyup");
      const eased = display(500);
      blocked.push(key("KeyS"));
      display(1000);
      key("KeyS", "keyup");
      const open = display(100);
      const runs = [],
        pictures = {};
      for (let index = 0; index < 2; index++) {
        key("KeyR");
        loops.clear();
        if (!index) key("KeyG");
        if (index) key("KeyC");
        key("KeyL");
        const collapse = [];
        for (let i = 0; i < 6; i++) {
          if (i === 2) key("KeyL", "keyup");
          collapse.push({
            // The projected field flag can leave one camera's view in a turn.
            hud: display(500).filter(
              (text) => text !== "▼" && !text.endsWith(" km"),
            ),
            wing: document.querySelector(".disturbance").innerText,
          });
        }
        if (loops.size !== (index ? 3 : 0))
          throw Error("Unexpected flight sounds in collapse");
        if (!index) {
          key("KeyH");
          key("KeyG");
          display(0);
          if (loops.size !== 3)
            throw Error("Flight sounds missing without HUD");
          key("KeyH");
        }
        const manoeuvres = {};
        const pictureOfView = (name) => {
          const picture = document.createElement("canvas");
          const sky = document.querySelector("#sky");
          picture.width = sky.width;
          picture.height = sky.height;
          const ctx = picture.getContext("2d");
          ctx.drawImage(sky, 0, 0);
          if (!document.querySelector("#hud").hidden)
            ctx.drawImage(
              document.querySelector("#hud"),
              0,
              0,
              sky.width,
              sky.height,
            );
          pictures[name] = picture.toDataURL();
        };
        const capture = async (name, ticks) => {
          const hud = display((ticks * 1000) / 120);
          manoeuvres[name] = hud.filter(
            (text) => text !== "▼" && !text.endsWith(" km"),
          );
          pictureOfView(name + (index ? "-cockpit" : "-external"));
          if (index) {
            await window.lookAtCanopy();
            display(0);
            pictureOfView(name + "-lookup");
            key("KeyF");
          }
        };
        const hold = (ticks, ...codes) => {
          for (const code of codes) key(code);
          display((ticks * 1000) / 120);
          for (const code of codes) key(code, "keyup");
        };
        key("KeyR");
        hold(105, "Space");
        await capture("stall", 255);
        key("KeyR");
        for (let i = 0; i < 8; i++) {
          if (i) display((72 * 1000) / 120);
          if (i % 2) hold(98, "KeyA", "KeyQ", "Digit3");
          else hold(98, "KeyD", "KeyE", "Digit1");
        }
        await capture("wingover", 262);
        // The landing exercise has too little clearance for sustained turns.
        // Switch scenarios using the same menu as the player.
        const select = (scenario, demo, wing = "B") => {
          key("KeyP");
          document.querySelector('[data-action="menu"]').click();
          document.querySelector('[data-wing="' + wing + '"]').click();
          if (
            !document.querySelector(
              '[data-wing="' + wing + '"][aria-pressed="true"]',
            )
          )
            throw Error("Wing class not selected");
          document.querySelector('[data-action="' + scenario + '"]').click();
          if (scenario === "landing")
            document.querySelector('[data-action="land"]').click();
          if (scenario === "wind") {
            if (demo) {
              document.querySelector('[data-demo="' + demo + '"]').click();
              // Compare the same flight with and without the visual aid.
              if (demo === "thermal") {
                const markers = document.querySelector("#thermal-map");
                if (markers.checked !== !index) markers.click();
                if (markers.checked !== !index)
                  throw Error("Thermal map unavailable");
              }
            } else {
              const terrain = document.querySelector("#terrain");
              if (terrain.checked) terrain.click();
              document.querySelector('[data-facing="reverse"]').click();
              document.querySelector('[data-wind="gusty"]').click();
            }
            document.querySelector('[data-action="practice"]').click();
          }
          key("KeyR");
        };
        // Only the lively class folds its nose when pumped this hard.
        select("flight", undefined, "D");
        for (let i = 0; i < 3; i++) {
          hold(100, "Space");
          hold(100, "KeyS");
          if (i === 1) await capture("pitch", 105);
          display(((i === 1 ? 40 : 145) * 1000) / 120);
        }
        key("Space");
        await capture("front", 66);
        key("Space", "keyup");
        select("launch");
        await capture("laid", 0);
        key("KeyW");
        await capture("raising", 120);
        await capture("overhead", 360);
        key("ArrowUp");
        await capture("running", 80);
        await capture("liftoff", 280);
        key("KeyW", "keyup");
        key("ArrowUp", "keyup");
        key("KeyR");
        key("KeyW");
        display(3750);
        hold(30, "Space");
        key("ArrowUp");
        const braked = display(3000);
        if (!braked.includes("Hold S to ease brakes"))
          throw Error("No brake release cue during the launch run");
        key("KeyW", "keyup");
        key("ArrowUp", "keyup");
        select("wind");
        await capture("reverse", 0);
        key("KeyW");
        await capture("gust", 480);
        key("KeyW", "keyup");
        key("KeyX");
        key("KeyX", "keyup");
        await capture("turn", 60);
        await capture("ready", 120);
        key("ArrowUp");
        await capture("windflight", 600);
        key("ArrowUp", "keyup");
        select("wind", "thermal");
        pulses.length = 0;
        if (!index) key("KeyV");
        await capture("rim", 1440);
        if (pulses.length) throw Error("Vario sounded in sink");
        display(9000);
        key("KeyE");
        await capture("thermal", 480);
        await capture("circling", 4800);
        if (Boolean(pulses.length) !== Boolean(index))
          throw Error("Unexpected vario sound in thermal");
        if (!index) {
          key("KeyH");
          key("KeyV");
          if (!key("KeyI")) throw Error("Instrument shortcut unavailable");
          display(0);
          pictureOfView("instrument-climb");
          if (!pulses.length) throw Error("No sound with hidden HUD");
        } else {
          key("KeyH");
          key("KeyI");
        }
        panel = [];
        if (!key("KeyM") || !key("KeyN"))
          throw Error("Map shortcuts unavailable");
        if (
          display(0).length ||
          !panel.some((s) => /^\+\d+$/.test(s)) ||
          !panel.some((s) => s.endsWith(" km"))
        )
          throw Error("Missing HUD-free arrival or range on the map");
        pictureOfView(index ? "map-search" : "map-thermal");
        panel = [];
        if (
          !key("KeyB") ||
          display(0).length ||
          !panel.some((s) => /^~\d+ m$/.test(s)) ||
          panel.filter((s) => /^\+\d+\.\d$/.test(s)).length !== 2
        )
          throw Error("Missing HUD-free circle guidance, vario or average");
        pictureOfView(index ? "assistant-search" : "assistant-thermal");
        panel = [];
        key("KeyB");
        display(0);
        if (!panel.some((s) => s.endsWith(" km")))
          throw Error("Thermal assistant did not restore the map");
        panel = undefined;
        key("KeyN");
        key("KeyM");
        key("KeyI");
        key("KeyH");
        key("KeyE", "keyup");
        select("wind", "valley");
        await capture("valley", 1200);
        select("wind", "ridge");
        await capture("ridge", 1200);
        select("wind", "lee");
        await capture("lee", 1200);
        select("flight");
        display(140_000);
        hold(510, "ShiftRight", "Space");
        await capture("parachutal", 690);
        hold(120, "KeyS");
        const recovered = display(6000);
        if (recovered.includes("Parachutal stall"))
          throw Error("Still parachuting");
        key("KeyR");
        display(140_000);
        key("KeyE");
        hold(62, "KeyD");
        await capture("spiral", 1200);
        key("KeyE", "keyup");
        key("KeyR");
        display(140_000);
        key("KeyE");
        hold(62, "KeyD");
        display((538 * 1000) / 120);
        key("KeyD");
        await capture("sat", 960);
        key("KeyD", "keyup");
        key("KeyE", "keyup");
        key("KeyR");
        display(140_000);
        hold(65, "Space");
        display((415 * 1000) / 120);
        hold(105, "KeyD");
        await capture("spin", 615);
        select("landing");
        // Lose height in a circle, then turn from the downwind leg to final. The
        // times fit the 7 km/h of wind set above.
        display(45550);
        key("KeyE");
        display(29450);
        key("KeyE", "keyup");
        display(7900);
        key("KeyE");
        display(29350);
        key("KeyE", "keyup");
        key("KeyT");
        const samples = [];
        for (let i = 1; i <= 32; i++) {
          if (index && i === 19) {
            key("KeyH");
            key("KeyI");
            panel = [];
          }
          if (i === 21) key("Space");
          if (index && i === 22) key("KeyC");
          if (i === 21) {
            display(168.75);
            key("Space", "keyup");
          }
          const values = display(i === 21 ? 81.25 : 250);
          if (index && i === 19) {
            if (values.length) throw Error("HUD still drawing on approach");
            pictureOfView("instrument-field");
            const readings = panel;
            panel = undefined;
            key("KeyM");
            display(0);
            pictureOfView("map-field");
            key("KeyM");
            key("KeyI");
            key("KeyH");
            const hud = display(0);
            const range = hud
              .find((s) => s.startsWith("⚑"))
              ?.match(/(\d+ m)\s+(\d+°)/);
            const heading = hud.find((s) => /^\d{3}°$/.test(s));
            if (!range || !heading) throw Error("HUD navigation unavailable");
            // The instrument shows the wind on its map page only.
            const numbers = hud
              .filter((s, i) => !hud[i - 1]?.startsWith("Wind from"))
              .filter((s) => /^[-+\d.]+ (m|m\/s|km\/h)$/.test(s))
              .map((s) => s.split(" ")[0]);
            // Equal speeds and matching bearings still need separate readouts.
            for (const value of [heading, range[1], range[2], ...numbers]) {
              const found = readings.indexOf(value);
              if (found < 0)
                throw Error("Missing instrument value for " + value);
              readings.splice(found, 1);
            }
          }
          if ((i % 4 === 0 || i > 20) && i < 24) samples.push(values);
        }
        runs.push({
          manoeuvres,
          samples,
          collapse,
          result: document.querySelector(".panel")?.innerText,
        });
      }
      // The game gives up on its local storage after three seconds. Let it save
      // each flight before drawing on, which can take longer without a graphics
      // card.
      const saved = () => new Promise((resolve) => setTimeout(resolve, 1000));
      const choose = (name) => {
        const click = new window.MouseEvent("click", { bubbles: true });
        Object.defineProperty(click, "timeStamp", { value: now });
        document
          .querySelector('[data-action="' + name + '"]')
          .dispatchEvent(click);
      };
      choose("menu");
      // End a free flight with thermals from the pause menu.
      choose("soar");
      display(20000);
      key("KeyP");
      choose("endFlight");
      await saved();
      const free = document.querySelector('[data-result="ended"]')?.innerText;
      if (!free) throw Error("Free flight not rated");
      choose("menu");
      // The hands-off flight over the open route needs calm air.
      choose("planner");
      document.querySelector('[data-kind="open"]').click();
      document.querySelector('[data-sky="calm"]').click();
      choose("flyRoute");
      display(400000);
      await saved();
      if (!document.querySelector('[data-result="success"]'))
        throw Error("Open route missed");
      const plan = document.querySelector(".route-result tbody").innerText;
      choose("menu");
      choose("training");
      for (const mode of ["guided", "plain"]) {
        choose(mode);
        key("KeyR");
        display(21000);
        key("KeyE");
        if (mode === "plain") key("KeyB");
        panel = [];
        display(44000);
        const cue = panel.some((label) => /^~\d+ m$/.test(label));
        if (!panel.length || cue !== (mode === "guided"))
          throw Error("Wrong centring aid in exercise");
        panel = undefined;
        display(26000);
        await saved();
        if (!document.querySelector('[data-trial="' + mode + '"]'))
          throw Error("No timed score");
      }
      const sameScores = () => {
        const rows = [...document.querySelectorAll(".comparison tbody tr")];
        return (
          rows.length > 0 &&
          rows.every(
            (r) =>
              r.cells[1].textContent === r.cells[2].textContent &&
              r.cells[1].textContent !== "—",
          )
        );
      };
      if (!sameScores()) throw Error("Different scores for identical flights");
      choose("plain");
      // An input reaches the deadline, then restart before the next frame.
      now += 90000;
      key("KeyE");
      key("KeyR");
      await saved();
      display(90000);
      await saved();
      if (sameScores()) throw Error("New attempt missing");
      const attempts = document.querySelector('[data-trial="plain"]');
      if (attempts.length !== 3)
        throw Error("Lost completed attempt on immediate restart");
      attempts.selectedIndex = 2;
      attempts.dispatchEvent(new Event("change"));
      if (!sameScores()) throw Error("Could not compare a previous flight");
      // Fly the course with ordinary weight-shift inputs and irregular frames.
      choose("training");
      choose("course");
      choose("depart");
      display(35000);
      key("KeyR");
      display(29000);
      for (const [direction, turn, glide] of [
        ["KeyE", 39700, 117250],
        ["KeyQ", 41600, 111000],
        ["KeyQ", 41650, 121500],
      ]) {
        key(direction);
        display(turn);
        key(direction, "keyup");
        display(glide);
      }
      if (!document.querySelector('[data-outcome="success"]'))
        throw Error("Cross-country goal missed");
      const course = document.querySelector(".xc tbody").innerText;
      choose("training");
      return {
        free,
        plan,
        course,
        runs,
        pictures,
        held,
        cleared,
        blocked,
        pressed,
        centred,
        resumedFine,
        latched,
        eased,
        open,
      };
    } finally {
      audio.start = play;
      delete performance.now;
      CanvasRenderingContext2D.prototype.fillText = oldText;
      window.requestAnimationFrame = oldFrame;
      oldFrame(callback);
    }
  });
  assert(trace.blocked.every(Boolean));
  await writeFile("test-results/" + build + "-course.txt", trace.course);
  await writeFile("test-results/" + build + "-plan.txt", trace.plan);
  assert(Math.abs(trace.pressed + 0.25) < 1e-6);
  assert.equal(trace.centred, 0);
  assert(trace.held.includes("A 29%") && trace.held.includes("D 29%"));
  assert(trace.cleared.includes("A 0%") && trace.cleared.includes("D 0%"));
  assert(
    trace.resumedFine.includes("A 2%") && trace.resumedFine.includes("D 0%"),
  );
  assert(trace.latched.includes("A 44%") && trace.latched.includes("D 48%"));
  assert(trace.eased.includes("A 44%") && trace.eased.includes("D 25%"));
  assert(trace.open.includes("A 0%") && trace.open.includes("D 0%"));
  const weight = (values) => values.find((t) => t.startsWith("◆"));
  assert.notEqual(weight(trace.held), weight(trace.cleared));
  const [outside, inside] = trace.runs;
  for (const [label, url] of Object.entries(trace.pictures))
    await writeFile(
      "test-results/" + build + "-" + label + ".png",
      Buffer.from(url.split(",")[1], "base64"),
    );
  for (const [name, label] of Object.entries({
    laid: "Wing laid out",
    raising: "Raising wing",
    overhead: "Wing overhead",
    running: "Launch run",
    reverse: "Reverse · Wing laid out",
    gust: "Release W · X to turn around",
    turn: "Turning around",
    ready: "Hold ↑ to run",
    rim: "Sink ring  -",
    thermal: "Thermal  +",
    ridge: "Ridge lift  +",
    lee: "Lee turbulence",
    stall: "Stall",
    parachutal: "Parachutal stall",
    wingover: "Wingover",
    pitch: "Pitch",
    front: "Frontal collapse",
    spiral: "Steep spiral",
    sat: "SAT",
    spin: "Spin",
  }))
    assert(
      outside.manoeuvres[name].some((value) => value.startsWith(label)),
      JSON.stringify(outside.manoeuvres[name]),
    );
  for (const airborne of [
    outside.manoeuvres.liftoff,
    outside.manoeuvres.windflight,
  ])
    assert(
      airborne.includes("AGL") &&
        parseInt(airborne[airborne.indexOf("AGL") + 1]) > 0,
    );
  for (const frame of [outside.manoeuvres.gust, outside.manoeuvres.windflight])
    assert(frame.some((text) => text.includes("Gusts up to +2.0")));
  const verticalSpeed = (frame) =>
    parseFloat(frame[frame.indexOf("VARIO") + 1]);
  assert(verticalSpeed(outside.manoeuvres.ridge) > 0);
  assert(verticalSpeed(outside.manoeuvres.lee) < 0);
  assert(verticalSpeed(outside.manoeuvres.rim) < 0);
  assert(verticalSpeed(outside.manoeuvres.thermal) > 0);
  const altitude = (frame) => parseInt(frame[frame.indexOf("MSL") + 1]);
  assert(
    altitude(outside.manoeuvres.circling) >
      altitude(outside.manoeuvres.rim) + 35,
  );
  assert(
    outside.manoeuvres.valley.some((text) => text.includes("Valley wind N")),
  );
  assert.deepEqual(outside, inside);
  assert.match(outside.collapse[1].wing, /Collapse 100%/);
  assert.match(outside.collapse[5].wing, /Collapse 0%/);
  assert.match(outside.result, /On the field/);
  assert.equal(outside.samples.length, 8);
  assert(outside.samples.at(-1).includes("D 78%"));
  assert(outside.samples.every((sample) => sample.includes("AGL")));
  await writeFile(
    "test-results/" + build + "-trace.json",
    JSON.stringify(outside, null, 2),
  );
  await click("progress");
  await page.locator(".comparison tbody").waitFor();
  await page.locator('[data-level="expert"]').click();
  await page.locator(".comparison .empty").waitFor();
  assert.equal(await page.locator('[data-action="comparison"]').count(), 0);
  console.log(build, outside.result);
}
