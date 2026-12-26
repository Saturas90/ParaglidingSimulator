import { expect, it } from "vitest";
import type { TrackPoint } from "../src/sim/session";
import { hz } from "../src/sim/input";
import { v } from "../src/sim/math";
import { relativePoint, thermalAssistant } from "../src/view/thermal-assistant";

function orbit(direction = 1): TrackPoint[] {
  return Array.from({ length: 41 }, (_, i) => {
    const t = i / 2;
    const a = (direction * t * Math.PI) / 10;
    const wind = { x: 4, y: -2 };
    return {
      tick: hz * t,
      position: v(30 * Math.cos(a) + wind.x * t, 30 * Math.sin(a) + wind.y * t),
      wind,
      vario: 1.5 + direction * Math.cos(a),
    };
  });
}

it.each([1, -1])(
  "locates the stronger sector across wind drift in a turn of sign %i",
  (direction) => {
    const { circle } = thermalAssistant(orbit(direction), 20 * hz);
    expect(circle?.mean).toBeCloseTo(1.5);
    expect(circle?.x).toBeCloseTo(80);
    expect(circle?.y).toBeCloseTo(-40);
    // Facing south, east is left. Reversing the lift gradient reverses the cue.
    const shift = relativePoint(circle!, circle!.core!, Math.PI);
    expect(direction * shift.x).toBeLessThan(-15);
    expect(shift.y).toBeCloseTo(0);
  },
);

it("drops the old estimate when a flight ends, samples go stale or a new turn is incomplete", () => {
  const track = orbit();
  expect(thermalAssistant(track, 21 * hz).circle).toBeUndefined();
  track[20].vario = null;
  expect(thermalAssistant(track, 20 * hz).circle).toBeUndefined();
  expect(thermalAssistant(track.slice(21), 20 * hz).circle).toBeUndefined();
});

it.each(["sink", "uniform", "spike", "faded", "faded with spike"])(
  "withholds a core for %s",
  (condition) => {
    const track = orbit();
    for (const [i, p] of track.entries()) {
      if (condition.startsWith("faded") && i < 20) continue;
      p.vario = condition === "uniform" || condition === "spike" ? 2 : -1;
      if (condition === "spike" && i === 36) p.vario = 8;
      if (condition === "faded with spike" && i === 32) p.vario = 1;
    }
    expect(thermalAssistant(track, 20 * hz).circle?.core).toBeUndefined();
  },
);
