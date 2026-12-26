import { expect, it } from "vitest";
import { pilotControls } from "../src/view/pilot-controls";

it.each([-1, 1])(
  "keeps the brake line and the grip outside and parallel to the riser on side %i",
  (side) => {
    const rig = pilotControls(side);
    const riser = rig.ring.clone().sub(rig.hip).normalize();
    const open = rig.pose(0, 0).knot.clone();
    const raised = rig.pose(0, 1).knot.clone().sub(open);
    expect(raised.dot(riser)).toBeGreaterThan(0);
    expect(raised.cross(riser).length()).toBeCloseTo(0);

    const clearance = (point: typeof open) =>
      side *
      (point.x - rig.hip.x - ((point.y - rig.hip.y) / riser.y) * riser.x);
    const initial = rig.pose(0, 0);
    const upperLength = initial.elbow.distanceTo(rig.shoulder);
    const forearmLength = initial.wrist.distanceTo(initial.elbow);
    for (const pull of [0, 0.5, 1]) {
      let previousHeight = Infinity;
      for (let step = 0; step <= 20; step++) {
        const { knot, hand, grip, elbow, wrist } = rig.pose(step / 20, pull);
        const line = rig.guide.clone().sub(knot);
        expect(knot.y).toBeLessThan(previousHeight);
        previousHeight = knot.y;
        expect(line.dot(riser)).toBeGreaterThan(0);
        expect(line.cross(riser).length()).toBeCloseTo(0);
        const attachment = rig.knotInGlove
          .clone()
          .applyQuaternion(grip)
          .multiplyScalar(rig.gloveScale)
          .add(hand);
        expect(attachment.distanceTo(knot)).toBeCloseTo(0);
        expect(clearance(hand)).toBeGreaterThan(0.09);
        expect(clearance(wrist)).toBeGreaterThan(0.09);
        expect(clearance(elbow)).toBeGreaterThan(0.09);
        expect(elbow.distanceTo(rig.shoulder)).toBeCloseTo(upperLength);
        expect(wrist.distanceTo(elbow)).toBeCloseTo(forearmLength);
      }
    }
  },
);
