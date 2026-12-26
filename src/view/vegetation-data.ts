import baldo from "../../tools/vegetation.json";
import pat from "../../tools/fassa-lidar.json";
import { contains, type Point, type Terrain } from "../sim/area";

export type VegetationData = {
  coverage: number[];
  boundary: Point[][][];
  parcels: {
    id: string;
    kind: "wood" | "fir" | "olive" | "vine";
    rings: Point[][];
  }[];
  /** Height in metres when the survey resolves a crown above the ground. */
  trees: { id: string; point: Point; height?: number }[];
};

export async function readVegetation(
  bytes: ArrayBuffer,
  terrain: Terrain,
): Promise<VegetationData> {
  const manifest =
    terrain.area.id === pat.area ? { ...pat, ...pat.layers.vegetation } : baldo;
  if (bytes.byteLength !== manifest.bytes)
    throw Error("Unexpected vegetation package length");
  // The importer checks all rings, holes and shared edges together. Accept
  // only that exact package. Decode the same private copy we verified,
  // even if the caller reuses its buffer while the digest is pending.
  const copy = bytes.slice(0);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", copy));
  const hash = Array.from(digest, (n) => n.toString(16).padStart(2, "0")).join(
    "",
  );
  if (hash !== manifest.packageSha256)
    throw Error("Unexpected vegetation package content");
  const data: VegetationData & {
    schema: number;
    area: string;
    origin: typeof manifest.origin;
  } = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(copy));
  const [west, south, east, north] = data.coverage;
  const grid = terrain.grids.at(-1);
  if (
    data.schema !== 1 ||
    data.area !== manifest.area ||
    terrain.area.id !== data.area ||
    terrain.area.origin.lat !== data.origin.lat ||
    terrain.area.origin.lon !== data.origin.lon ||
    !grid ||
    !contains(grid, west, south) ||
    !contains(grid, east, north)
  )
    throw Error("Vegetation does not match terrain");
  return data;
}
