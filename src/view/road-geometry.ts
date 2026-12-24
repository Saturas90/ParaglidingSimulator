import { Box2, MathUtils, Vector2 } from "three";
import { inside, type Point } from "../sim/area";
import type { Layers } from "./scenery";

export type Vertex = { x: number; y: number; across: number; along: number };
type House = { bounds: Box2; rings: Point[][] };
type Distance = (p: Vertex) => number;
type Offset = { along: number; left: number; right: number };
export type Verge = { x: number; y: number; dx: number; dy: number; r: number };
const gap = 0.15;
const maxShift = 1.6;

function interpolate(a: Vertex, b: Vertex, t: number) {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    across: a.across + (b.across - a.across) * t,
    along: a.along + (b.along - a.along) * t,
  };
}

// All pieces stay convex. Carry the original longitudinal texture coordinate
// and bridge station through every cut, including terrain and field edges.
function split(face: Vertex[], distance: Distance) {
  if (face.every((p) => distance(p) >= 0)) return [face, []];
  if (face.every((p) => distance(p) <= 0)) return [[], face];
  const above: Vertex[] = [],
    below: Vertex[] = [];
  let a = face.at(-1)!;
  let da = distance(a);
  for (const b of face) {
    const db = distance(b);
    if (da * db < 0) {
      const mid = interpolate(a, b, da / (da - db));
      above.push(mid);
      below.push(mid);
    }
    if (db >= 0) above.push(b);
    if (db <= 0) below.push(b);
    a = b;
    da = db;
  }
  return [above, below];
}

export function partition(polygons: Vertex[][], distance: Distance) {
  const result: Vertex[][] = [];
  for (const face of polygons)
    for (const part of split(face, distance))
      if (part.length >= 3) result.push(part);
  return result;
}

// Remove a narrow rectangle along a finite wall, extending past both ends.
// The gap also covers centimetre rounding and the final Float32 positions.
function withoutWall(face: Vertex[], planes: Distance[]) {
  if (planes.some((plane) => face.every((p) => plane(p) >= 0))) return [face];
  const kept: Vertex[][] = [];
  let rest = face;
  for (const distance of planes) {
    const [outside, inside] = split(rest, distance);
    if (inside.length < 3) return [face];
    if (outside.length >= 3) kept.push(outside);
    rest = inside;
  }
  return kept;
}

function trim(faces: Vertex[][], { rings, bounds }: House) {
  const { min, max } = bounds;
  const clear: Vertex[][] = [];
  faces = faces.filter((face) => {
    if (
      face.every((p) => p.x < min.x) ||
      face.every((p) => p.x > max.x) ||
      face.every((p) => p.y < min.y) ||
      face.every((p) => p.y > max.y)
    ) {
      clear.push(face);
      return false;
    }
    return true;
  });
  if (!faces.length) return clear;
  for (const ring of rings) {
    for (const [i, [x, y]] of ring.entries()) {
      const [u, v] = ring[(i + 1) % ring.length];
      const length = Math.hypot(u - x, v - y);
      const dx = (u - x) / length,
        dy = (v - y) / length;
      const planes: Distance[] = [
        (p) => (p.x - x) * dy - (p.y - y) * dx - gap,
        (p) => (p.y - y) * dx - (p.x - x) * dy - gap,
        (p) => (x - p.x) * dx + (y - p.y) * dy - gap,
        (p) => (p.x - u) * dx + (p.y - v) * dy - gap,
      ];
      faces = faces.flatMap((face) => withoutWall(face, planes));
    }
  }
  // With every wall removed, each remaining convex piece is entirely
  // inside the masonry or entirely outside it, including inner courts.
  for (const face of faces) {
    const x = face.reduce((s, p) => s + p.x, 0) / face.length;
    const y = face.reduce((s, p) => s + p.y, 0) / face.length;
    if (
      !inside(rings[0], x, y) ||
      rings.some((ring, i) => i > 0 && inside(ring, x, y))
    )
      clear.push(face);
  }
  return clear;
}

