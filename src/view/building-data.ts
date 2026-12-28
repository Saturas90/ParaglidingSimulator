import { z } from "zod";
import baldo from "../../tools/buildings.json";
import osm from "../../tools/fassa-osm.json";
import { contains, inside, type Point, type Terrain } from "../sim/area";
import { project } from "../sim/geo";
import { pinned, regionOf, type Region } from "./regions";

const fassa = { ...osm, ...osm.buildings };
const surveyed = (region: Region) => ({
  ...pinned(region, "buildings"),
  source: region.sources.map,
});

function omissionIds(ids: string[]) {
  return z.custom<string[]>(
    (items) =>
      Array.isArray(items) &&
      items.length === ids.length &&
      ids.every((id, i) => items[i] === id),
  );
}
function schemas(
  manifest: typeof baldo | typeof fassa | ReturnType<typeof surveyed>,
) {
  const { area, origin, source, coverage, expected } = manifest;
  const [west, south, east, north] = coverage;
  const header = z.strictObject({
    schema: z.literal(1),
    area: z.literal(area),
    origin: z.strictObject({
      lat: z.literal(origin.lat),
      lon: z.literal(origin.lon),
    }),
    coverage: z.tuple([
      z.literal(west),
      z.literal(south),
      z.literal(east),
      z.literal(north),
    ]),
    source: z.strictObject({
      title: z.literal(source.title),
      version: z.literal(source.version),
      license: z.literal(source.license),
      url: z.literal(source.url),
      ...("notice" in source
        ? {
            notice: z.literal(source.notice),
            licenseText: z.literal(source.licenseText),
          }
        : {}),
    }),
    counts: z.strictObject({
      features: z.literal(expected.features),
      outside: z.literal(expected.outside),
      boundary: z.literal(expected.boundary),
      invalid: z.literal(expected.invalid),
      buildings: z.literal(expected.buildings),
      holes: z.literal(expected.holes),
      vertices: z.literal(expected.vertices),
    }),
    displayOmissions: z.strictObject({
      flight: omissionIds(manifest.displayOmissions.flight),
      water: omissionIds(manifest.displayOmissions.water),
    }),
    buildings: z.unknown(),
  });
  const feature = z.strictObject({
    id: z
      .string()
      .regex(
        area === baldo.area
          ? /^ven-[1-9][0-9]{0,8}-[1-9][0-9]{0,2}$/
          : /^osm-[1-9][0-9]{0,9}-1$/,
      ),
    rings: z.unknown(),
  });
  return { header, feature, manifest };
}
const baldoSchemas = schemas(baldo);
const fassaSchemas = schemas(fassa);
type Building = { id: string; rings: Point[][] };
export type BuildingData = Omit<
  z.infer<typeof baldoSchemas.header>,
  "buildings"
> & {
  buildings: Building[];
};

function requireValid(condition: boolean): asserts condition {
  if (!condition) throw Error("Invalid building layer");
}

function side([a, b]: Point, [c, d]: Point, [x, y]: Point) {
  return (c - a) * (y - b) - (d - b) * (x - a);
}

function intersect(a: Point, b: Point, c: Point, d: Point) {
  for (const k of [0, 1]) {
    if (
      Math.max(a[k], b[k]) < Math.min(c[k], d[k]) ||
      Math.max(c[k], d[k]) < Math.min(a[k], b[k])
    )
      return false;
  }
  return (
    side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0
  );
}

function same(a: Point, b: Point) {
  return a[0] === b[0] && a[1] === b[1];
}

// Compare non-adjacent edges, including collinear overlaps and point contacts.
function checkEdges(r: Point[], s: Point[], contact?: Point) {
  for (let i = 0; i < r.length; i++) {
    const a = r[i],
      b = r[(i + 1) % r.length];
    for (let j = r === s ? i + 2 : 0; j < s.length; j++) {
      if (r === s && i === 0 && j === s.length - 1) continue;
      const c = s[j],
        d = s[(j + 1) % s.length];
      if (
        contact &&
        (same(a, contact) || same(b, contact)) &&
        (same(c, contact) || same(d, contact))
      )
        continue;
      requireValid(!intersect(a, b, c, d));
    }
  }
}

