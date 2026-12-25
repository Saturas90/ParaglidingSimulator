import { Vector3 } from "three";
import { expect, it } from "vitest";
import { deform, foil, scaleWing } from "../src/sim/canopy";
import { initial, step } from "../src/sim/flight";
import { hz, neutral } from "../src/sim/input";
import { frame, type Frame } from "../src/sim/session";
import { landingFabric } from "../src/view/landing-fabric";
import { area } from "../tools/areas";

function inflatedPoint(s: Frame, node: ReturnType<typeof foil>) {
  const side = node.u < 0 ? "left" : "right";
  const p = deform(node, s.canopy[side], s.inflation[side], s.flow);
  return new Vector3(p.x, p.y, p.z);
}

it("keeps the approach continuous and leaves a wide, folded canopy with a stopped settling motion", async () => {
  const world = await area("monte-baldo");
  const state = initial(world, "approach");
  const flare = { left: 0.771, right: 0.771, weight: 0 };
  while (!state.pilotHit && state.tick < 40 * hz)
    step(state, state.tick < 20 * hz ? neutral() : flare, world);
  const pilotTouch = frame(state, world, flare);
  expect(pilotTouch.travel.contact).not.toBeNull();
  expect(pilotTouch.wingContact).toBeNull();

  const centre = foil(0, Math.PI / 2);
  const before = inflatedPoint(pilotTouch, centre);
  const touched = before.clone();
  landingFabric(pilotTouch)(centre, touched);
  expect(touched).toEqual(before.multiply(scaleWing(pilotTouch.fill)));

  while (!state.wingHit && state.tick < 40 * hz) step(state, flare, world);
  const wingTouch = frame(state, world, flare);
  expect(wingTouch.wingContact?.water).toBe(false);
  // An almost empty wing must still have its upper skin on top.
  const underside = foil(0, (3 * Math.PI) / 2);
  const top = inflatedPoint(wingTouch, centre);
  const bottom = inflatedPoint(wingTouch, underside);
  const vent = landingFabric(wingTouch);
  vent(centre, top);
  vent(underside, bottom);
  expect(top.y).toBeGreaterThan(bottom.y);
  const ear = foil(1, Math.PI / 2);
  const beforeWingTouch = inflatedPoint(wingTouch, ear);
  const starting = beforeWingTouch.clone();
  landingFabric({ ...wingTouch, wingContact: null })(ear, beforeWingTouch);
  landingFabric(wingTouch)(ear, starting);
  expect(starting.distanceTo(beforeWingTouch)).toBeLessThan(0.01);

  for (let i = 0; i < hz; i++) step(state, flare, world);
  const laid = frame(state, world, flare);
  while (!state.finished && state.tick < 40 * hz) step(state, flare, world);
  const finished = frame(state, world, flare);
  expect(finished.fill).toBeLessThan(laid.fill);

  function cloth(s: Frame, turn: number) {
    const update = landingFabric(s);
    return Array.from({ length: 49 }, (_, i) => {
      const node = foil(i / 24 - 1, turn);
      const point = inflatedPoint(s, node);
      update(node, point);
      return point;
    });
  }
  const upper = cloth(finished, Math.PI / 2);
  const lower = cloth(finished, (3 * Math.PI) / 2);
  expect(upper).toEqual(cloth(laid, Math.PI / 2));
  expect(upper.at(-1)!.x - upper[0].x).toBeGreaterThan(7.5);
  expect(upper.every((p, i) => i === 0 || p.x > upper[i - 1].x)).toBe(true);
  expect(upper.every((p, i) => p.y > lower[i].y && lower[i].y > 0.01)).toBe(
    true,
  );
  const heights = upper.map((p) => p.y);
  expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.12);
  expect(Math.max(...heights)).toBeLessThan(0.33);
});
