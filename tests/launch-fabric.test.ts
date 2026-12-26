import { Vector3 } from "three";
import { expect, it } from "vitest";
import { practiceWeather } from "../src/sim/air";
import { deform, foil } from "../src/sim/canopy";
import { initial } from "../src/sim/flight";
import { neutral } from "../src/sim/input";
import { Flight, type Frame } from "../src/sim/session";
import { launchFabric } from "../src/view/launch-fabric";
import { area } from "../tools/areas";

const hill = await area("monte-baldo");
const heading = initial(hill, "reverse").heading;
const weather = practiceWeather(heading, { speed: 3.5, from: 0, gust: 0 });
const pull = { ...neutral(), risers: 1 };

function shape(frame: Frame, u: number, angle: number, reshape = true) {
  const node = foil(u, angle);
  const side = u < 0 ? "left" : "right";
  const { x, y, z } = deform(
    node,
    frame.canopy[side],
    frame.inflation[side],
    frame.flow,
    frame.launch?.drape,
  );
  const point = new Vector3(x, y, z);
  if (reshape) launchFabric(frame)(node, point);
  return point;
}

function thickness(frame: Frame, u: number, angle: number) {
  const opposite = 2 * Math.PI - angle;
  return (
    shape(frame, u, angle).distanceTo(shape(frame, u, opposite)) /
    (foil(u, angle).y - foil(u, opposite).y)
  );
}

it("opens the middle intake before the rear or ears and relaxes to resting cloth after an abort", () => {
  const flight = new Flight(hill, "reverse", weather);
  const resting = flight.current;
  const opening = flight.advance(0.23, 1, () => pull);
  expect(shape(resting, 0, 0).z).toBeGreaterThan(shape(resting, 0, Math.PI).z);
  const nose = Math.PI / 3;
  const rear = (2 * Math.PI) / 3;
  const middle = thickness(opening, 0, nose);
  expect(middle).toBeGreaterThan(0.55);
  expect(thickness(opening, 0, rear)).toBeLessThan(middle - 0.15);
  expect(thickness(opening, 0.88, nose)).toBeLessThan(middle - 0.4);
  expect(shape(opening, 0, 0).y).toBeGreaterThan(shape(resting, 0, 0).y + 0.2);

  const aborted = flight.advance(5, 1, neutral);
  expect(thickness(aborted, 0, nose)).toBeCloseTo(
    thickness(resting, 0, nose),
    2,
  );
  const hem = shape(aborted, 0.88, Math.PI);
  expect(hem.distanceTo(shape(resting, 0.88, Math.PI))).toBeLessThan(0.01);
  expect(shape({ ...aborted, tick: aborted.tick + 1 }, 0.88, Math.PI)).toEqual(
    hem,
  );
});

it("keeps a vented half visibly thinner and hands off a loaded wing at its flight shape", () => {
  const flight = new Flight(hill, "reverse", weather);
  const vent = { ...pull, collapse: 1 };
  const uneven = flight.advance(0.45, 1, () => vent);
  const inlet = Math.PI / 3;
  expect(thickness(uneven, -0.65, inlet)).toBeGreaterThan(0.75);
  expect(thickness(uneven, 0.65, inlet)).toBeLessThan(0.15);

  const forward = new Flight(
    hill,
    "launch",
    practiceWeather(heading, { speed: 5, from: 0, gust: 0 }),
  );
  let loaded = forward.current;
  const airborne = forward.advance(5, 1, () => {
    if (forward.current.launch) loaded = forward.current;
    return pull;
  });
  expect(airborne.airborne).toBe(true);
  expect(shape(loaded, 0.95, inlet)).toEqual(shape(loaded, 0.95, inlet, false));
});