/** Return twice the signed area in integer grid units, including courtyards. */
export function checkPolygon(
  rings: Point[][],
  scale: 100 | 1000 = 100,
  coverage = baldo.coverage,
) {
  const [west, south, east, north] = coverage;
  // Whole footprints use centimetres. The smaller volume polygons have
  // at most 96 vertices, keeping even the millimetre cross sums exact.
  const grid = rings.map((r) =>
    r.map(([x, y]): Point => {
      const a = Math.round(x * scale),
        b = Math.round(y * scale);
      requireValid(
        a / scale === x &&
          b / scale === y &&
          x >= west &&
          x <= east &&
          y >= south &&
          y <= north,
      );
      return [a, b];
    }),
  );
  let contacts = 0,
    total = 0;
  for (const [i, ring] of grid.entries()) {
    requireValid(new Set(ring.map(String)).size === ring.length);
    const twiceArea = ring.reduce((sum, [x, y], j) => {
      const [u, v] = ring[(j + 1) % ring.length];
      return sum + x * v - y * u;
    }, 0);
    requireValid(i === 0 ? twiceArea > 0 : twiceArea < 0);
    total += twiceArea;
    checkEdges(ring, ring);
    if (i === 0) continue;
    requireValid(inside(grid[0], ...ring[0]));
    checkEdges(ring, grid[0]);
    for (const hole of grid.slice(1, i)) {
      // Two courtyards in the old town meet at one vertex. An additional
      // contact could split the roof, and shared edges are never valid.
      const shared = ring.filter((p) => hole.some((q) => same(p, q)));
      contacts += shared.length;
      requireValid(contacts <= 1);
      checkEdges(ring, hole, shared[0]);
      const a = shared.length && same(ring[0], shared[0]) ? ring[1] : ring[0];
      const b = shared.length && same(hole[0], shared[0]) ? hole[1] : hole[0];
      requireValid(!inside(hole, ...a) && !inside(ring, ...b));
    }
  }
  return total;
}

export function readBuildings(
  bytes: ArrayBuffer,
  world: Terrain,
): BuildingData {
  const region = regionOf(world.area.id);
  requireValid(
    bytes.byteLength > 0 &&
      bytes.byteLength <= (region?.buildings.bytes ?? 1024 * 1024),
  );
  const { header, feature, manifest } = region
    ? schemas(surveyed(region))
    : world.area.id === fassa.area
      ? fassaSchemas
      : baldoSchemas;
  const { origin, coverage } = manifest;
  const [west, south, east, north] = coverage;
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const data = header.parse(JSON.parse(text));
  const grid = world.grids.at(-1)!;
  requireValid(
    data.area === world.area.id &&
      origin.lat === world.area.origin.lat &&
      origin.lon === world.area.origin.lon &&
      contains(grid, west, south) &&
      contains(grid, east, north),
  );
  requireValid(
    Array.isArray(data.buildings) &&
      data.buildings.length === data.counts.buildings,
  );
  const byId = new Map<string, Building>();
  let vertices = 0,
    holes = 0;
  for (const item of data.buildings) {
    const { id, rings } = feature.parse(item);
    requireValid(
      !byId.has(id) &&
        Array.isArray(rings) &&
        rings.length >= 1 &&
        rings.length <= 8,
    );
    let size = 0;
    for (const ring of rings) {
      requireValid(Array.isArray(ring) && ring.length >= 3);
      size += ring.length;
      requireValid(
        size <= 384 &&
          ring.every(
            (p) =>
              Array.isArray(p) &&
              p.length === 2 &&
              Number.isFinite(p[0]) &&
              Number.isFinite(p[1]),
          ),
      );
    }
    vertices += size;
    holes += rings.length - 1;
    checkPolygon(rings, 100, coverage);
    byId.set(id, { id, rings });
  }
  requireValid(
    vertices === data.counts.vertices && holes === data.counts.holes,
  );
  for (const id of [
    ...data.displayOmissions.flight,
    ...data.displayOmissions.water,
  ])
    requireValid(byId.has(id));
  for (const check of manifest.checks) {
    const building = byId.get(check.id);
    requireValid(!!building);
    const [x, y] = building.rings[0][0];
    const ref = project(origin, {
      ...check,
      altitude: 0,
      utcMs: 0,
      datum: "WGS84",
      source: "synthetic",
    });
    requireValid(Math.hypot(ref.x - x, ref.y - y) < 0.008);
  }
  return { ...data, buildings: [...byId.values()] };
}
