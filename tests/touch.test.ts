import { expect, it } from "vitest";
import de from "../src/ui/de.json";
import en from "../src/ui/en.json";
import german from "../src/ui/touch-de.json";
import english from "../src/ui/touch-en.json";
import { area } from "../tools/areas";
import { Flight, KeyboardFlight } from "../src/sim/session";
import { withoutKeys } from "../src/ui/touch-texts";
import { touchLayout, type Rect } from "../src/ui/touch-layout";
import { Grip } from "../src/ui/touch";
import { Pace, steps } from "../src/view/pace";

const world = await area("test");

it("sets a brake while a thumb holds it and then follows the rule of the class", () => {
  const settle = (wing: "A" | "B") => {
    const flight = new Flight(world, "flight", undefined, undefined, wing);
    const play = new KeyboardFlight(flight, 0);
    play.grip(0, { right: 0.6, weight: 0.5 });
    const { right, weight } = play.advanceTo(1000).controls;
    play.grip(1000, {});
    const after = play.advanceTo(2000).controls;
    return { right, weight, after };
  };
  for (const wing of ["A", "B"] as const) {
    const { right, weight, after } = settle(wing);
    expect([right, weight]).toEqual([0.6, 0.5]);
    expect(after.right).toBe(wing === "A" ? 0 : 0.6);
    expect(after.weight).toBe(0);
  }
});

it("lets go of every handle when the flight pauses", () => {
  const play = new KeyboardFlight(new Flight(world, "flight"), 0);
  play.grip(0, { left: 1 });
  play.pause(500);
  play.grip(600, { left: 1 });
  play.resume(700);
  expect(play.advanceTo(900).controls.left).toBe(0);
});

it("moves the brake with the thumb wherever it lands", () => {
  const grip = new Grip(100, 200, 0.3, 200);
  expect(grip.move(100, 200)).toEqual({ pull: 0.3, weight: 0 });
  expect(grip.move(100, 240).pull).toBeCloseTo(0.5);
  // Beyond the stop, the first millimetre back opens the brake again.
  expect(grip.move(100, 500).pull).toBe(1);
  expect(grip.move(100, 480).pull).toBeCloseTo(0.9);
});

it("reaches the full pull from the lower edge of the screen", () => {
  const grip = new Grip(100, 200, 0, 200, 90);
  expect(grip.move(100, 290).pull).toBeCloseTo(1);
});

it("shifts the weight only for a clearly sideways thumb", () => {
  // The arc of a thumb that pulls down.
  const pull = new Grip(100, 200, 0, 200);
  for (let i = 1; i <= 10; i++)
    expect(pull.move(100 + 3 * i, 200 + 15 * i).weight).toBeCloseTo(0);
  const side = new Grip(100, 200, 0, 200);
  expect(side.move(190, 200).weight).toBe(1);
  expect(side.move(60, 200).weight).toBeLessThan(-0.3);
  expect(side.move(100, 200).weight).toBeCloseTo(0);
});

const overlap = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

it.each([
  [640, 300],
  [667, 325],
  [750, 331],
  [844, 390],
  [932, 430],
  [1180, 820],
  [360, 600],
  [390, 664],
  [412, 915],
  [820, 1180],
])("keeps readings and handles apart on %i x %i", (w, h) => {
  for (const launch of [false, true]) {
    const plan = touchLayout(w, h, launch);
    const { x, y, r } = plan.map;
    const shown: Record<string, Rect> = {
      tools: plan.tools,
      compass: plan.compass,
      wind: plan.wind,
      left: plan.left,
      right: plan.right,
      ...(launch
        ? { ground: plan.ground, actions: plan.actions }
        : {
            map: { x: x - r, y: y - r, w: 2 * r, h: 2 * r },
            chip: plan.chip,
            timer: plan.timer,
            status: plan.status,
            bar: plan.bar,
          }),
    };
    for (const name of ["left", "right", launch ? "actions" : "bar"])
      expect(overlap(plan.slider, shown[name]), "slider over " + name).toBe(
        false,
      );
    const names = Object.keys(shown);
    for (const [i, a] of names.entries()) {
      const { x, y, w: wide, h: high } = shown[a];
      expect([x >= 0, y >= 0, x + wide <= w, y + high <= h], a).toEqual(
        Array(4).fill(true),
      );
      for (const b of names.slice(i + 1))
        expect(overlap(shown[a], shown[b]), a + " over " + b).toBe(false);
    }
    expect(plan.left.h).toBeGreaterThan(100);
  }
});

it("names no keys in the texts for a touch screen", () => {
  const strings = (node: unknown): string[] =>
    typeof node === "string"
      ? [node]
      : Object.values(node as object).flatMap(strings);
  for (const [language, texts] of [
    [de, german],
    [en, english],
  ] as const) {
    // These sections describe the hardware or the desktop display itself.
    const { pad, ...shown } = withoutKeys(language, language === de);
    expect(pad.keyboard).not.toBe(language.pad.keyboard);
    const keys =
      /(^|[\s(])(?<!Lago )([ABCDEGHIMNQRSTVWX1-3])( \/ [ADEQ])? (halten|wechselt|zeigt|vergrößert|schaltet|blendet|zieht|öffnet|shows|enlarges|selects|cycles|switches|toggles|releases|repeats)|\b(hold|press|halte|halte dann|pull|let go of) [ADEQSW]\b|Umschalt|Leertaste|Shift( \+| gives)|Space/i;
    // The buttons of a reverse launch show these arrows as well.
    const { reverseHelp, backHint, ...forward } = shown;
    expect(reverseHelp + backHint).toMatch(/↓/);
    expect(strings(forward).filter((text) => /[↑↓]/.test(text))).toEqual([]);
    // Names of keys that only the desktop readings and rows show.
    const { space, both, fine, ...rest } = shown;
    expect([space, both, fine].every(Boolean)).toBe(true);
    expect(strings(rest).filter((text) => keys.test(text))).toEqual([]);
    expect(strings(texts.controls).length).toBe(
      strings(german.controls).length,
    );
  }
});

// One simulated second at a constant picture rate.
function run(pace: Pace, fps: number, seconds: number) {
  for (let i = 0; i < fps * seconds; i++) pace.sample(1000 / fps);
  return steps.indexOf(pace.detail);
}

it("lowers the resolution on a slow phone and does not return to a slow step", () => {
  const pace = new Pace();
  const start = steps.indexOf(pace.detail);
  expect(run(pace, 20, 3)).toBe(start + 1);
  expect(run(pace, 60, 60)).toBe(start + 1);
});

it("sharpens the picture on a fast phone and leaves a steady one alone", () => {
  expect(run(new Pace(), 60, 20)).toBe(0);
  const steady = new Pace();
  const start = steps.indexOf(steady.detail);
  expect(run(steady, 40, 60)).toBe(start);
});

it("stops at the coarsest step and ignores a single stutter", () => {
  expect(run(new Pace(), 4, 120)).toBe(steps.length - 1);
  const pace = new Pace();
  const start = steps.indexOf(pace.detail);
  run(pace, 40, 5);
  for (let i = 0; i < 10; i++) {
    pace.sample(900);
    run(pace, 40, 3);
  }
  expect(steps.indexOf(pace.detail)).toBe(start);
});
