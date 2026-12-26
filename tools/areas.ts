import { readFile, readdir } from "node:fs/promises";
import { loadArea } from "../src/sim/area";
import { loadScenery } from "../src/view/scenery";
async function files(name: string) {
  const root = "public/areas/" + name + "/";
  return [
    JSON.parse(await readFile(root + "area.json", "utf8")),
    async (file: string) => new Uint8Array(await readFile(root + file)).buffer,
  ] as const;
}
export async function area(name: string) {
  return loadArea(...(await files(name)));
}
export async function scenery(name: string) {
  const [metadata, read] = await files(name);
  const scene = await loadScenery(metadata, read, "verify");
  return { ...scene, hasOrtho: "ortho" in metadata };
}
if (process.argv[1]?.endsWith("areas.ts"))
  for (const name of await readdir("public/areas")) {
    const {
      terrain: w,
      buildings,
      roads,
      profiles,
      parts,
      partRoofs,
      roofs,
      vegetation,
      hasOrtho,
    } = await scenery(name);
    if (w.area.id !== name) throw Error("ID mismatch " + name);
    const allowed = new Set(["area.json", ...w.grids.map((g) => g.file)]);
    if (buildings) allowed.add("buildings.bin");
    if (parts) allowed.add("parts.bin");
    if (partRoofs) allowed.add("part-roofs.bin");
    if (profiles) allowed.add("profiles.bin");
    if (roofs) allowed.add("roofs.bin");
    if (roads) allowed.add("roads.bin");
    if (vegetation) allowed.add("vegetation.bin");
    if (hasOrtho) allowed.add("ortho.bin");
    for (const file of await readdir("public/areas/" + name, {
      withFileTypes: true,
    })) {
      if (!file.isFile() || !allowed.has(file.name))
        throw Error("Unexpected area asset " + file.name);
    }
    console.log(
      name,
      w.grids.length,
      w.area.sources,
      buildings?.buildings.length ?? 0,
      "building footprints",
      roads?.roads.length ?? 0,
      "roads and paths",
      profiles?.profiles.size ?? 0,
      "height profiles",
      roofs?.size ?? 0,
      "roof skeletons",
      parts?.size ?? 0,
      "subdivided buildings",
      parts ? [...parts.values()].flat().length : 0,
      "parts",
      partRoofs?.size ?? 0,
      "part roofs",
      vegetation?.trees.length ?? 0,
      "mapped tree points",
      vegetation?.parcels.length ?? 0,
      "vegetation polygons",
      hasOrtho ? "verified local orthophotos" : "no orthophotos",
    );
  }
