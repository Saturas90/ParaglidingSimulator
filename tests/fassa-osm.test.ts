import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Scene } from "three";
import { expect, it } from "vitest";
import { area } from "../tools/areas";
import manifest from "../tools/fassa-osm.json";
import { Terrain } from "../src/sim/area";
import { atmosphere } from "../src/view/atmosphere";
import { readBuildings } from "../src/view/building-data";
import { readRoads } from "../src/view/road-data";
import { buildVillages } from "../src/view/villages";

async function bytes(file: string) {
  return new Uint8Array(await readFile("public/areas/fassatal/" + file)).buffer;
}

const world = await area("fassatal");

it.each(["buildings", "roads"] as const)(
  "binds the reviewed OSM %s to Fassatal, including attribution",
  async (name) => {
    const data = await bytes(name + ".bin");
    const read = name === "buildings" ? readBuildings : readRoads;
    expect(
      createHash("sha256").update(new Uint8Array(data)).digest("hex"),
    ).toBe(manifest[name].packageSha256);
    expect(read(data, world).source).toEqual(manifest.source);
    const other = new Terrain(
      { ...world.area, id: "monte-baldo" },
      world.grids,
    );
    expect(() => read(data, other)).toThrow();
    const edited = JSON.parse(new TextDecoder().decode(data));
    delete edited.source.notice;
    expect(() =>
      read(new TextEncoder().encode(JSON.stringify(edited)).buffer, world),
    ).toThrow();
  },
);

it("renders mapped houses and reserves their sites without a waterfront", async () => {
  const scene = new Scene();
  const buildings = readBuildings(await bytes("buildings.bin"), world);
  const near = buildVillages(scene, world, atmosphere(), { buildings });
  expect(scene.children).toHaveLength(1);
  expect(scene.children[0].userData.stats).toEqual({
    shown: buildings.counts.buildings,
    water: 0,
    flight: 0,
  });
  expect(near(-7, 68)).toBe(true);
  expect(near(0, 0)).toBe(false);
});
