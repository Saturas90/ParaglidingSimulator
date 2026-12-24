import * as T from "three";
import { inside, waterThreshold, type Terrain } from "../sim/area";
import type { RoadData } from "./road-data";
import { roadMaterial } from "./daylight";
import type { Atmosphere } from "./atmosphere";
import type { Layers } from "./scenery";
import {
  roadCorridor,
  partition,
  type Verge,
  type Vertex,
} from "./road-geometry";

type Road = RoadData["roads"][number];
const classes = ["steps", "path", "track", "service", "local", "main"] as const;

// Split ribbons at every change of terrain plane, including the SE–NW
// diagonal. The camera can approach the surface without seeing a road
// bridging over a hollow or disappearing into the slope.
function drape(world: Terrain, face: Vertex[]) {
  const xs = face.map((p) => p.x),
    ys = face.map((p) => p.y);
  const west = Math.min(...xs),
    east = Math.max(...xs),
    south = Math.min(...ys),
    north = Math.max(...ys);
  const g = world.grids.find(
    (t) =>
      east >= t.x &&
      west <= t.x + (t.nx - 1) * t.step &&
      north >= t.y &&
      south <= t.y + (t.ny - 1) * t.step,
  )!;
  let parts = [face];
  for (const axis of [
    (v: Vertex) => v.x - g.x,
    (v: Vertex) => v.y - g.y,
    (v: Vertex) => v.x - g.x + v.y - g.y,
  ]) {
    const values = face.map(axis);
    const end = Math.max(...values);
    for (
      let n = (Math.floor(Math.min(...values) / g.step) + 1) * g.step;
      n < end;
      n += g.step
    )
      parts = partition(parts, (p) => axis(p) - n);
  }
  return parts;
}

function joins(line: Road) {
  const points = line.points.map(([x, y]) => new T.Vector2(x, y));
  const directions = points
    .slice(1)
    .map((b, i) => b.clone().sub(points[i]).normalize());
  const closed = points[0].equals(points.at(-1)!);
  let along = 0;
  const rows = points.map((a, i) => {
    if (i) along += a.distanceTo(points[i - 1]);
    const prev =
      directions[i - 1] ?? (closed ? directions.at(-1)! : directions[0]);
    const next = directions[i] ?? (closed ? directions[0] : prev);
    const bisector = prev.clone().add(next).normalize();
    if (!bisector.lengthSq()) bisector.copy(prev);
    const scale = (line.width * 0.5) / Math.max(0.5, bisector.dot(prev));
    return [-1, 1].map((across) => ({
      x: a.x - across * bisector.y * scale,
      y: a.y + across * bisector.x * scale,
      across,
      along,
    }));
  });
  return { rows, closed };
}

