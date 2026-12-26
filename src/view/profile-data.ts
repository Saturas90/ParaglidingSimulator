import { z } from "zod";
import footprints from "../../tools/buildings.json";
import manifest from "../../tools/profiles.json";
import type { Terrain } from "../sim/area";
import type { BuildingData } from "./building-data";

const { area, source, expected, excluded } = manifest;
const header = z.strictObject({
  schema: z.literal(1),
  area: z.literal(area),
  buildingsSha256: z.literal(footprints.packageSha256),
  source: z.strictObject({
    title: z.literal(source.title),
    version: z.literal(source.version),
    license: z.literal(source.license),
    url: z.literal(source.url),
  }),
  eavesCm: z.unknown(),
});

export type ProfileData = {
  /** Height in metres from the source volume base to its eaves. */
  profiles: Map<string, { height: number }>;
  underground: ReadonlySet<string>;
};

function requireValid(condition: boolean): asserts condition {
  if (!condition) throw Error("Invalid building profiles");
}

export function readProfiles(
  bytes: ArrayBuffer,
  world: Terrain,
  buildings: BuildingData,
): ProfileData {
  requireValid(bytes.byteLength > 0 && bytes.byteLength <= 96 * 1024);
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const data = header.parse(JSON.parse(text));
  requireValid(
    world.area.id === area &&
      buildings.area === area &&
      world.area.origin.lat === buildings.origin.lat &&
      world.area.origin.lon === buildings.origin.lon &&
      data.buildingsSha256 === manifest.buildingsSha256 &&
      Array.isArray(data.eavesCm) &&
      data.eavesCm.length === expected.profiles,
  );
  const remaining = new Set(buildings.buildings.map((b) => b.id));
  requireValid(remaining.size === footprints.expected.buildings);
  for (const id of Object.values(excluded).flat())
    requireValid(remaining.delete(id));
  const profiles: ProfileData["profiles"] = new Map();
  for (const row of data.eavesCm) {
    requireValid(Array.isArray(row) && row.length === 2);
    const [id, cm] = row;
    requireValid(
      remaining.delete(id) && Number.isInteger(cm) && cm > 0 && cm <= 10000,
    );
    profiles.set(id, { height: cm / 100 });
  }
  requireValid(remaining.size === 0);
  for (const { id, cm } of manifest.checks)
    requireValid(profiles.get(id)?.height === cm / 100);
  return { profiles, underground: new Set(excluded.underground) };
}
