import baldo from "../../tools/vegetation.json";
import pat from "../../tools/fassa-lidar.json";
import { contains, type Point, type Terrain } from "../sim/area";
import { pinned, regionOf, sha256 } from "./regions";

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

type Package = VegetationData & {
  schema: number;
  area: string;
  origin: { lat: number; lon: number };
};

// VEG2 stores columns instead of one JSON object per tree: a JSON header,
// four counts, the ring sizes, all points in whole metres, tree heights in
// fifths of a metre and one byte for the kind of each parcel.
const kinds = ["wood", "fir", "olive", "vine"] as const;
function unpack(bytes: ArrayBuffer): Package {
  const view = new DataView(bytes);
  if (view.getUint32(0) !== 0x56454732) throw Error("Invalid vegetation"); // VEG2
  let pos = 8 + view.getUint32(4, true);
  const header = new TextDecoder("utf-8", { fatal: true }).decode(
    new Uint8Array(bytes, 8, pos - 8),
  );
  const [outlines, parcels, sizeCount, treeCount] = [0, 4, 8, 12].map((i) =>
    view.getUint32(pos + i, true),
  );
  pos += 16;
  const sizes = new Uint32Array(bytes, pos, sizeCount);
  pos += sizes.byteLength;
  const point = (): Point => {
    pos += 4;
    return [view.getInt16(pos - 4, true), view.getInt16(pos - 2, true)];
  };
  let next = 0;
  const polygon = () =>
    Array.from({ length: sizes[next++] }, () =>
      Array.from({ length: sizes[next++] }, point),
    );
  const boundary = Array.from({ length: outlines }, polygon);
  const stands = Array.from({ length: parcels }, polygon);
  const trees = Array.from({ length: treeCount }, (_, i) => ({
    id: "crown-" + i,
    point: point(),
    height: 0,
  }));
  for (const tree of trees) tree.height = view.getUint8(pos++) / 5;
  const data = {
    schema: 1,
    ...JSON.parse(header),
    boundary,
    parcels: stands.map((rings, i) => ({
      id: "stand-" + i,
      kind: kinds[view.getUint8(pos++)],
      rings,
    })),
    trees,
  };
  if (pos !== bytes.byteLength || next !== sizeCount)
    throw Error("Invalid vegetation");
  return data;
}

export async function readVegetation(
  bytes: ArrayBuffer,
  terrain: Terrain,
): Promise<VegetationData> {
  const region = regionOf(terrain.area.id);
  const manifest = region
    ? pinned(region, "vegetation")
    : terrain.area.id === pat.area
      ? { ...pat, ...pat.layers.vegetation }
      : baldo;
  if (bytes.byteLength !== manifest.bytes)
    throw Error("Unexpected vegetation package length");
  // The importer checks all rings, holes and shared edges together. Accept
  // only that exact package. Decode the same private copy we verified,
  // even if the caller reuses its buffer while the digest is pending.
  const copy = bytes.slice(0);
  if ((await sha256(copy)) !== manifest.packageSha256)
    throw Error("Unexpected vegetation package content");
  const data: Package = region
    ? unpack(copy)
    : JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(copy));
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
