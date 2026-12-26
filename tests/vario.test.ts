import { expect, it } from "vitest";
import { climbCue } from "../src/ui/vario";

it("sounds only on airborne climb with a small dead band to prevent chatter", () => {
  const cue = (vario: number, active = false) =>
    climbCue({ airborne: true, vario }, active);
  expect(cue(-1)).toBeNull();
  expect(cue(0.19)).toBeNull();
  expect(cue(0.2)).not.toBeNull();
  expect(cue(0.1, true)).not.toBeNull();
  expect(cue(0.09, true)).toBeNull();
  expect(climbCue({ airborne: false, vario: 2 }, true)).toBeNull();
});

it("raises pitch and shortens the pause as climb increases, with a ceiling for extreme motion", () => {
  const cue = (vario: number) => climbCue({ airborne: true, vario }, false)!;
  const weak = cue(0.2),
    normal = cue(2),
    strong = cue(6);
  expect(normal.rate).toBeGreaterThan(weak.rate);
  expect(strong.rate).toBeGreaterThan(normal.rate);
  expect(normal.interval).toBeLessThan(weak.interval);
  expect(strong.interval).toBeLessThan(normal.interval);
  expect(cue(20)).toEqual(strong);
});
