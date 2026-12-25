import type { Point, Terrain } from "../sim/area";
import { fitOlive } from "./photo-fit";
import type { OrthoData } from "./ortho-data";
import type { VegetationData } from "./vegetation-data";

type Parcel = VegetationData["parcels"][number];
type Plant = {
  x: number;
  y: number;
  angle: number;
  width: number;
  depth: number;
  variation: number;
};
type Edge = { low: number; high: number; start: number; end: number };
type Interval = [number, number];

// Limits also cover very large outlines and winding boundaries with many
// intersections. Thin out exceptional parcels instead of increasing work
// with their footprint area.
const rowLimit = 1024;
const edgeVisitLimit = 1_000_000;
const plantLimit = 24_000;
// The foliage extends a little beyond half the mesh scale along either axis.
const footprint = 0.56;

function outlineAxis(outline: Point[], [x0, y0]: Point) {
  // Area moments give subdivisions of the same parcel edge the same weight.
  let twiceArea = 0;
  let xSum = 0;
  let ySum = 0;
  let xxSum = 0;
  let xySum = 0;
  let yySum = 0;
  for (const [i, [x, y]] of outline.entries()) {
    const [u, v] = outline[(i + 1) % outline.length];
    const a = x - x0;
    const b = y - y0;
    const c = u - x0;
    const d = v - y0;
    const cross = a * d - b * c;
    twiceArea += cross;
    xSum += (a + c) * cross;
    ySum += (b + d) * cross;
    xxSum += (a * a + a * c + c * c) * cross;
    xySum += (2 * a * b + a * d + b * c + 2 * c * d) * cross;
    yySum += (b * b + b * d + d * d) * cross;
  }
  if (!twiceArea) return { x: x0, y: y0, angle: 0 };
  const x = xSum / (3 * twiceArea);
  const y = ySum / (3 * twiceArea);
  const xx = xxSum / (6 * twiceArea) - x * x;
  const xy = xySum / (12 * twiceArea) - x * y;
  const yy = yySum / (6 * twiceArea) - y * y;
  return { x: x + x0, y: y + y0, angle: Math.atan2(2 * xy, xx - yy) / 2 };
}

function acrossBounds(
  outline: Point[],
  x: number,
  y: number,
  u: number,
  v: number,
): Interval {
  let low = Infinity;
  let high = -Infinity;
  for (const [east, north] of outline) {
    const across = (north - y) * u - (east - x) * v;
    low = Math.min(low, across);
    high = Math.max(high, across);
  }
  return [low, high];
}

function edgesForRows(
  rings: Point[][],
  x: number,
  y: number,
  u: number,
  v: number,
) {
  const edges: Edge[] = [];
  for (const ring of rings) {
    const points = ring.map(([east, north]): Point => [
      (east - x) * u + (north - y) * v,
      (north - y) * u - (east - x) * v,
    ]);
    for (const [i, a] of points.entries()) {
      const b = points[(i + 1) % points.length];
      const [p, q] = a[1] <= b[1] ? [a, b] : [b, a];
      if (p[0] !== q[0] || p[1] !== q[1])
        edges.push({ low: p[1], high: q[1], start: p[0], end: q[0] });
    }
  }
  return edges.sort((a, b) => a.low - b.low);
}

function* rowIntervals(
  active: Set<Edge>,
  row: number,
  band: number,
): Generator<Interval> {
  const crossings: number[] = [];
  const cuts: Interval[] = [];
  for (const { low, high, start, end } of active) {
    if (low === high) {
      cuts.push([Math.min(start, end), Math.max(start, end)]);
      continue;
    }
    const alongAt = (across: number) =>
      start + ((across - low) / (high - low)) * (end - start);
    if (low <= row && row < high) crossings.push(alongAt(row));
    // Exclude the projection of every boundary in the band, including hole
    // edges that the centre line misses. Remaining rectangles fit end to end.
    const a = alongAt(Math.max(low, row - band));
    const b = alongAt(Math.min(high, row + band));
    cuts.push([Math.min(a, b), Math.max(a, b)]);
  }
  crossings.sort((a, b) => a - b);
  cuts.sort((a, b) => a[0] - b[0]);
  let i = 0;
  for (let j = 0; j + 1 < crossings.length; j += 2) {
    let start = crossings[j];
    const end = crossings[j + 1];
    while (i < cuts.length && cuts[i][0] < end) {
      const [left, right] = cuts[i];
      if (left > start) yield [start, left];
      start = Math.max(start, right);
      if (start >= end) break;
      i++;
    }
    if (end > start) yield [start, end];
  }
}

