import { z } from "zod";
import baldo from "../../tools/parts.json";
import pat from "../../tools/fassa-lidar.json";
import footprints from "../../tools/buildings.json";
import profileManifest from "../../tools/profiles.json";
import type { Point } from "../sim/area";
import { checkPolygon, type BuildingData } from "./building-data";
import type { ProfileData } from "./profile-data";

export type BuildingPart = {
  id: string;
  rings: Point[][];
  /** Metres from this volume's source base to its eaves. */
  height: number;
  /** Metres above the lowest source base in this building. */
  base: number;
};

function schemas(alpine: boolean) {
  const manifest = alpine ? pat.layers.parts : baldo;
  const { expected } = manifest;
  const { area, source } = alpine ? pat : profileManifest;
  const header = z.strictObject({
    schema: z.literal(1),
    area: z.literal(area),
    buildingsSha256: z.literal(
      alpine ? pat.buildingsSha256 : footprints.packageSha256,
    ),
    profilesSha256: z.literal(
      alpine
        ? pat.layers.profiles.packageSha256
        : profileManifest.packageSha256,
    ),
    source: z.strictObject({
      title: z.literal(source.title),
      version: z.literal(source.version),
      license: z.literal(source.license),
      url: z.literal(source.url),
    }),
    parts: z.unknown(),
  });

  const feature = z.strictObject({
    parent: z.string(),
    id: z.string().regex(/^vol-[1-9][0-9]{0,8}-1$/),
    heightCm: z.int().positive().max(10000),
    baseCm: z.int().nonnegative().max(expected.maxBaseCm),
    rings: z.custom<Point[][]>((rings) => {
      let count = 0;
      return (
        Array.isArray(rings) &&
        rings.length >= 1 &&
        rings.length <= 8 &&
        rings.every(
          (ring) =>
            Array.isArray(ring) &&
            ring.length >= 3 &&
            (count += ring.length) <= 96 &&
            ring.every(
              (p) =>
                Array.isArray(p) &&
                p.length === 2 &&
                Number.isFinite(p[0]) &&
                Number.isFinite(p[1]),
            ),
        )
      );
    }),
  });

  return { header, feature, area, expected, manifest };
}

function valid(condition: boolean): asserts condition {
  if (!condition) throw Error("Invalid building parts");
}

function checkPartition(
  parent: Point[][],
  parts: BuildingPart[],
  height: number,
  coverage: number[],
) {
  valid(parts.length >= 2 && parts.some((p) => p.base === 0));
  // Every part polygon is simple and oriented. Cancel its directed edges
  // against its neighbours and the reversed parent (including all holes).
  // The resulting winding number must equal the parent's everywhere.
  const edges = new Map<string, Set<string>>();
  function add(rings: Point[][], reverse = false) {
    for (const ring of rings) {
      const points = ring.map(String);
      if (reverse) points.reverse();
      for (let i = 0; i < points.length; i++) {
        const a = points[i],
          b = points[(i + 1) % points.length];
        const ends = edges.get(a) ?? new Set<string>();
        valid(!ends.has(b));
        ends.add(b);
        edges.set(a, ends);
      }
    }
  }
  add(parent, true);
  const weighted = parts.map((p) => {
    const weight = checkPolygon(p.rings, 1000, coverage);
    add(p.rings);
    return { weight, height: p.height };
  });
  for (const [a, ends] of edges)
    for (const b of ends) valid(edges.get(b)?.has(a) === true);

  // Check that the split still gives the lower area-weighted profile
  // height. Sorting this copy leaves the ROF1 order untouched.
  let remaining = weighted.reduce((sum, p) => sum + p.weight, 0) / 2;
  weighted.sort((a, b) => a.height - b.height);
  valid(weighted.find((p) => (remaining -= p.weight) <= 0)?.height === height);
}

// PAT steps can split a straight OSM wall in tenths. Insert only those
// exact millimetre positions for the edge comparison, keeping the original
// outline and the Veneto partition rules intact.
function withJoins(rings: Point[][], parts: BuildingPart[]) {
  const joins = new Set(parts.flatMap((p) => p.rings.flat().map(String)));
  return rings.map((ring) =>
    ring.flatMap(([x, y], i) => {
      const [u, v] = ring[(i + 1) % ring.length];
      const result: Point[] = [[x, y]];
      for (let k = 1; k < 10; k++) {
        const point: Point = [
          Math.round((x * (10 - k) + u * k) * 100) / 1000,
          Math.round((y * (10 - k) + v * k) * 100) / 1000,
        ];
        if (joins.has(String(point))) result.push(point);
      }
      return result;
    }),
  );
}

export function readParts(
  bytes: ArrayBuffer,
  buildings: BuildingData,
  profiles: ProfileData,
): Map<string, BuildingPart[]> {
  valid(bytes.byteLength > 0 && bytes.byteLength <= 640 * 1024);
  const { header, feature, area, expected, manifest } = schemas(
    buildings.area === pat.area,
  );
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const data = header.parse(JSON.parse(text));
  valid(
    buildings.area === area &&
      data.profilesSha256 === manifest.profilesSha256 &&
      Array.isArray(data.parts) &&
      data.parts.length === expected.parts,
  );
  const result = new Map<string, BuildingPart[]>();
  const ids = new Set<string>();
  let previous = "",
    lastVolume = 0,
    holes = 0,
    vertices = 0;
  for (const item of data.parts) {
    const { parent, id, rings, heightCm, baseCm } = feature.parse(item);
    if (parent !== previous) {
      valid(parent > previous);
      lastVolume = 0;
      previous = parent;
    }
    const volume = Number(id.split("-")[1]);
    valid(volume > lastVolume && !ids.has(id));
    ids.add(id);
    lastVolume = volume;
    holes += rings.length - 1;
    for (const ring of rings) vertices += ring.length;
    const group = result.get(parent) ?? [];
    group.push({ id, rings, height: heightCm / 100, base: baseCm / 100 });
    result.set(parent, group);
  }
  valid(
    result.size === expected.buildings &&
      holes === expected.holes &&
      vertices === expected.vertices,
  );
  const byId = new Map(buildings.buildings.map((b) => [b.id, b.rings]));
  for (const [key, parts] of result) {
    const rings = byId.get(key),
      profile = profiles.profiles.get(key);
    valid(!!rings && !!profile && !profiles.underground.has(key));
    const boundary =
      area === pat.area && rings[0].length === 4
        ? withJoins(rings, parts)
        : rings;
    checkPartition(boundary, parts, profile.height, buildings.coverage);
  }
  for (const { parent, id, heightCm, baseCm } of manifest.checks) {
    const p = result.get(parent)?.find((item) => item.id === id);
    valid(p?.height === heightCm / 100 && p.base === baseCm / 100);
  }
  return result;
}
