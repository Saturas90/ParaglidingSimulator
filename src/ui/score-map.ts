import type { Terrain } from "../sim/area";
import type { RouteRun } from "../sim/route";
import type { Frame } from "../sim/session";
import { terrainMap } from "../view/terrain-map";

// Draw the flown track and the places that earned the points. Only the
// result page shows it. The track is never stored.
export function scoreMap(
  canvas: HTMLCanvasElement,
  world: Terrain,
  s: Frame,
  { line: track, last, score }: RouteRun,
) {
  const ctx = canvas.getContext("2d")!;
  const { width: w, height: h } = canvas;
  // A flight that ends at once has no track yet.
  const line = track.length ? track : [[last.x, last.y] as const];
  const [west, east] = range(line.map((p) => p[0])),
    [south, north] = range(line.map((p) => p[1]));
  const span = Math.max(
    2500,
    (east - west) * 1.2,
    ((north - south) * 1.3 * w) / h,
  );
  const x0 = (west + east) / 2,
    y0 = (south + north) / 2;
  const at = ([x, y]: readonly [number, number]) =>
    [w / 2 + ((x - x0) * w) / span, h / 2 - ((y - y0) * w) / span] as const;
  const { map } = terrainMap(world, true)(s, x0, y0, span / 288, false, true);
  ctx.drawImage(map, 0, (h - w) / 2, w, w);
  ctx.lineJoin = "round";
  const stroke = (
    points: readonly (readonly [number, number])[],
    color: string,
    width: number,
  ) => {
    ctx.beginPath();
    for (const p of points) ctx.lineTo(...at(p));
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  };
  stroke(line, "#421b32", 6);
  stroke(line, "#ff6591", 3);
  if (!score) return;
  // A triangle closes between its turnpoints, a free distance stays open.
  const { kind, path } = score;
  const route = kind === "free" ? path : [...path.slice(1, 4), path[1]];
  stroke(route, "#0a3147", 9);
  stroke(route, "#ffcc68", 4);
  if (kind !== "free") {
    ctx.setLineDash([9, 8]);
    stroke([path[0], path[4]], "#ffffff", 3);
    ctx.setLineDash([]);
  }
  for (const [i, p] of path.entries()) {
    ctx.beginPath();
    ctx.arc(...at(p), i % 4 ? 9 : 6, 0, Math.PI * 2);
    ctx.fillStyle = i % 4 ? "#ffcc68" : "#7ce4d0";
    ctx.fill();
    ctx.strokeStyle = "#102d42";
    ctx.lineWidth = 3;
    ctx.stroke();
  }
}

// Spreading several hours of track into one call would exceed the stack.
function range(values: number[]) {
  let low = Infinity,
    high = -Infinity;
  for (const value of values) {
    low = Math.min(low, value);
    high = Math.max(high, value);
  }
  return [low, high];
}
