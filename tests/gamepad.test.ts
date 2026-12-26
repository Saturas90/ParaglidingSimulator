import { expect, it } from "vitest";
import { Flight, KeyboardFlight } from "../src/sim/session";
import { neutral } from "../src/sim/input";
import {
  controls,
  defaults,
  deviceKey,
  initialBinding,
  rigControls,
  type Pad,
  type Profile,
} from "../src/ui/pad-input";
import { area } from "../tools/areas";

const world = await area("test");
const standard: Pad = {
  index: 0,
  id: "Pad",
  mapping: "standard",
  axes: [-0.55, 0, 0, 0],
  buttons: Array.from({ length: 8 }, (_, i) => ({
    value: i === 6 ? 0.515 : i === 7 ? 0.03 : 0,
  })),
};
const trim: Profile = {
  left: { source: "a2", zero: 0.6, full: -0.4, dead: 0.1 },
  right: { source: "a1", zero: -1, full: 0.6, dead: 0.2 },
  weight: { source: "a0", negative: 0.7, zero: 0.2, full: -0.8, dead: 0.1 },
};
it("reads axis zero independently on identical handles and a separate weight sensor", () => {
  const handle = (index: number, value: number): Pad => ({
    id: "USB grip",
    mapping: "",
    buttons: [],
    index,
    axes: [value],
  });
  const left = handle(1, 0.2),
    right = handle(3, 0.03);
  const weight = { ...handle(4, -0.55), id: "Seat" };
  const rig = {
    devices: {
      left: deviceKey(left),
      right: deviceKey(right),
      weight: deviceKey(weight),
    },
    profile: {
      left: {
        ...initialBinding(left, "left"),
        zero: 0.75,
        full: -0.25,
        dead: 0.1,
      },
      right: initialBinding(right, "right"),
      weight: initialBinding(weight, "weight"),
    },
  };
  const pads = [standard, weight, right, left];
  const read = rigControls(pads, rig)!;
  expect(read.left).toBeCloseTo(0.5);
  expect(read.right).toBeCloseTo(0.5);
  expect(read.weight).toBeCloseTo(-0.5);
  expect(rigControls([handle(3, 1), handle(1, 1), weight], rig)).toEqual({
    left: 0,
    right: 1,
    weight: read.weight,
  });
  for (const pad of [left, right, weight]) {
    expect(
      rigControls(
        pads.filter((p) => p !== pad),
        rig,
      ),
    ).toBeNull();
  }
  expect(
    rigControls(pads, {
      ...rig,
      devices: { ...rig.devices, right: deviceKey(left) },
    }),
  ).toBeNull();
});
it("uses analog trigger values and maps an asymmetric reversed stick independently of both brakes", () => {
  const values = controls(standard, defaults(standard))!;
  expect(values.left).toBeCloseTo(0.5);
  expect(values.right).toBe(0);
  expect(values.weight).toBeCloseTo(-0.5);
  const read = (...axes: number[]) => controls({ ...standard, axes }, trim)!;
  const mid = read(0.475, -0.04, 0.05);
  expect(mid.left).toBeCloseTo(0.5);
  expect(mid.right).toBeCloseTo(0.5);
  expect(mid.weight).toBeCloseTo(-0.5);
  expect(read(-0.35, -1, 0.6).weight).toBeCloseTo(0.5);
  expect(read(-1, 1, -1)).toEqual({ left: 1, right: 1, weight: 1 });
  expect(read(0.18, -0.9, 0.95)).toEqual({ left: 0, right: 0, weight: 0 });
  expect(read(1, -1, 0.6).weight).toBe(-1);
});
it.each([
  ["lost axis", { axes: [0, 0] }, {}],
  ["invalid sample", { axes: [NaN, 0, 0] }, {}],
  ["short travel", {}, { left: { ...trim.left, full: 0.61 } }],
  ["misplaced centre", {}, { weight: { ...trim.weight, negative: -0.3 } }],
  ["shared input", {}, { right: { ...trim.right, source: "a2" } }],
] as const)("rejects an unusable reading (%s)", (_, pad, settings) => {
  expect(
    controls({ ...standard, ...pad }, { ...trim, ...settings }),
  ).toBeNull();
});
it("applies sampled controls prospectively with keys, preserves independent inputs and clears on pause", () => {
  const flight = new Flight(world, "flight");
  const live = new KeyboardFlight(flight, 0);
  const axes = { left: 0.42, right: 0.83, weight: -0.31 };
  live.sample(50, axes);
  live.input(75, "KeyA", true);
  live.input(75, "KeyE", true);
  live.disturb(75, 0.25);
  live.sample(100, { ...axes, right: 0 });
  live.pause(125);
  expect(flight.inputs.slice(0, 6)).toEqual(Array(6).fill(neutral()));
  expect(flight.inputs.slice(6, 9)).toEqual(
    Array(3).fill({ ...axes, collapse: 0 }),
  );
  expect(flight.inputs.slice(9, 12)).toEqual(
    Array(3).fill({ ...axes, collapse: 0.25 }),
  );
  expect(flight.inputs.slice(12)).toEqual(
    Array(3).fill({ ...axes, right: 0, collapse: 0.25 }),
  );
  live.sample(500, axes);
  live.resume(1000);
  expect(live.advanceTo(1025).controls).toEqual(neutral());
  const replay = new Flight(world, "flight");
  replay.advance(0.15, 1, (tick) => flight.inputs[tick]);
  expect(replay.state).toEqual(flight.state);
});
