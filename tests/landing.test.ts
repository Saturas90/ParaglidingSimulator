import { describe, expect, it } from "vitest";
import { area } from "../tools/areas";
import { landingWeather } from "../src/sim/air";
import { center } from "../src/sim/area";
import type { Wing } from "../src/sim/canopy";
import { hz, neutral, type Controls } from "../src/sim/input";
import { clamp, dot, forward, rad } from "../src/sim/math";
import { score } from "../src/sim/score";
import { Flight } from "../src/sim/session";

const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
// Hold both brakes this far for the flare, short of the stall of each class.
const flare = { A: 0.9, B: 0.77, C: 0.68, D: 0.58 };

describe.each(["monte-baldo", "fassatal"])("landing at %s", async (name) => {
  const w = await area(name);
  const spot = center(w.area.task.polygon);
  const { height: level } = w.surface(spot.x, spot.y);
  const final = w.area.scenarios.approach.heading * rad;
  const begin = (wing: Wing = "B") =>
    new Flight(w, "landing", landingWeather(w), undefined, wing);
  // Position beside the spot: along the final and to its right.
  function place({ current: { p } }: Flight) {
    const x = p.x - spot.x,
      y = p.y - spot.y;
    return {
      along: x * Math.sin(final) + y * Math.cos(final),
      right: x * Math.cos(final) - y * Math.sin(final),
      range: Math.hypot(x, y),
      height: p.z - level,
    };
  }
  function land(flight: Flight, read: () => Controls) {
    while (!flight.state.pilotHit && flight.state.tick < 300 * hz)
      flight.advance(1 / hz, 1, read);
    return score(flight.state.pilotHit!, w.area.task.polygon);
  }

  it("starts 100 to 200 m up in sight of the field, with wind down the final", () => {
    const flight = begin();
    const { height, range } = place(flight);
    for (const clearance of [height, flight.current.height]) {
      expect(clearance).toBeGreaterThan(100);
      expect(clearance).toBeLessThan(200);
    }
    expect(range).toBeLessThan(500);
    const { p, heading, wind } = flight.current;
    const bearing = Math.atan2(spot.x - p.x, spot.y - p.y);
    expect(Math.abs(wrap(bearing - heading))).toBeLessThan(30 * rad);
    expect(dot(wind, forward(final))).toBeCloseTo(-2);
  });

  it("carries a straight glide far over the field, even aimed at the spot with brakes", () => {
    const flight = begin();
    expect(land(flight, neutral).offset).toBeGreaterThan(400);
    const aimed = begin();
    let nearest = place(aimed);
    land(aimed, () => {
      const at = place(aimed);
      if (at.range < nearest.range) nearest = at;
      const { p, heading, yawRate } = aimed.current;
      const bearing = Math.atan2(spot.x - p.x, spot.y - p.y);
      const turn = wrap(bearing - heading) - 0.5 * yawRate;
      const passed = at.range > nearest.range;
      const weight = passed ? 0 : clamp(1.6 * turn, -1, 1);
      return { left: 0.6, right: 0.6, weight };
    });
    expect(nearest.range).toBeLessThan(15);
    expect(nearest.height).toBeGreaterThan(80);
  });

  it.each(["A", "B", "C", "D"] as const)(
    "lets wing %s circle down beside the field and land near the spot",
    (wing) => {
      const flight = begin(wing);
      const beside = 110;
      let leg: "join" | "circle" | "downwind" | "base" | "final" | "flare" =
        "join";
      const legs = new Map<string, number>();
      const result = land(flight, () => {
        const { heading, yawRate, height: clearance } = flight.current;
        const { along, right, height } = place(flight);
        const towards = (a: number, r: number) =>
          final + Math.atan2(r - right, a - along);
        let course = final,
          both = 0;
        if (leg === "join") {
          course = towards(0, beside);
          if (Math.hypot(along, right - beside) < 35) leg = "circle";
        } else if (leg === "circle") {
          course = heading + 1.2;
          const back = Math.abs(wrap(heading - final - Math.PI));
          if (height < 72 && back < 0.5) leg = "downwind";
        } else if (leg === "downwind") {
          course = towards(-600, beside);
          // Turn in with just enough height for the base leg and the final.
          if (along < -40 && height <= beside / 9 + (45 - along) / 6 + 8)
            leg = "base";
        } else if (leg === "base") {
          course = final - Math.PI / 2;
          if (right < 28) leg = "final";
        } else if (leg === "final") {
          course = towards(Math.max(along + 45, 0), 0);
          // Against the wind the brakes steepen the glide over the ground.
          if (clearance > 5)
            both = clamp((height + (along + 8) / 7.2) / 8, 0, 0.6);
          if (clearance < 2) leg = "flare";
        } else both = flare[wing];
        if (!legs.has(leg)) legs.set(leg, height);
        const steer =
          leg === "flare"
            ? 0
            : clamp(1.6 * (wrap(course - heading) - 0.5 * yawRate), -1, 1);
        return {
          left: both + 0.35 * Math.max(0, -steer),
          right: both + 0.35 * Math.max(0, steer),
          weight: steer,
        };
      });
      expect(result.result).toBe("landed");
      expect(result.offset).toBeLessThan(25);
      // The heights the help text gives as a guide.
      expect(Math.abs(legs.get("downwind")! - 65)).toBeLessThan(15);
      expect(Math.abs(legs.get("base")! - 55)).toBeLessThan(12);
      expect(Math.abs(legs.get("final")! - 40)).toBeLessThan(13);
    },
  );
});