// Intersect the lateral line with each footprint by even/odd parity.
// A small move towards the nearest usable gap keeps alleys connected
// where an old footprint obscures the mapped centre of a newer path.
function adjustment(row: Vertex[], houses: House[]): Offset | undefined {
  const [a, b] = row;
  const x = (a.x + b.x) / 2,
    y = (a.y + b.y) / 2;
  const width = Math.hypot(b.x - a.x, b.y - a.y);
  if (width < 0.01) return;
  const dx = (b.x - a.x) / width,
    dy = (b.y - a.y) / width;
  const blocked: [number, number][] = [];
  for (const {
    rings,
    bounds: { min, max },
  } of houses) {
    const limit = width / 2 + maxShift;
    if (
      x + limit < min.x ||
      x - limit > max.x ||
      y + limit < min.y ||
      y - limit > max.y
    )
      continue;
    const cuts: number[] = [];
    for (const ring of rings) {
      let [px, py] = ring.at(-1)!;
      let d = (px - x) * dy - (py - y) * dx;
      for (const [qx, qy] of ring) {
        const e = (qx - x) * dy - (qy - y) * dx;
        if (d > 0 !== e > 0) {
          const t = d / (d - e);
          cuts.push(
            (px - x + t * (qx - px)) * dx + (py - y + t * (qy - py)) * dy,
          );
        }
        px = qx;
        py = qy;
        d = e;
      }
    }
    cuts.sort((a, b) => a - b);

    for (let i = 1; i < cuts.length; i += 2)
      if (cuts[i - 1] < limit && cuts[i] > -limit)
        blocked.push([cuts[i - 1] - gap, cuts[i] + gap]);
  }
  if (!blocked.length) return;
  return fitGap(blocked, width, a.along);
}

// Pick the free interval closest to the source point. Translate the ribbon
// within the local limit, then narrow it only as much as the walls require.
function fitGap(blocked: [number, number][], width: number, along: number) {
  blocked.sort((a, b) => a[0] - b[0]);
  const radius = width / 2;
  const minWidth = Math.min(0.4, width);
  let start = -Infinity,
    nearest = Infinity,
    result: Offset | undefined;
  function consider(end: number) {
    if (end - start < minWidth) return;
    const distance = Math.max(start, -end, 0);
    if (distance >= nearest) return;
    const half = Math.min(radius, (end - start) / 2);
    const centre = MathUtils.clamp(0, start + half, end - half);
    const shift = MathUtils.clamp(centre, -maxShift, maxShift);
    const left = Math.max(start, shift - radius);
    const right = Math.min(end, shift + radius);
    if (right - left < minWidth - 1e-6) return;
    nearest = distance;
    result = { along, left: left + radius, right: right - radius };
  }
  for (const [lo, hi] of blocked) {
    consider(lo);
    start = Math.max(start, hi);
  }
  consider(Infinity);
  return result && (result.left || result.right) ? result : undefined;
}

// Taper the displacement of each edge into adjoining segments. Use the
// strongest request on either side at each station. Sharing the same
// distance measure around closed ways keeps their seam continuous.
function offset(
  row: Vertex[],
  targets: Offset[],
  taper: number,
  loop: number,
  end: boolean,
) {
  const [a, b] = row;
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length < 0.01) return 0;
  let leftMin = 0,
    leftMax = 0,
    rightMin = 0,
    rightMax = 0;
  for (const t of targets) {
    const d = Math.abs(a.along - t.along);
    const u = Math.min(d, loop - d) / taper;
    if (u >= 1) continue;
    const weight = 1 - u * u * (3 - 2 * u);
    leftMin = Math.min(leftMin, weight * t.left);
    leftMax = Math.max(leftMax, weight * t.left);
    rightMin = Math.min(rightMin, weight * t.right);
    rightMax = Math.max(rightMax, weight * t.right);
  }
  // Separate ways often meet at one open endpoint. Keep a little
  // pavement on both sides of that node wherever the walls allow it.
  const limit = end ? length / 2 - Math.min(0.25, length / 4) : Infinity;
  const left = Math.min(leftMin + leftMax, limit),
    right = Math.max(rightMin + rightMax, -limit);
  if (length + right - left < 0.01) return 0;
  const dx = (b.x - a.x) / length,
    dy = (b.y - a.y) / length;
  a.x += left * dx;
  a.y += left * dy;
  b.x += right * dx;
  b.y += right * dy;
  return Math.max(Math.abs(left), Math.abs(right));
}

