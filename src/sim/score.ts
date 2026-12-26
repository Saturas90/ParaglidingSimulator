import { center, inside, type Point } from "./area";
import { rad } from "./math";
import type { Contact } from "./flight";
export function score(hit: Contact, polygon: Point[]) {
  if (hit.body !== "pilot") throw Error("Pilot contact required");
  const { x, y } = hit.position,
    c = center(polygon),
    onTarget = inside(polygon, x, y);
  const hard =
    hit.normalSpeed > 2 ||
    hit.tangentSpeed > 8.6 ||
    Math.abs(hit.bank) > 25 * rad ||
    Math.abs(hit.pitch) > 0.32;
  return {
    onTarget,
    hard,
    offset: Math.hypot(x - c.x, y - c.y),
    result: hit.water
      ? "water"
      : hard
        ? "hard"
        : onTarget
          ? "landed"
          : "outside",
  } as const;
}