export function buildRoads(
  scene: T.Scene,
  world: Terrain,
  data: RoadData,
  air: Atmosphere,
  layers: Pick<Layers, "buildings" | "profiles"> = {},
) {
  const corridor = roadCorridor(layers);
  const buckets = new Map<string, Verge[]>();
  const cell = (x: number) => Math.floor(x / 32);
  // Decimetre-rounded border samples can differ by 5 cm from the
  // interpolation of the next coarser tile. Clear both surfaces there.
  const borders = world.grids
    .slice(0, -1)
    .map(
      (g) =>
        new T.Box2(
          new T.Vector2(g.x, g.y),
          new T.Vector2(g.x + (g.nx - 1) * g.step, g.y + (g.ny - 1) * g.step),
        ),
    );
  function clearance({ x, y }: Vertex) {
    for (const { min, max } of borders) {
      if (
        x < min.x - 1e-5 ||
        x > max.x + 1e-5 ||
        y < min.y - 1e-5 ||
        y > max.y + 1e-5
      )
        continue;
      if (Math.min(x - min.x, y - min.y, max.x - x, max.y - y) < 1e-5)
        return 0.06;
    }
    return 0.028;
  }
  const target = world.area.task.polygon;
  const field = new T.Box2().setFromPoints(
    target.map(([x, y]) => new T.Vector2(x, y)),
  );
  const positions: number[] = [],
    details: number[] = [],
    water: number[] = [],
    indices: number[] = [];
  const stats = { lines: 0, tunnels: 0, bridges: 0 };
  for (const kind of classes) {
    for (const road of data.roads) {
      if (road.kind !== kind) continue;
      if (road.tunnel) {
        stats.tunnels++;
        continue;
      }
      stats.lines++;
      if (road.bridge) stats.bridges++;
      const { rows, closed } = joins(road);
      const segments = corridor(rows, road.width, closed);
      const first = world.surface(...road.points[0]).height,
        last = world.surface(...road.points.at(-1)!).height;
      const length = rows.at(-1)![0].along;
      for (let i = 1; i < rows.length; i++) {
        const { faces, verges, extra } = segments[i - 1];
        const [x, y] = road.points[i - 1],
          [u, v] = road.points[i],
          r = road.width * 0.5;
        // Reserve the mapped verge plus just the displaced intervals.
        const segment = { x, y, dx: u - x, dy: v - y, r };
        const west = Math.min(x, u) - 2 * r - extra,
          east = Math.max(x, u) + 2 * r + extra;
        const south = Math.min(y, v) - 2 * r - extra,
          north = Math.max(y, v) + 2 * r + extra;
        for (let j = cell(west); j <= cell(east); j++)
          for (let k = cell(south); k <= cell(north); k++) {
            const key = j + ":" + k;
            const entries = buckets.get(key) ?? [];
            entries.push(segment, ...verges);
            buckets.set(key, entries);
          }
        const crossesField =
          west <= field.max.x &&
          east >= field.min.x &&
          south <= field.max.y &&
          north >= field.min.y;
        for (const polygon of faces) {
          let pieces = drape(world, polygon);
          if (crossesField)
            for (const [j, [p, q]] of target.entries()) {
              const [s, t] = target[(j + 1) % target.length];
              pieces = partition(
                pieces,
                (m) => (m.x - p) * (t - q) - (m.y - q) * (s - p),
              );
            }
          for (const face of pieces) {
            if (
              crossesField &&
              inside(
                target,
                face.reduce((s, p) => s + p.x, 0) / face.length,
                face.reduce((s, p) => s + p.y, 0) / face.length,
              )
            )
              continue;
            const start = water.length;
            for (const p of face) {
              const ground = world.surface(p.x, p.y);
              // Keep the abutments on the surface. Deck height is a display
              // approximation between the two mapped bridge endpoints.
              const deck = road.bridge
                ? Math.max(
                    ground.height,
                    T.MathUtils.lerp(first, last, p.along / length) +
                      Math.min(0.8, p.along * 0.15, (length - p.along) * 0.15),
                  )
                : ground.height;
              positions.push(
                Math.fround(p.x),
                deck + clearance(p),
                Math.fround(-p.y),
              );
              water.push(road.bridge ? waterThreshold - 1 : ground.depth);
              details.push(
                p.across,
                p.along,
                classes.indexOf(kind),
                road.width,
              );
            }
            // Very short inside corners can fold over at a switchback.
            // Keep the lit face upward on both halves of every bend.
            for (let j = 2; j < face.length; j++) {
              // Test the GPU coordinates after the Float32 conversion.
              const a = start * 3,
                b = (start + j - 1) * 3,
                c = (start + j) * 3;
              const area =
                (positions[b] - positions[a]) *
                  (positions[a + 2] - positions[c + 2]) -
                (positions[a + 2] - positions[b + 2]) *
                  (positions[c] - positions[a]);
              if (Math.abs(area) < 1e-6) continue;
              if (area > 0) indices.push(start, start + j - 1, start + j);
              else indices.push(start, start + j, start + j - 1);
            }
          }
        }
      }
    }
  }
  if (indices.length) {
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
    geo.setAttribute("route", new T.Float32BufferAttribute(details, 4));
    geo.setAttribute("water", new T.Float32BufferAttribute(water, 1));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new T.Mesh(geo, roadMaterial(air));
    mesh.name = "Mapped roads and trails";
    mesh.userData.stats = stats;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
  function near(x: number, y: number, clearance = 1.5) {
    for (let j = cell(x - clearance); j <= cell(x + clearance); j++)
      for (let k = cell(y - clearance); k <= cell(y + clearance); k++) {
        const edges = buckets.get(j + ":" + k);
        if (
          edges?.some((s) => {
            const a = x - s.x,
              b = y - s.y;
            const t = T.MathUtils.clamp(
              (s.dx * a + s.dy * b) / (s.dx * s.dx + s.dy * s.dy || 1),
              0,
              1,
            );
            return (
              (a - s.dx * t) ** 2 + (b - s.dy * t) ** 2 <=
              (s.r + clearance) ** 2
            );
          })
        )
          return true;
      }
    return false;
  }
  return { near, stats };
}
