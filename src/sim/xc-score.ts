import type { Point } from "./area";

// Points for cross-country flights after the DHV-XC rules of the 2026/27
// season (paragraphs 6.2 and 6.3): a start, up to three turnpoints and an end
// are placed on the flown track so that they give the most points. This is a
// game score. It is neither submitted nor recognised anywhere.
export const xcRules = {
  id: "dhv-xc@2026-27",
  // Points per kilometre.
  factor: { free: 1.5, flat: 1.75, fai: 2 },
  // A triangle counts if start and end lie closer together than this share
  // of its length. The gap is deducted.
  gap: 0.2,
  // Shortest leg of an FAI triangle as a share of the total.
  shortest: 0.28,
} as const;
export const xcKinds = ["free", "flat", "fai"] as const;
export type XcKind = (typeof xcKinds)[number];
export type XcScore = {
  kind: XcKind;
  // Scored distance in metres and the points for it.
  metres: number;
  points: number;
  // Start, turnpoints and end on the track.
  path: Point[];
  // Metres between start and end of a triangle.
  gap: number;
};

const between = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const xcPoints = (kind: XcKind, metres: number) =>
  Math.round((metres / 1000) * xcRules.factor[kind] * 100) / 100;

// Points of five places in flight order, before rounding.
function rate(kind: XcKind, p: Point[]) {
  if (kind === "free") {
    let metres = 0;
    for (let i = 1; i < p.length; i++) metres += between(p[i - 1], p[i]);
    return metres;
  }
  const legs = [between(p[1], p[2]), between(p[2], p[3]), between(p[3], p[1])];
  const length = legs[0] + legs[1] + legs[2],
    gap = between(p[0], p[4]);
  if (!length || gap >= xcRules.gap * length) return 0;
  const fai = Math.min(...legs) >= xcRules.shortest * length;
  if (kind === "fai" && !fai) return 0;
  return length - gap;
}

// Longest way over at most three turnpoints, by dynamic programming.
function longest(track: readonly Point[]) {
  const n = track.length;
  let reach = new Float64Array(n);
  const from: Int32Array[] = [];
  for (let leg = 0; leg < 4; leg++) {
    const next = new Float64Array(n),
      previous = new Int32Array(n);
    for (let j = 0; j < n; j++)
      for (let i = 0; i <= j; i++) {
        const metres = reach[i] + between(track[i], track[j]);
        if (metres > next[j]) {
          next[j] = metres;
          previous[j] = i;
        } else if (!i) previous[j] = j;
      }
    reach = next;
    from.push(previous);
  }
  let at = 0;
  for (let j = 1; j < n; j++) if (reach[j] > reach[at]) at = j;
  const best = [at];
  for (let leg = 3; leg >= 0; leg--) best.unshift(from[leg][best[0]]);
  return best;
}

// Best triangle of each kind. For every first and last turnpoint the closest
// approach of the track before the one and after the other is known.
function triangles(track: readonly Point[]) {
  const n = track.length;
  const far = new Float64Array(n * n),
    gap = new Float64Array(n * n),
    start = new Int32Array(n * n),
    end = new Int32Array(n * n);
  for (let a = 0; a < n; a++)
    for (let c = n - 1; c >= a; c--) {
      const k = a * n + c;
      far[k] = far[c * n + a] = gap[k] = between(track[a], track[c]);
      start[k] = a;
      end[k] = c;
      for (const other of [a ? k - n : -1, c < n - 1 ? k + 1 : -1])
        if (other >= 0 && gap[other] < gap[k]) {
          gap[k] = gap[other];
          start[k] = start[other];
          end[k] = end[other];
        }
    }
  const best = { flat: 0, fai: 0 };
  const found: { flat?: number[]; fai?: number[] } = {};
  for (let a = 0; a < n; a++)
    for (let c = a + 2; c < n; c++) {
      const k = a * n + c,
        base = far[k],
        open = gap[k];
      for (let b = a + 1; b < c; b++) {
        const first = far[a * n + b],
          second = far[b * n + c];
        const length = base + first + second,
          metres = length - open;
        if (metres <= best.fai && metres <= best.flat) continue;
        if (open >= xcRules.gap * length) continue;
        if (metres > best.flat) {
          best.flat = metres;
          found.flat = [start[k], a, b, c, end[k]];
        }
        if (
          metres > best.fai &&
          Math.min(base, first, second) >= xcRules.shortest * length
        ) {
          best.fai = metres;
          found.fai = [start[k], a, b, c, end[k]];
        }
      }
    }
  return found;
}

// Move the places one after the other along the full track while that still
// gains distance.
function refine(
  kind: XcKind,
  track: readonly Point[],
  places: number[],
  stride: number,
) {
  const at = [...places];
  const value = () =>
    rate(
      kind,
      at.map((i) => track[i]),
    );
  let best = value();
  for (let step = stride; step >= 1; step = step > 1 ? step >> 1 : 0)
    for (let round = 0; round < 12; round++) {
      const before = best;
      for (let k = 0; k < at.length; k++) {
        const old = at[k];
        let keep = old;
        for (let move = -4; move <= 4; move++) {
          const i = old + move * step;
          if (i < (at[k - 1] ?? 0) || i > (at[k + 1] ?? track.length - 1))
            continue;
          at[k] = i;
          const now = value();
          if (now > best) {
            best = now;
            keep = i;
          }
        }
        at[k] = keep;
      }
      if (best <= before) break;
    }
  return { metres: best, at };
}

// The search uses an even selection of the track. The result is then moved
// to the exact places on the complete track.
export function xcScore(
  track: readonly Point[],
  detail = 180,
): XcScore | undefined {
  if (track.length < 2) return;
  const n = Math.min(track.length, detail);
  const pick = Array.from({ length: n }, (_, i) =>
    Math.round((i * (track.length - 1)) / (n - 1)),
  );
  const coarse = pick.map((i) => track[i]);
  const stride = Math.ceil(track.length / n);
  const found: Partial<Record<XcKind, number[]>> = {
    free: longest(coarse),
    ...triangles(coarse),
  };
  let best: XcScore | undefined;
  for (const kind of xcKinds) {
    const places = found[kind];
    if (!places) continue;
    const { metres: exact, at } = refine(
      kind,
      track,
      places.map((i) => pick[i]),
      stride,
    );
    const metres = Math.round(exact);
    const points = xcPoints(kind, metres);
    if (points <= (best?.points ?? 0)) continue;
    const path = at.map((i) => track[i]);
    best = {
      kind,
      metres,
      points,
      path,
      gap: kind === "free" ? 0 : between(path[0], path[4]),
    };
  }
  return best;
}
