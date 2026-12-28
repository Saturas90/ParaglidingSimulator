import { z } from "zod";
import veneto from "../../tools/buildings.json";
import baldo from "../../tools/profiles.json";
import osm from "../../tools/fassa-osm.json";
import pat from "../../tools/fassa-lidar.json";
import type { Terrain } from "../sim/area";
import type { BuildingData } from "./building-data";
import { regionOf, type Region } from "./regions";

const fassa = { ...pat, ...pat.layers.profiles };
function schema(
  manifest: typeof baldo | typeof fassa,
  buildingsSha256: string,
) {
  const { area, source } = manifest;
  return z.strictObject({
    schema: z.literal(1),
    area: z.literal(area),
    buildingsSha256: z.literal(buildingsSha256),
    source: z.strictObject({
      title: z.literal(source.title),
      version: z.literal(source.version),
      license: z.literal(source.license),
      url: z.literal(source.url),
    }),
    ...(area === pat.area
      ? {
          southTyrol: z.strictObject({
            title: z.literal(pat.southTyrol.title),
            version: z.literal(pat.southTyrol.version),
            license: z.literal(pat.southTyrol.license),
            url: z.literal(pat.southTyrol.url),
            terrain: z.literal(pat.southTyrol.terrain),
          }),
        }
      : {}),
    eavesCm: z.unknown(),
  });
}

export type ProfileData = {
  /** Height in metres from the source volume base to its eaves. */
  profiles: Map<string, { height: number; survey?: "PAT" | "BZ" }>;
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
  const region = regionOf(world.area.id);
  if (region) return readRegion(bytes, region, buildings);
  const alpine = world.area.id === pat.area;
  requireValid(
    bytes.byteLength > 0 &&
      bytes.byteLength <= (alpine ? fassa.bytes : 96 * 1024),
  );
  const manifest = alpine ? fassa : baldo;
  const { area, expected, excluded } = manifest;
  const footprints = alpine ? osm.buildings : veneto;
  const header = schema(manifest, footprints.packageSha256);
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
    requireValid(Array.isArray(row) && row.length === (alpine ? 3 : 2));
    const [id, cm, survey] = row;
    if (alpine) requireValid(survey === "BZ" || survey === "PAT");
    requireValid(
      remaining.delete(id) && Number.isInteger(cm) && cm > 0 && cm <= 10000,
    );
    profiles.set(id, { height: cm / 100, ...(alpine && { survey }) });
  }
  requireValid(remaining.size === 0);
  for (const { id, cm } of manifest.checks)
    requireValid(profiles.get(id)?.height === cm / 100);
  return { profiles, underground: new Set(excluded.underground) };
}

// Eaves of the houses that a second survey covers. The others are estimated.
function readRegion(
  bytes: ArrayBuffer,
  { area, sources, profiles: manifest, ...region }: Region,
  buildings: BuildingData,
): ProfileData {
  requireValid(!!manifest && bytes.byteLength === manifest.bytes);
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const data = JSON.parse(text);
  requireValid(
    data.schema === 1 &&
      data.area === area &&
      buildings.area === area &&
      data.buildingsSha256 === region.buildings.packageSha256 &&
      JSON.stringify(data.source) === JSON.stringify(sources.profiles) &&
      Array.isArray(data.eavesCm) &&
      data.eavesCm.length === manifest.expected.profiles,
  );
  const remaining = new Set(buildings.buildings.map((b) => b.id));
  const profiles: ProfileData["profiles"] = new Map();
  for (const row of data.eavesCm) {
    requireValid(Array.isArray(row) && row.length === 2);
    const [id, cm] = row;
    requireValid(
      remaining.delete(id) && Number.isInteger(cm) && cm > 0 && cm <= 10000,
    );
    profiles.set(id, { height: cm / 100 });
  }
  return { profiles, underground: new Set() };
}
