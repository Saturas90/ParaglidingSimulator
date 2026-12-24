import { expect, it } from "vitest";
import { rad, v } from "../src/sim/math";
import { flightComputer } from "../src/view/flight-display";

const read = flightComputer([
  [90, 180],
  [110, 180],
  [110, 220],
  [90, 220],
]);
const flight = {
  p: v(100, -2340, 1325.7),
  height: 342.4,
  speed: 10,
  ground: 7.8,
  vario: -1.26,
  heading: -0.3 * rad,
};

it("shows both altitude references, drift, signed sink and horizontal range to the active field", () => {
  expect(read(flight)).toEqual({
    msl: 1326,
    agl: 342,
    air: 36,
    ground: 28,
    vario: "-1.3",
    heading: 0,
    bearing: 0,
    distance: "2.54 km",
    overField: false,
  });
});

it.each([
  [450, 200, 190, 90, 276, "100 m", false],
  [-90, 95, 200, 270, 90, "5 m", true],
  [359.6, 100, 210, 0, 180, "10 m", true],
  [0, 100, 200, 0, null, "0 m", true],
] as const)(
  "navigates from heading %d near (%d, %d)",
  (angle, x, y, heading, bearing, distance, overField) => {
    const reading = read({
      ...flight,
      p: v(x, y, 950),
      heading: angle * rad,
      vario: overField ? -0.01 : 1.28,
    });
    expect(reading).toMatchObject({
      heading,
      bearing,
      overField,
      distance,
      vario: overField ? "0.0" : "+1.3",
    });
  },
);
