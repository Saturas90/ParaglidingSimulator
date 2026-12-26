import { expect, it } from "vitest";
import { v } from "../src/sim/math";
import { arrivalHeight, mapView, mapWind } from "../src/view/navigation";

const route = { p: v(0, 0, 350), wind: v(), airborne: true };
const field = v(980, 0, 150);

it.each([
  [v(), 92],
  [v(4.9, 0, 4), 128],
  [v(-4.9), -16],
  [v(0, 5.88), 65],
  [v(-9.8), null],
  [v(3, 10), null],
] as const)(
  "estimates direct trim arrival with horizontal wind %o",
  (wind, expected) => {
    expect(arrivalHeight({ ...route, wind }, field, 85)).toBe(expected);
  },
);
it("distinguishes the point over the field from a launch on the ground", () => {
  const above = { ...route, p: v(980, 0, 167), wind: v(-12) };
  expect(arrivalHeight(above, field, 85)).toBe(17);
  expect(arrivalHeight({ ...above, airborne: false }, field, 85)).toBeNull();
});
it("distinguishes wind source from drift, vertical air and calm", () => {
  expect(mapWind(v(3, -4, 2))).toEqual({ from: 323, speed: "5.0" });
  expect(mapWind(v(0, -2))).toEqual({ from: 0, speed: "2.0" });
  expect(mapWind(v(0, 0, 3))).toEqual({ from: null, speed: "0.0" });
});
it("fits a north-up route and keeps a distant field in direction at local scale", () => {
  const p = v(0, 0),
    target = v(-3000, 4000);
  const overview = mapView(p, target, false);
  const pilot = overview.project(p);
  expect(overview.flag).toEqual(overview.project(target));
  expect(overview.offscreen).toBe(false);
  expect(overview.flag.x).toBeLessThan(pilot.x);
  expect(overview.flag.y).toBeLessThan(pilot.y);
  for (const a of [overview.flag, pilot]) {
    expect(a.x).toBeGreaterThan(0);
    expect(a.x).toBeLessThan(512);
    expect(a.y).toBeGreaterThan(0);
    expect(a.y).toBeLessThan(450);
  }
  const local = mapView(p, target, true);
  expect(local.offscreen).toBe(true);
  const here = local.project(p);
  expect(local.flag.x).toBeLessThan(here.x);
  expect((local.flag.y - here.y) / (local.flag.x - here.x)).toBeCloseTo(4 / 3);
  expect(local.m).toBeLessThan(overview.m);
  const final = v(20, -35);
  expect(mapView(p, final, true).m).toBeLessThan(mapView(p, final, false).m);
  const approach = mapView(v(60, -80), p, true);
  expect(approach.offscreen).toBe(false);
  expect(approach.flag).toEqual({ x: 136, y: 65 });
});