function sample(first: Vertex[], last: Vertex[]) {
  const count = Math.ceil((last[0].along - first[0].along) / 1.25);
  return Array.from({ length: count + 1 }, (_, i) =>
    first.map((p, j) =>
      i === count ? { ...last[j] } : interpolate(p, last[j], i / count),
    ),
  );
}

export function roadCorridor({
  buildings,
  profiles,
}: Pick<Layers, "buildings" | "profiles">) {
  const cell = (x: number) => Math.floor(x / 32);
  const columns = new Map<number, House[]>();
  if (buildings) {
    const omitted = new Set([
      ...buildings.displayOmissions.flight,
      ...buildings.displayOmissions.water,
    ]);
    for (const { id, rings } of buildings.buildings) {
      if (omitted.has(id) || profiles?.underground.has(id)) continue;
      const bounds = new Box2()
        .setFromPoints(rings[0].map(([x, y]) => new Vector2(x, y)))
        .expandByScalar(2 * gap);
      const house = { bounds, rings };
      for (let i = cell(bounds.min.x); i <= cell(bounds.max.x); i++) {
        const items = columns.get(i) ?? [];
        items.push(house);
        columns.set(i, items);
      }
    }
  }
  function candidates(first: Vertex[], last: Vertex[]) {
    const area = new Box2()
      .setFromPoints([...first, ...last].map((p) => new Vector2(p.x, p.y)))
      .expandByScalar(maxShift);
    const nearby = new Set<House>();
    for (let i = cell(area.min.x); i <= cell(area.max.x); i++)
      for (const house of columns.get(i) ?? [])
        if (house.bounds.intersectsBox(area)) nearby.add(house);

    return [...nearby];
  }
  return (points: Vertex[][], width: number, closed: boolean) => {
    const targets: Offset[] = [];
    const segments = points.slice(1).map((last, i) => {
      const first = points[i],
        houses = candidates(first, last);
      if (houses.length)
        for (const row of sample(first, last)) {
          const move = adjustment(row, houses);
          if (move) targets.push(move);
        }
      return { first, last, houses };
    });
    const length = points.at(-1)![0].along;
    const loop = closed ? length : Infinity;
    const taper = Math.max(3, Math.min(8, width * 1.7));
    return segments.map(({ first, last, houses }) => {
      const local = targets.filter((t) => {
        const d = Math.max(
          first[0].along - t.along,
          t.along - last[0].along,
          0,
        );
        const around =
          loop -
          Math.max(
            Math.abs(first[0].along - t.along),
            Math.abs(last[0].along - t.along),
          );
        return Math.min(d, around) < taper;
      });
      const rows = local.length ? sample(first, last) : [first, last];
      const shifts = local.length
        ? rows.map((row) =>
            offset(
              row,
              local,
              taper,
              loop,
              !closed && (row[0].along === 0 || row[0].along === length),
            ),
          )
        : [0, 0];
      const faces: Vertex[][] = [];
      const verges: Verge[] = [];
      let [a, b] = rows[0];
      for (let i = 1; i < rows.length; i++) {
        if (
          i < rows.length - 1 &&
          !shifts[i - 1] &&
          !shifts[i] &&
          !shifts[i + 1]
        )
          continue;
        const [c, d] = rows[i];
        faces.push([a, c, b], [b, c, d]);
        if (shifts[i - 1] || shifts[i]) {
          const x = (a.x + b.x) / 2,
            y = (a.y + b.y) / 2;
          verges.push({
            x,
            y,
            dx: (c.x + d.x) / 2 - x,
            dy: (c.y + d.y) / 2 - y,
            r:
              Math.max(
                Math.hypot(a.x - b.x, a.y - b.y),
                Math.hypot(c.x - d.x, c.y - d.y),
              ) / 2,
          });
        }
        a = c;
        b = d;
      }
      return {
        faces: houses.reduce(trim, faces),
        verges,
        extra: verges.length ? maxShift : 0,
      };
    });
  };
}
