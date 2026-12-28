import bassano from "../../tools/bassano.json";
import nebelhorn from "../../tools/nebelhorn.json";

// One reviewed manifest pins every layer of an area that import_region.py
// built. The two older areas keep a manifest for each layer.
type Pinned = {
  area: string;
  origin: { lat: number; lon: number };
  coverage: number[];
};
type Source = {
  title: string;
  version: string;
  license: string;
  licenseText: string;
  url: string;
};
export type Region = Pinned & {
  sources: {
    map: Source & { notice: string };
    canopy: Source;
    imagery: Source;
    /** Satellite picture that replaces snow on the mountains. */
    imagerySummer?: Source;
    profiles?: Source;
  };
  terrain: { files: Record<string, string> };
  buildings: typeof bassano.buildings;
  roads: typeof bassano.roads;
  roofs: typeof bassano.roofs;
  profiles?: typeof nebelhorn.profiles;
  vegetation: typeof bassano.vegetation;
  ortho: {
    bytes: number;
    packageSha256: string;
    layers: {
      coverage: number[];
      width: number;
      height: number;
      step: number;
      offset: number;
      bytes: number;
      tile?: boolean;
    }[];
  };
};
const regions = new Map<string, Region>(
  [bassano, nebelhorn].map((region) => [region.area, region]),
);
export const regionOf = (area: string) => regions.get(area);
/** A layer together with the area, origin and coverage it belongs to. */
export function pinned<
  K extends "buildings" | "roads" | "vegetation" | "ortho",
>(region: Region, layer: K): Pinned & Region[K] {
  const { area, origin, coverage } = region;
  return { area, origin, coverage, ...region[layer] };
}

export async function sha256(bytes: ArrayBuffer) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (n) => n.toString(16).padStart(2, "0")).join("");
}
