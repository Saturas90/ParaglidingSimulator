import { expect, it } from "vitest";
import type { Point } from "../src/sim/area";
import { xcPoints, xcRules, xcScore } from "../src/sim/xc-score";

// Straight legs between the corners with a sample about every 20 m.
function fly(...corners: Point[]) {
  const track: Point[] = [];
  for (let i = 1; i < corners.length; i++) {
    const [a, b] = [corners[i - 1], corners[i]];
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 20);
    for (let k = 0; k < n; k++)
      track.push([
        a[0] + ((b[0] - a[0]) * k) / n,
        a[1] + ((b[1] - a[1]) * k) / n,
      ]);
  }
  return [...track, corners.at(-1)!];
}
// Equilateral triangle with a side of 10 km.
const a: Point = [0, 0],
  b: Point = [10000, 0],
  c: Point = [5000, 5000 * Math.sqrt(3)];

it("gives 1.5 points per kilometre for the longest way over three turnpoints", () => {
  expect(xcScore(fly([0, 0], [8000, 0]))).toMatchObject({
    kind: "free",
    metres: 8000,
    points: 12,
    gap: 0,
  });
  // The fourth corner of this zigzag is one too many.
  const zigzag = xcScore(
    fly([0, 0], [6000, 500], [0, 1000], [6000, 1500], [0, 2000], [500, 2500]),
  )!;
  expect(zigzag.kind).toBe("free");
  expect(zigzag.metres).toBe(Math.round(4 * Math.hypot(6000, 500)));
  expect(zigzag.path).toHaveLength(5);
});

it("tells FAI from flat triangles by the shortest leg and deducts the gap", () => {
  const closed = xcScore(fly(a, b, c, a))!;
  expect(closed).toMatchObject({ kind: "fai", metres: 30000, points: 60 });
  expect(closed.gap).toBe(0);
  const partial = xcScore(fly(a, b, c, [2500, 2500 * Math.sqrt(3)]))!;
  expect(partial).toMatchObject({ kind: "fai", metres: 25000, points: 50 });
  expect(partial.gap).toBeCloseTo(5000);
  const flat = xcScore(fly(a, [20000, 0], [10000, 5000], a))!;
  expect(flat.kind).toBe("flat");
  expect(flat.metres).toBe(Math.round(20000 + 2 * Math.hypot(10000, 5000)));
  expect(flat.points).toBe(xcPoints("flat", flat.metres));
});

it("puts the FAI limit at 28 % for the shortest leg", () => {
  // Isosceles triangles with 20 km around.
  const closed = (short: number) => {
    const long = (20000 - short) / 2;
    const top: Point = [short / 2, Math.sqrt(long ** 2 - (short / 2) ** 2)];
    return xcScore(fly(a, [short, 0], top, a))!;
  };
  expect(closed(5700)).toMatchObject({ kind: "fai", metres: 20000 });
  // With 27.5 % only a slightly smaller triangle meets the limit.
  const cut = closed(5500);
  expect(cut.kind).toBe("fai");
  expect(cut.metres).toBeLessThan(19800);
  expect(cut.metres).toBeGreaterThan(19500);
});

it("counts a triangle only while start and end are less than 20 % apart", () => {
  // Leave the third leg early, with 5.9 or 6.1 km of the 30 km open.
  const open = (gap: number) =>
    xcScore(fly(a, b, c, [gap / 2, (gap / 2) * Math.sqrt(3)]))!;
  expect(open(5900)).toMatchObject({ kind: "fai", metres: 24100 });
  const wide = open(6100);
  // The full triangle no longer counts, a slightly smaller one still can.
  expect(wide.metres).toBeLessThan(23900);
  expect(wide.points).toBeLessThan(open(5900).points);
});

it("finds a triangle after a long approach and before the way to the field", () => {
  const score = xcScore(fly([-4000, -6000], a, b, c, a, [-5000, 3000]))!;
  expect(score.kind).toBe("fai");
  expect(score.metres).toBeGreaterThanOrEqual(30000);
});

it("is close to an exhaustive search on winding tracks", () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const metre = (p: Point, q: Point) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  for (let round = 0; round < 6; round++) {
    const track = Array.from({ length: 16 }, (): Point => [
      random() * 9000,
      random() * 6000,
    ]);
    let best = 0;
    const n = track.length;
    for (let s = 0; s < n; s++)
      for (let i = s; i < n; i++)
        for (let j = i; j < n; j++)
          for (let k = j; k < n; k++)
            for (let e = k; e < n; e++) {
              const [p, q, r] = [track[i], track[j], track[k]];
              const legs = [metre(p, q), metre(q, r), metre(r, p)];
              const length = legs[0] + legs[1] + legs[2];
              const gap = metre(track[s], track[e]);
              best = Math.max(
                best,
                1.5 * (metre(track[s], p) + legs[0] + legs[1]) +
                  1.5 * metre(r, track[e]),
              );
              if (gap < 0.2 * length)
                best = Math.max(
                  best,
                  (Math.min(...legs) >= xcRules.shortest * length ? 2 : 1.75) *
                    (length - gap),
                );
            }
    expect(xcScore(track)!.points).toBeCloseTo(best / 1000, 1);
  }
});

it("rates hours of circling and gliding quickly and needs at least two places", () => {
  expect(xcScore([])).toBeUndefined();
  expect(xcScore([[0, 0]])).toBeUndefined();
  expect(
    xcScore([
      [5, 5],
      [5, 5],
    ]),
  ).toBeUndefined();
  // Four hours at two samples a second.
  const track = Array.from({ length: 28800 }, (_, i): Point => {
    const t = (3 * i) / 28800,
      leg = Math.floor(t),
      [from, to] = [[a, b, c][leg], [b, c, a][leg]];
    return [
      from[0] + (t - leg) * (to[0] - from[0]) + 40 * Math.sin(i / 7),
      from[1] + (t - leg) * (to[1] - from[1]) + 40 * Math.cos(i / 7),
    ];
  });
  const score = xcScore(track)!;
  expect(score.kind).toBe("fai");
  expect(score.metres).toBeGreaterThan(30000);
  expect(score.metres).toBeLessThan(30300);
});
