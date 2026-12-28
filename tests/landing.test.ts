import { describe, expect, it } from "vitest";
import { area } from "../tools/areas";
import { areas } from "../src/areas";
import { landingWeather } from "../src/sim/air";
import { center } from "../src/sim/area";
import type { Wing } from "../src/sim/canopy";
import { hz, neutral, type Controls } from "../src/sim/input";
import { clamp, length, rad, sub } from "../src/sim/math";
import { score } from "../src/sim/score";
import { Flight } from "../src/sim/session";
import { chooseWind } from "../src/ui/landing";

const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
// Hold both brakes this far for the flare, short of the stall of each class.
const flare = { A: 0.9, B: 0.77, C: 0.68, D: 0.58 };

describe.each(areas.map((a) => a.id))("landing at %s", async (name) => {
  const w = await area(name);
  // The circuit goes round the side with level ground. In Oberstdorf the
  // slope rises behind the festival hall right next to the meadow, so more
  // room is left on the other side, best a little north of the spot.
  // Height to spare for the last turn depends on where the circles end.
  const [beside, over, entry, spare] =
    name === "nebelhorn"
      ? [-110, 40, -150, 8]
      : [110, 0, 110, name === "bassano" ? 6 : 10];
  const hand = Math.sign(beside);
  const spot = center(w.area.task.polygon);
  const { height: level } = w.surface(spot.x, spot.y);
  const final = w.area.scenarios.approach.heading * rad;
  const begin = (wind: number, wing: Wing = "B") =>
    new Flight(w, "landing", landingWeather(w, wind / 3.6), undefined, wing);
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

  it.each([0, 10, 20, 30])(
    "starts 100 to 200 m up in sight of the field in %s km/h of wind",
    (wind) => {
      const flight = begin(wind);
      const { height, range } = place(flight);
      for (const clearance of [height, flight.current.height]) {
        expect(clearance).toBeGreaterThan(100);
        expect(clearance).toBeLessThan(200);
      }
      // Nearer, the field would lie below the view, farther it gets small.
      expect(range).toBeGreaterThan(290);
      expect(range).toBeLessThan(450);
      const { p, heading } = flight.current;
      const bearing = Math.atan2(spot.x - p.x, spot.y - p.y);
      expect(Math.abs(wrap(bearing - heading))).toBeLessThan(11 * rad);
    },
  );

  it.each([0, 10, 20, 30])(
    "carries a straight glide far over the field in %s km/h of wind",
    (wind) => {
      expect(land(begin(wind), neutral).offset).toBeGreaterThan(150);
      // Aimed at the spot with both brakes, until it falls behind.
      const aimed = begin(wind);
      let at = place(aimed),
        nearest = at;
      while (at.range < nearest.range + 20) {
        aimed.advance(1 / hz, 1, () => {
          const { p, heading, yawRate } = aimed.current;
          const bearing = Math.atan2(spot.x - p.x, spot.y - p.y);
          const turn = wrap(bearing - heading) - 0.5 * yawRate;
          return { left: 0.6, right: 0.6, weight: clamp(1.6 * turn, -1, 1) };
        });
        at = place(aimed);
        if (at.range < nearest.range) nearest = at;
      }
      expect(nearest.height).toBeGreaterThan(60);
      // Stronger wind blows a wing past that only points at the spot.
      if (wind <= 20) expect(nearest.range).toBeLessThan(15);
    },
    20_000,
  );

  // The pilot watches for the first seconds before turning.
  const winds = [0, 7, 14, 19, 25, 30];
  const flights = winds.flatMap((wind) =>
    (["A", "B", "C", "D"] as const).map((wing) => ({ wind, wing })),
  );
  it.each(flights)(
    "lets wing $wing reach the spot in $wind km/h of wind",
    ({ wind, wing }) => {
      const flight = begin(wind, wing);
      const strong = wind >= 20;
      let leg: "watch" | "lose" | "downwind" | "base" | "final" | "flare" =
        "watch";
      let side = 1,
        change = 0;
      const legs = new Map<string, number>();
      const result = land(flight, () => {
        const { heading, yawRate, tick, height: clearance } = flight.current;
        change = Math.max(
          change,
          length(sub(flight.current.wind, flight.state.weather.wind)),
        );
        const { along, right, height } = place(flight);
        // Until touchdown the air still carries the wing this far back. Seen
        // from the moving air, every wind asks for the same pattern.
        const ahead = along - ((wind / 3.6) * Math.max(height, 0)) / 1.08;
        const towards = (a: number, r: number) =>
          final + Math.atan2(r - right, a - ahead);
        const back = Math.abs(wrap(heading - final - Math.PI));
        let course = final,
          both = 0;
        if (leg === "watch") {
          if (tick >= 10 * hz) leg = "lose";
          return neutral();
        }
        if (leg === "lose" && strong) {
          // Weave against the wind, always turning through it.
          if (Math.abs(right) > 70) side = -Math.sign(right);
          course = final + side * 80 * rad;
          if (height <= Math.hypot(ahead, right) / 8.6 + 4) leg = "final";
        } else if (leg === "lose") {
          const near = Math.hypot(ahead - over, right - entry) < 35;
          course =
            near || legs.has("circle") ? heading + 1.2 : towards(over, entry);
          if (near && !legs.has("circle")) legs.set("circle", height);
          if (legs.has("circle") && height < 78 && back < 0.5) leg = "downwind";
        } else if (leg === "downwind") {
          course = towards(-600, beside);
          // Turn in with just enough height for the base leg and the final.
          if (ahead < -40 && height <= 110 / 9 + (45 - ahead) / 8 + spare)
            leg = "base";
        } else if (leg === "base") {
          course = final - (Math.PI / 2) * hand;
          if (right * hand < 28) leg = "final";
        }
        if (leg === "final") {
          course = towards(Math.max(ahead + 45, 0), 0);
          // The brakes take away what is too high.
          if (clearance > 5)
            both = clamp(
              (height + (ahead + 8) / 8.6) / 8,
              0,
              strong ? 0.45 : 0.6,
            );
          if (clearance < 2) leg = "flare";
        }
        if (leg === "flare") {
          course = heading;
          both = flare[wing];
        }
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
      expect(change).toBe(0);
      const end = JSON.stringify({
        legs: [...legs],
        ...place(flight),
        ...result,
      });
      expect(result.result, end).toBe("landed");
      expect(result.offset, end).toBeLessThan(35);
      // The heights the help text gives as a guide. More wind leaves less
      // height once the wing has reached its place beside the field.
      if (wind > 14 || wing !== "B") return;
      expect(Math.abs(legs.get("downwind")! - 70)).toBeLessThan(12);
      expect(Math.abs(legs.get("base")! - 50)).toBeLessThan(12);
      expect(Math.abs(legs.get("final")! - 35)).toBeLessThan(12);
    },
    20_000,
  );
});

it("draws a new landing wind from 0 to 30 km/h or keeps the chosen one", () => {
  const drawn = [0, 0.5, 0.9999].map((n) =>
    chooseWind({ random: true, speed: 12 }, () => n),
  );
  expect(drawn.map((speed) => Math.round(speed * 3600))).toEqual([
    0, 15000, 30000,
  ]);
  expect(chooseWind({ random: false, speed: 12 }) * 3.6).toBeCloseTo(12);
});
