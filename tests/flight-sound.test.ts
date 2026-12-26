import { expect, it } from "vitest";
import { area } from "../tools/areas";
import { v } from "../src/sim/math";
import { Flight } from "../src/sim/session";
import { flightMix } from "../src/ui/flight-sound";

const world = await area("test");
const trim = new Flight(world, "flight").current;
const cruise = flightMix(trim)!;

it("follows three-dimensional airspeed even in a moving air mass", () => {
  const moving = flightMix({
    ...trim,
    ground: 22,
    vario: trim.vario + 3,
    wind: v(12, 0, 3),
  })!;
  expect(moving.wind).toEqual(cruise.wind);
  const dive = flightMix({ ...trim, vario: -12 })!;
  expect(dive.wind.gain).toBeGreaterThan(cruise.wind.gain);
  expect(dive.wind.rate).toBeGreaterThan(cruise.wind.rate);
  // A steep spiral is still louder and loads the lines more.
  const spiral = flightMix({ ...trim, speed: 17, vario: -18, tension: 3.3 })!;
  expect(spiral.wind.gain).toBeGreaterThan(1.3 * dive.wind.gain);
  const turn = flightMix({ ...trim, speed: 17, vario: -18, tension: 2 })!;
  expect(spiral.lines.gain).toBeGreaterThan(turn.lines.gain);
  expect(spiral.lines.rate).toBe(turn.lines.rate);
});

it("loads and unloads the lines and responds to actual brake travel", () => {
  const turning = flightMix({
    ...trim,
    tension: 1.6,
    canopy: { ...trim.canopy, left: 0.6 },
  })!;
  expect(turning.lines.rate).toBeGreaterThan(cruise.lines.rate);
  expect(turning.lines.pan).toBeLessThan(0);
  expect(turning.fabric.gain).toBeGreaterThan(cruise.fabric.gain);
  const slack = flightMix({ ...trim, tension: 0 })!;
  expect(slack.lines.gain).toBe(0);
  expect(slack.fabric.gain).toBeGreaterThan(cruise.fabric.gain);
});

it.each(["left", "right"] as const)(
  "localises a %s collapse and the subsequent reopening",
  (side) => {
    const folded = {
      ...trim,
      tick: 24,
      inflation: { ...trim.inflation, [side]: 0.3 },
    };
    const collapsing = flightMix(folded, trim)!;
    const opening = flightMix({ ...trim, tick: 48 }, folded)!;
    for (const mix of [collapsing, opening]) {
      expect(mix.fabric.gain).toBeGreaterThan(cruise.fabric.gain);
      expect(Math.sign(mix.fabric.pan)).toBe(side === "left" ? -1 : 1);
    }
    expect(collapsing.lines.gain).toBeLessThan(cruise.lines.gain);
    expect(flightMix(trim, folded)).toEqual(cruise);
  },
);

it("is silent when laid out in calm air, rustles on inflation and stops at contact", () => {
  const ground = new Flight(world, "launch");
  const laid = ground.current;
  const quiet = flightMix(laid)!;
  for (const layer of Object.values(quiet)) expect(layer.gain).toBe(0);
  const raised = ground.advance(1, 1, () => ({
    left: 0,
    right: 0,
    weight: 0,
    risers: 1,
  }));
  expect(raised.airborne).toBe(false);
  expect(flightMix(raised, laid)!.fabric.gain).toBeGreaterThan(
    cruise.fabric.gain,
  );
  expect(flightMix({ ...trim, airborne: false })).toBeNull();
});
