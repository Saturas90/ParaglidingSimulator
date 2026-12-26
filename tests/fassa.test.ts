import { expect, it } from "vitest";
import { area } from "../tools/areas";
import { areaWeather, sampleAir } from "../src/sim/air";
import { centering } from "../src/sim/centering";
import { crossCountry, fassaSky } from "../src/sim/cross-country";
import { hz, neutral } from "../src/sim/input";
import { v } from "../src/sim/math";
import { planIssue, preset } from "../src/sim/route";
import { score } from "../src/sim/score";
import { Flight, KeyboardFlight, restore } from "../src/sim/session";
import { thermalSections } from "../src/sim/thermals";

const w = await area("fassatal");

it("uses the high Dolomite terrain for surface, broad phase and swept contact", () => {
  for (const [x, y, low] of [
    [-9842, -2445, 2800],
    [4033, -185, 2300],
    [7740, -4620, 3300],
  ]) {
    const top = v(x, y, 3500),
      bottom = v(x, y, 2100);
    const { height } = w.surface(x, y);
    expect(height).toBeGreaterThan(low);
    expect(w.ceiling(top, bottom, 1)).toBeGreaterThanOrEqual(height);
    expect(w.sweep(top, bottom)?.position.z).toBeCloseTo(height);
  }
});

it("takes off at Col Rodella and can land manually at Ischia", () => {
  const start = new Flight(w, "launch");
  expect(start.current.p.z).toBeCloseTo(2360, -1);
  const keys = new KeyboardFlight(start, 0);
  keys.input(0, "KeyW", true);
  keys.input(4000, "ArrowUp", true);
  expect(keys.advanceTo(12000).airborne).toBe(true);
  const end = new Flight(w, "approach");
  end.advance(40, 1, (t) =>
    t < 20 * hz ? neutral() : { left: 0.771, right: 0.771, weight: 0 },
  );
  expect(score(end.state.pilotHit!, w.area.task.polygon).result).toBe("landed");
});

it("offers lift along the launch heading and reverses the local east–west valley breeze", () => {
  const free = new Flight(w, "flight", areaWeather(w, centering.wind));
  free.advance(25, 1, neutral);
  expect(free.current.vario).toBeGreaterThan(1);
  const breeze = (valley: number) =>
    sampleAir(
      areaWeather(w, { ...centering.wind, thermals: 0, speed: 0, valley }),
      v(0, 0, 1600),
      0,
      w,
    );
  expect(breeze(4).x).toBeGreaterThan(Math.abs(breeze(4).y));
  expect(breeze(-4).x).toBeCloseTo(-breeze(4).x);
});

it("keeps the fixed Garda course separate and supports high free routes across the valley", async () => {
  expect(crossCountry(w)).toBeUndefined();
  for (const k of ["open", "triangle"] as const)
    expect(planIssue(w, preset(k, w.area.id))).toBeFalsy();
  const sky = fassaSky(w, true);
  const cells = thermalSections(
    sky.weather.convection!,
    undefined,
    sky.weather.seed,
    3200,
    30,
  );
  expect(cells.some((c) => c.x < -8500 && c.lift > 2)).toBe(true);
  expect(cells.some((c) => c.x > 7000 && c.lift > 2)).toBe(true);
  expect(sky.clouds(30)[0].z).toBeGreaterThan(3343);
  const baldo = await area("monte-baldo");
  expect(() =>
    restore(baldo, new Flight(w, "flight", sky.weather).state),
  ).toThrow("Incompatible");
});
