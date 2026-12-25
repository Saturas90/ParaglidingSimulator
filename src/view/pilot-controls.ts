import { Euler, Quaternion, Vector3 } from "three";

export function pilotControls(side: number) {
  const hip = new Vector3(side * 0.348, 0.822, -0.456);
  const ring = new Vector3(side * 0.54, 1.61, -0.69);
  const brakeLead = ring.clone().add(new Vector3(side * 0.027, 0, 0.017));
  const direction = ring.clone().sub(hip).normalize();
  const guideMount = hip.clone().lerp(ring, 0.79);
  const guide = guideMount.clone().add(new Vector3(side * 0.077, 0, 0.011));
  const shoulder = new Vector3(side * 0.217, 1.061, 0.008);
  const upperLength = 0.354;
  const forearmLength = 0.372;

  // The line ties to the top of the webbing loop held in the glove.
  const gloveScale = 0.9;
  const knotInGlove = new Vector3(-side * 0.041, 0.072, 0.012);
  const wristInGlove = new Vector3(0, -0.094, 0).sub(knotInGlove);
  const knot = new Vector3();
  const hand = new Vector3();
  const grip = new Quaternion();
  const elbow = new Vector3();
  const wrist = new Vector3();
  const reach = new Vector3();
  const bend = new Vector3();
  const rotation = new Euler();

  return {
    hip,
    ring,
    brakeLead,
    guideMount,
    guide,
    direction,
    shoulder,
    gloveScale,
    knotInGlove,
    pose(brake: number, pull: number) {
      // The guide, line and grip share one rail offset to the outside of the
      // riser. Inflation raises the hands along the same rail.
      knot
        .copy(guide)
        .addScaledVector(direction, -0.27 - 0.279 * brake + 0.126 * pull);
      grip.setFromEuler(
        rotation.set(
          -0.43 - 0.36 * brake,
          -side * 0.14,
          side * (0.18 - 0.1 * brake),
        ),
      );
      hand
        .copy(knotInGlove)
        .applyQuaternion(grip)
        .multiplyScalar(-gloveScale)
        .add(knot);
      wrist
        .copy(wristInGlove)
        .applyQuaternion(grip)
        .multiplyScalar(gloveScale)
        .add(knot);

      // Solve the elbow on the circle shared by the upper arm and forearm,
      // with the elbow pointing out and down. Both sleeve lengths stay fixed.
      reach.subVectors(wrist, shoulder);
      const distance = reach.length();
      reach.divideScalar(distance);
      const along =
        (distance ** 2 + upperLength ** 2 - forearmLength ** 2) /
        (2 * distance);
      bend.set(side, -0.75, 0.28);
      bend.addScaledVector(reach, -bend.dot(reach)).normalize();
      elbow
        .copy(shoulder)
        .addScaledVector(reach, along)
        .addScaledVector(bend, Math.sqrt(upperLength ** 2 - along ** 2));

      return { knot, hand, grip, elbow, wrist };
    },
  };
}
