import { Vector3 } from "three";
import { expect, it } from "vitest";
import { pilotControls } from "../src/view/pilot-controls";
import { pilotMotion, type PilotMotionFrame } from "../src/view/pilot-motion";

const cruise: PilotMotionFrame = {
  canopy: { left: 0, right: 0, weight: 0 },
  controls: { left: 0, right: 0, weight: 0, collapse: 0 },
  ground: 10,
  heading: 0,
  height: 100,
  launch: null,
  p: { x: 0, y: 0, z: 100 },
  pitchRate: 0,
  rollRate: 0,
  runDistance: 0,
  takeoffTick: 0,
  tension: 1,
  tick: 1000,
  travel: { forward: 10, right: 0, grade: 0, cross: 0, contact: null },
  vario: -1.08,
  wing: { x: 0, y: 0, z: 107 },
  yawRate: 0,
};

it("articulates under load and during a turn and repeats the same pose on replay", () => {
  const pose = pilotMotion();
  const straight = pose(cruise);
  const shoulder = new Vector3(0, 1.06, 0).applyMatrix4(straight.torso);
  const kneeHeight = straight.right.knee.y;
  const loaded = {
    ...cruise,
    canopy: { ...cruise.canopy, weight: 1 },
    tension: 2,
    pitchRate: 1,
    yawRate: 0.75,
  };
  const turning = pose(loaded);
  expect(
    new Vector3(0, 1.06, 0).applyMatrix4(turning.torso).x - shoulder.x,
  ).toBeGreaterThan(0.05);
  expect(turning.right.knee.y).toBeLessThan(kneeHeight - 0.04);
  expect(new Vector3().applyMatrix4(turning.seat).y).toBeLessThan(-0.015);
  expect(
    new Vector3(0, 0, -1).transformDirection(turning.head).x,
  ).toBeGreaterThan(0.1);
  const before = turning.right.ankle.toArray();
  pose(cruise);
  expect(pose({ ...loaded, tick: 2000 }).right.ankle.toArray()).toEqual(before);
});

it("stands fully before touchdown and eases into the seat after liftoff", () => {
  const pose = pilotMotion();
  const parked = pose({ ...cruise, height: 0 });
  for (const { hip, ankle } of [parked.left, parked.right]) {
    expect(ankle.y + parked.rise).toBeCloseTo(0.137, 3);
    expect(Math.abs(hip.z - ankle.z)).toBeLessThan(0.12);
  }
  const finalApproach = pose({ ...cruise, height: 3 });
  expect(
    new Vector3(0, 1, 0).transformDirection(finalApproach.torso).y,
  ).toBeCloseTo(1);
  expect(
    new Vector3(0, 0.49, -0.072).applyMatrix4(finalApproach.pan).z,
  ).toBeGreaterThan(finalApproach.left.hip.z + 0.1);
  expect(
    new Vector3(0, 0, -1).transformDirection(finalApproach.pan).y,
  ).toBeGreaterThan(0.95);
  expect(finalApproach.left.ankle.y + finalApproach.rise).toBeCloseTo(0.137, 3);

  const rising = { ...cruise, takeoffTick: 1000, runDistance: 7, vario: 2 };
  const initial = pose(rising).left.ankle.y;
  const transition = pose({ ...rising, tick: 1090 }).left.ankle.y;
  const seated = pose({ ...rising, tick: 1200 }).left.ankle.y;
  expect(transition).toBeGreaterThan(initial);
  expect(transition).toBeLessThan(seated);

  for (const weight of [-1, 0, 1]) {
    const approach = {
      ...cruise,
      canopy: { ...cruise.canopy, weight },
      pitchRate: -1,
      rollRate: weight,
    };
    const { left, right } = pose(approach);
    const lengths = [left, right].map(({ hip, knee, ankle }) => [
      hip.distanceTo(knee),
      knee.distanceTo(ankle),
    ]);
    for (const height of [9, 8, 6, 4, 3, 0]) {
      const step = pose({ ...approach, height });
      for (const [index, { hip, knee, ankle }] of [
        step.left,
        step.right,
      ].entries()) {
        expect(hip.distanceTo(knee)).toBeCloseTo(lengths[index][0]);
        expect(knee.distanceTo(ankle)).toBeCloseTo(lengths[index][1]);
        expect(knee.z).toBeLessThan(hip.z);
      }
    }
  }
});