export function groveRows(
  world: Terrain,
  parcel: Parcel,
  emit: (plant: Plant) => void,
  photos?: OrthoData,
): void {
  const vine = parcel.kind === "vine";
  const outline = parcel.rings[0];
  if ((!vine && parcel.kind !== "olive") || !outline?.length) return;
  const { x, y, angle: shape } = outlineAxis(outline, outline[0]);

  // Average nearby surface normals so the selected rows do not follow a
  // single terrain triangle. On flat ground the parcel sets their direction.
  const middle = world.surface(x, y).normal;
  let east = 2 * middle.x;
  let north = 2 * middle.y;
  let samples = 2;
  for (let i = 0; i < outline.length; i += Math.ceil(outline.length / 6)) {
    const [px, py] = outline[i];
    const { normal } = world.surface((x + px) / 2, (y + py) / 2);
    east += normal.x;
    north += normal.y;
    samples++;
  }
  const contour = Math.atan2(north, east) + Math.PI / 2;
  const [shapeLow, shapeHigh] = acrossBounds(
    outline,
    x,
    y,
    Math.cos(shape),
    Math.sin(shape),
  );
  const [slopeLow, slopeHigh] = acrossBounds(
    outline,
    x,
    y,
    Math.cos(contour),
    Math.sin(contour),
  );
  // Prefer the contour unless it would turn the rows across a narrow parcel.
  const angle =
    Math.hypot(east, north) >= 0.055 * samples &&
    slopeHigh - slopeLow <= 1.55 * (shapeHigh - shapeLow)
      ? contour
      : shape;

  let seed = 2166136261;
  for (let i = 0; i < parcel.id.length; i++)
    seed = Math.imul(seed ^ parcel.id.charCodeAt(i), 16777619);
  let planted = 0;
  function layRows(direction: number, compact: boolean) {
    const u = Math.cos(direction);
    const v = Math.sin(direction);
    const [low, high] = acrossBounds(outline, x, y, u, v);
    const span = high - low;
    const setback = vine ? 0.25 : 0.36;
    const preferredDepth = compact ? (vine ? 0.84 : 2.55) : vine ? 1.18 : 5.45;
    const depth = Math.min(
      preferredDepth,
      (span / 2 - setback - 0.02) / footprint,
    );
    if (depth < (vine ? 0.58 : 2.05)) return;
    const band = setback + depth * footprint;
    const edges = edgesForRows(parcel.rings, x, y, u, v);
    const maxRows = Math.max(
      1,
      Math.min(rowLimit, Math.floor(edgeVisitLimit / edges.length)),
    );
    const spacing = compact ? (vine ? 3.35 : 4.8) : vine ? 4.1 : 7.75;
    const desiredRows = Math.floor((span - 2 * band) / spacing) + 1;
    const count = Math.min(maxRows, desiredRows);
    const perRow = Math.max(1, Math.floor(plantLimit / count));
    const maxStep = count < desiredRows ? Infinity : spacing * 1.1;
    const acrossStep =
      count > 1 ? Math.min(maxStep, (span - 2 * band) / (count - 1)) : 0;
    const headland = vine ? 0.62 : 0.5;
    const minWidth = vine ? 1.15 : 2.05;
    const maxWidth = vine ? 3.8 : Math.min(6.15, depth * 1.12 + 0.1);
    const idealStep = vine ? 3.97 : compact ? 5.6 : 8.8;
    const active = new Set<Edge>();
    let edge = 0;
    for (let r = 0; r < count; r++) {
      const row = (low + high) / 2 + (r - (count - 1) / 2) * acrossStep;
      while (edges[edge]?.low <= row + band) active.add(edges[edge++]);
      for (const e of active) if (e.high < row - band) active.delete(e);
      let column = 0;
      for (const [left, right] of rowIntervals(active, row, band)) {
        const length = right - left - 2 * headland;
        if (length < 2 * footprint * minWidth) continue;
        const sections = Math.min(
          perRow,
          Math.max(1, Math.round(length / idealStep)),
        );
        const step = length / sections;
        for (let c = 0; c < sections && column < perRow; c++, column++) {
          let bits =
            seed ^
            Math.imul(r + 1, 0x9e3779b1) ^
            Math.imul(column + 1, 0x85ebca77);
          bits = Math.imul(bits ^ (bits >>> 16), 0x7feb352d);
          bits = Math.imul(bits ^ (bits >>> 15), 0x846ca68b);
          const variation = ((bits ^ (bits >>> 16)) >>> 0) / 0x100000000;
          const width = Math.min(
            maxWidth * (vine ? 1 : 0.78 + 0.22 * variation),
            (step - (sections > 1 ? (vine ? 0.02 : 0.55) : 0)) /
              (2 * footprint),
          );
          const jitter = vine
            ? 0
            : Math.min(0.7, step - 2 * footprint * width) * (variation - 0.5);
          const along = left + headland + (c + 0.5) * step + jitter;
          const tree = {
            x: x + along * u - row * v,
            y: y + along * v + row * u,
            angle: direction,
            width,
            depth:
              (vine ? depth : Math.min(width, depth)) *
              (0.83 + 0.17 * variation),
            variation,
          };
          if (!vine && photos) {
            // Keep the entire footprint inside its slot and the same
            // hole-free band used to clip the planted row.
            fitOlive(
              photos,
              tree,
              Math.max(0, step / 2 - Math.abs(jitter) - footprint * width),
              band - footprint * tree.depth,
            );
          }
          emit(tree);
          planted++;
        }
        if (column === perRow) break;
      }
    }
  }
  layRows(angle, false);
  if (!planted) layRows(shape, true);
}
