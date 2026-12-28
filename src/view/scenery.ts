import { loadArea } from "../sim/area";
import { readBuildings } from "./building-data";
import { readProfiles } from "./profile-data";
import { readParts } from "./part-data";
import { readRoofs, readPartRoofs } from "./roof-data";
import { readRoads } from "./road-data";
import { readOrtho, verifyOrtho, type OrthoData } from "./ortho-data";
import { readVegetation } from "./vegetation-data";
import pat from "../../tools/fassa-lidar.json";
import { regionOf, sha256 } from "./regions";

// Only display layers consume these local files. Metadata URLs are credits,
// never asset paths. Terrain-only packages use the same simulation loader.
export async function loadScenery(
  raw: unknown,
  read: (file: string) => Promise<ArrayBuffer>,
  images: "decode" | "compact" | "verify" = "decode",
) {
  const files = raw as Record<string, unknown>;
  const region = regionOf(String(files.id));
  // The areas of the common importer pin their terrain and roads as well.
  async function checked(file: string) {
    const bytes = await read(file);
    if (!region) return bytes;
    const copy = bytes.slice(0);
    if (
      (await sha256(copy)) !==
      (file === "roads.bin"
        ? region.roads.packageSha256
        : region.terrain.files[file])
    )
      throw Error("Unexpected " + region.area + " " + file + " content");
    return copy;
  }
  const terrain = await loadArea(raw, checked);
  function declared(key: string) {
    if (!(key in files)) return false;
    if (files[key] !== key + ".bin")
      throw Error(
        "Invalid " + (key === "buildings" ? "building" : key) + " asset",
      );
    return true;
  }
  // The regional height samples and roof planes are registered to one
  // exact set of outlines, including the order of its vertices.
  async function buildingBytes(
    name: "buildings" | "profiles" | "roofs" | "parts" | "part-roofs",
  ) {
    const bytes = await read(name + ".bin");
    const { id, name: title } = terrain.area;
    if (!region && id !== pat.area) return bytes;
    const expected = !region
      ? name === "buildings"
        ? pat.buildingsSha256
        : pat.layers[name].packageSha256
      : name === "buildings" || name === "profiles" || name === "roofs"
        ? region[name]?.packageSha256
        : undefined;
    const copy = bytes.slice(0);
    if ((await sha256(copy)) !== expected)
      throw Error("Unexpected " + title + " " + name + " content");
    return copy;
  }
  const buildings = declared("buildings")
    ? readBuildings(await buildingBytes("buildings"), terrain)
    : undefined;
  const roads = declared("roads")
    ? readRoads(await checked("roads.bin"), terrain)
    : undefined;
  const hasProfiles = declared("profiles"),
    hasRoofs = declared("roofs");
  if ((hasProfiles || hasRoofs) && !buildings)
    throw Error("Missing building layer");
  const profiles = hasProfiles
    ? readProfiles(await buildingBytes("profiles"), terrain, buildings!)
    : undefined;
  const roofs = hasRoofs
    ? readRoofs(await buildingBytes("roofs"), buildings!)
    : undefined;
  const hasParts = declared("parts");
  if (declared("part-roofs") !== hasParts)
    throw Error("Incomplete building parts");
  if (hasParts && (!profiles || !buildings))
    throw Error("Missing building profiles");
  const parts = hasParts
    ? readParts(await buildingBytes("parts"), buildings!, profiles!)
    : undefined;
  const partRoofs = parts
    ? readPartRoofs(await buildingBytes("part-roofs"), parts, terrain.area.id)
    : undefined;
  const vegetation = declared("vegetation")
    ? await readVegetation(await read("vegetation.bin"), terrain)
    : undefined;
  let ortho: OrthoData | undefined;
  if (declared("ortho")) {
    const bytes = await read("ortho.bin");
    // Command-line area checks verify the same bytes without a browser decoder.
    if (images === "verify") await verifyOrtho(bytes, terrain);
    else
      ortho = await readOrtho(bytes, terrain, undefined, images === "compact");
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
