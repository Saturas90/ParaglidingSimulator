import { loadArea } from "../sim/area";
import { readBuildings } from "./building-data";
import { readProfiles } from "./profile-data";
import { readParts } from "./part-data";
import { readRoofs, readPartRoofs } from "./roof-data";
import { readRoads } from "./road-data";
import { readOrtho, verifyOrtho, type OrthoData } from "./ortho-data";
import { readVegetation } from "./vegetation-data";

// Only display layers consume these local files. Metadata URLs are credits,
// never asset paths. Terrain-only packages use the same simulation loader.
export async function loadScenery(
  raw: unknown,
  read: (file: string) => Promise<ArrayBuffer>,
  images: "decode" | "verify" = "decode",
) {
  const terrain = await loadArea(raw, read);
  const files = raw as Record<string, unknown>;
  function declared(key: string) {
    if (!(key in files)) return false;
    if (files[key] !== key + ".bin")
      throw Error(
        "Invalid " + (key === "buildings" ? "building" : key) + " asset",
      );
    return true;
  }
  const buildings = declared("buildings")
    ? readBuildings(await read("buildings.bin"), terrain)
    : undefined;
  const roads = declared("roads")
    ? readRoads(await read("roads.bin"), terrain)
    : undefined;
  const hasProfiles = declared("profiles"),
    hasRoofs = declared("roofs");
  if ((hasProfiles || hasRoofs) && !buildings)
    throw Error("Missing building layer");
  const profiles = hasProfiles
    ? readProfiles(await read("profiles.bin"), terrain, buildings!)
    : undefined;
  const roofs = hasRoofs
    ? readRoofs(await read("roofs.bin"), buildings!)
    : undefined;
  const hasParts = declared("parts");
  if (declared("part-roofs") !== hasParts)
    throw Error("Incomplete building parts");
  if (hasParts && (!profiles || !buildings))
    throw Error("Missing building profiles");
  const parts = hasParts
    ? readParts(await read("parts.bin"), buildings!, profiles!)
    : undefined;
  const partRoofs = parts
    ? readPartRoofs(await read("part-roofs.bin"), parts)
    : undefined;
  const vegetation = declared("vegetation")
    ? await readVegetation(await read("vegetation.bin"), terrain)
    : undefined;
  let ortho: OrthoData | undefined;
  if (declared("ortho")) {
    const bytes = await read("ortho.bin");
    // Command-line area checks verify the same bytes without a browser decoder.
    if (images === "verify") await verifyOrtho(bytes, terrain);
    else ortho = await readOrtho(bytes, terrain);
  }
  return {
    terrain,
    buildings,
    roads,
    profiles,
    roofs,
    parts,
    partRoofs,
    vegetation,
    ortho,
  };
}
export type Layers = Partial<
  Omit<Awaited<ReturnType<typeof loadScenery>>, "terrain">
>;