it("keeps the joints connected and the head level through a forward run", () => {
  const pose = pilotMotion();
  const rest = pose(cruise);
  const lengths = [rest.left, rest.right].map(({ hip, knee, ankle }) => [
    hip.distanceTo(knee),
    knee.distanceTo(ankle),
  ]);
  const launch = {
    turn: 0,
    turning: false,
    meanHeadwind: 0,
    aft: 0,
    aftRate: 0,
    lean: 0,
    leanRate: 0,
    drape: 0,
    support: 0.8,
    balanced: true,
  };
  for (const runDistance of [0.5, 0.8, 1.1, 1.4, 1.7, 2, 2.3]) {
    const current = pose({
      ...cruise,
      launch,
      height: 0,
      ground: 4.5,
      travel: { ...cruise.travel, forward: 4.5 },
      controls: { ...cruise.controls, risers: 1 },
      runDistance,
    });
    expect(
      new Vector3(0, 1, 0).transformDirection(current.torso).z,
    ).toBeLessThan(-0.02);
    expect(
      new Vector3(0, 0, -1)
        .transformDirection(current.head)
        .transformDirection(current.torso).y,
    ).toBeCloseTo(0);
    for (const [index, { hip, knee, ankle }] of [
      current.left,
      current.right,
    ].entries()) {
      expect(hip.distanceTo(knee)).toBeCloseTo(lengths[index][0]);
      expect(knee.distanceTo(ankle)).toBeCloseTo(lengths[index][1]);
    }
  }
});

it.each([-1, 1])(
  "keeps the joints connected and brake on its rail through the airborne pose range on side %i",
  (side) => {
    const pose = pilotMotion();
    const rig = pilotControls(side);
    const rest = pose(cruise);
    const initialLeg = side < 0 ? rest.left : rest.right;
    const thigh = initialLeg.hip.distanceTo(initialLeg.knee);
    const shin = initialLeg.knee.distanceTo(initialLeg.ankle);
    const arm = rig.pose(0, 0);
    const sleeve = rig.shoulder.distanceTo(arm.elbow);
    const forearm = arm.elbow.distanceTo(arm.wrist);
    for (const weight of [-1, 1]) {
      for (const pitchRate of [-2, 2]) {
        for (const yawRate of [-2, 2]) {
          for (const left of [0, 1])
            for (const right of [0, 1]) {
              const current = pose({
                ...cruise,
                canopy: { ...cruise.canopy, weight },
                controls: { ...cruise.controls, left, right },
                rollRate: weight,
                pitchRate,
                yawRate,
                tension: 2.5,
              });
              const leg = side < 0 ? current.left : current.right;
              const shoulder = rig.shoulder.clone().applyMatrix4(current.torso);
              expect(leg.hip.distanceTo(leg.knee)).toBeCloseTo(thigh);
              expect(leg.knee.distanceTo(leg.ankle)).toBeCloseTo(shin);
              const brake = side < 0 ? left : right;
              const knotOnRail = rig.pose(brake, 0).knot.clone();
              const { knot, elbow, wrist } = rig.pose(brake, 0, shoulder);
              expect(knot.equals(knotOnRail)).toBe(true);
              const riserX =
                rig.hip.x +
                ((elbow.y - rig.hip.y) * rig.direction.x) / rig.direction.y;
              expect(side * (elbow.x - riserX)).toBeGreaterThan(0.09);
              expect(elbow.distanceTo(shoulder)).toBeCloseTo(sleeve);
              expect(wrist.distanceTo(elbow)).toBeCloseTo(forearm);
            }
        }
      }
    }
  },
);
