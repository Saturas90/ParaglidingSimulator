import { z } from "zod";
import baldo from "../../tools/roads.json";
import osm from "../../tools/fassa-osm.json";
import { contains, type Point, type Terrain } from "../sim/area";
import { project } from "../sim/geo";
import { pinned, regionOf } from "./regions";

function exactFields<T extends Record<string, string | number>>(reference: T) {
  const size = Object.keys(reference).length;
  return z.custom<T>(
    (value) =>
      typeof value === "object" &&
      value !== null &&
      !Array.isArray(value) &&
      Object.keys(value).length === size &&
      Object.entries(value).every(
        ([k, v]) => Object.hasOwn(reference, k) && reference[k] === v,
      ),
  );
}

function centimetres(v: number) {
  return Number.isFinite(v) && Math.round(v * 100) / 100 === v;
}

function schemas(manifest: Omit<typeof baldo, "raw">) {
  const { area, origin, source, coverage, expected } = manifest;
  const [west, south, east, north] = coverage;
  const header = z.strictObject({
    schema: z.literal(1),
    area: z.literal(area),
    origin: exactFields(origin),
    coverage: z.tuple([
      z.literal(west),
      z.literal(south),
      z.literal(east),
      z.literal(north),
    ]),
    source: exactFields(source),
    counts: exactFields(expected),
    roads: z.unknown(),
  });

  const feature = z.strictObject({
    id: z.string().regex(/^osm-[1-9][0-9]{0,9}-[1-9][0-9]?$/),
    kind: z.enum(["main", "local", "service", "track", "path", "steps"]),
    points: z.custom<Point[]>(
      (points) =>
        Array.isArray(points) &&
        points.length >= 2 &&
        points.length <= 512 &&
        points.every(
          (p) =>
            Array.isArray(p) &&
            p.length === 2 &&
            centimetres(p[0]) &&
            centimetres(p[1]) &&
            p[0] >= west &&
            p[0] <= east &&
            p[1] >= south &&
            p[1] <= north,
        ),
    ),
    width: z.number().min(0.3).max(8).refine(centimetres),
    bridge: z.boolean(),
    tunnel: z.boolean(),
  });
  return { header, feature, manifest };
}
const baldoSchemas = schemas(baldo);
const fassaSchemas = schemas({ ...osm, ...osm.roads });

type Road = z.infer<typeof baldoSchemas.feature>;
export type RoadData = Omit<z.infer<typeof baldoSchemas.header>, "roads"> & {
  roads: Road[];
};

function requireValid(condition: boolean): asserts condition {
  if (!condition) throw Error("Invalid road layer");
}

export function readRoads(bytes: ArrayBuffer, world: Terrain): RoadData {
  const region = regionOf(world.area.id);
  requireValid(
    bytes.byteLength > 0 &&
      bytes.byteLength <=
        (region?.roads.bytes ??
          (world.area.id === osm.area ? osm.roads.bytes : 384 * 1024)),
  );
  const { header, feature, manifest } = region
    ? schemas({ ...pinned(region, "roads"), source: region.sources.map })
    : world.area.id === osm.area
      ? fassaSchemas
      : baldoSchemas;
  const { origin, coverage, expected } = manifest;
  const [west, south, east, north] = coverage;
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const data = header.parse(JSON.parse(text));
  const grid = world.grids.at(-1)!;
  requireValid(
    world.area.id === data.area &&
      world.area.origin.lat === origin.lat &&
      world.area.origin.lon === origin.lon &&
      contains(grid, west, south) &&
      contains(grid, east, north) &&
      Array.isArray(data.roads) &&
      data.roads.length === expected.roads,
  );

  const byId = new Map<string, Road>();
  const counts = {
    main: 0,
    local: 0,
    service: 0,
    track: 0,
    path: 0,
    steps: 0,
    vertices: 0,
    bridges: 0,
    tunnels: 0,
    metres: 0,
  };
  for (const item of data.roads) {
    const road = feature.parse(item);
    const { id, kind, points, bridge, tunnel } = road;
    requireValid(!byId.has(id) && !(bridge && tunnel));
    byId.set(id, road);
    counts[kind]++;
    counts.vertices += points.length;
    counts.bridges += Number(bridge);
    counts.tunnels += Number(tunnel);
    for (let i = 1; i < points.length; i++) {
      const [x, y] = points[i - 1];
      const distance = Math.hypot(points[i][0] - x, points[i][1] - y);
      requireValid(distance > 0 && distance <= 250);
      counts.metres += distance;
    }
  }
  counts.metres = Math.round(counts.metres);
  for (const key of Object.keys(counts) as (keyof typeof counts)[])
    requireValid(counts[key] === expected[key]);

  for (const check of manifest.checks) {
    const road = byId.get(check.id);
    requireValid(!!road);
    const [x, y] = road.points[0];
    const ref = project(origin, {
      ...check,
      altitude: 0,
      utcMs: 0,
      datum: "WGS84",
      source: "synthetic",
    });
    requireValid(Math.hypot(ref.x - x, ref.y - y) < 0.008);
  }
  return { ...data, roads: [...byId.values()] };
}
