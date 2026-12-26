import { MathUtils, type Vector3 } from "three";
import { profile, type foil } from "../sim/canopy";
import type { Frame } from "../sim/session";
import { foldedThickness } from "./canopy-cloth";

const { lerp, smoothstep } = MathUtils;

export function launchFabric(s: Frame) {
  const { drape, support } = s.launch ?? { drape: 0, support: 1 };
  // The takeoff condition requires support > 1, so a loaded wing already
  // has its normal flight shape immediately before the ground phase ends.
  const blend = 1 - smoothstep(support, 0.62, 0.97);
  const slack = 1 - smoothstep(s.tension, 0.12, 0.78);
  const { left, right } = s.inflation;
  let previousU = NaN;
  let span = 0;
  let arch = 0;
  let chord = 0;
  let pressure = 0;
  let thickness = 0;
  let broadFold = 0;
  let fineFold = 0;
  let sin = 0,
    cos = 1;

  return (node: ReturnType<typeof foil>, point: Vector3) => {
    if (!blend) return;
    const { u, nose } = node;
    if (u !== previousU) {
      previousU = u;
      span = u * u;
      arch = 1 - Math.sqrt(1 - 0.94 * span);
      chord = profile.chord * (1 - 0.47 * arch);
      pressure = lerp(left, right, smoothstep(u, -0.21, 0.21));
      // deform() has already flattened the skin for ground contact and for
      // underinflated tips. Keep track of that thickness before reshaping it.
      const fill = u < 0 ? left : right;
      thickness = lerp(foldedThickness(u, fill), 0.06, drape);
      // On the hill the lower skin with its line tabs faces up. The nose
      // rolls skyward, then forwards, leaving the trailing hem behind.
      const angle =
        Math.PI *
        smoothstep(drape * (1 - (0.22 - 0.1 * span) * pressure), 0, 1);
      sin = Math.sin(angle);
      cos = Math.cos(angle);
      broadFold = Math.sin(22 * u + 2.4 * (1 - drape));
      fineFold = Math.sin(51 * u + 0.8 - 1.8 * (1 - drape));
    }

    // The intake near the middle opens with very little air. At the same
    // pressure the rear panels and outer cells still trail behind.
    const aft = 1 - nose;
    const onset = 0.025 + 0.34 * span + 0.21 * aft;
    const open = smoothstep(pressure, onset, onset + 0.42);
    const loose = slack * (1 - open);
    const raisedLip = drape * open * nose * nose * (1 - 0.7 * span);
    const fold = (1 - 0.42 * nose) * broadFold + 0.43 * aft * fineFold;
    const skin = node.y + 2.45 * arch - chord * 0.045 * (2 * nose - 1);

    const along = node.z - 0.63 * arch;
    const profileHeight = skin * lerp(0.055, 1, open);

    // Folds are tied to the cloth. As it lifts they pull flatter, or recur
    // in the same panels when pressure falls during an aborted pull.
    point.x += blend * loose * (-0.045 * node.x * (0.35 + aft) + 0.055 * fold);
    point.y +=
      blend *
      (cos * profileHeight -
        skin * thickness -
        sin * along +
        0.45 * raisedLip +
        loose * (0.065 + 0.076 * fold - 0.23 * (1 - drape) * aft));
    point.z +=
      blend *
      ((cos - 1) * along +
        sin * profileHeight -
        0.21 * raisedLip +
        loose * (0.1 * fold + 0.25 * span * aft));
  };
}
