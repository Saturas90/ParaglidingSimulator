import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Scene } from "three";
import { expect, it } from "vitest";
import { area, scenery } from "../tools/areas";
import manifest from "../tools/fassa-osm.json";
import pat from "../tools/fassa-lidar.json";
import { Terrain } from "../src/sim/area";
import { atmosphere } from "../src/view/atmosphere";
import { readBuildings } from "../src/view/building-data";
import { readRoads } from "../src/view/road-data";
import { buildVillages } from "../src/view/villages";
import { loadScenery } from "../src/view/scenery";
import { landCover } from "../src/view/land-cover";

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

it("renders the surveyed heights, stepped volumes and roof planes and keeps Ischia open", async () => {
  const layers = await scenery("fassatal");
  const scene = new Scene();
  buildVillages(scene, layers.terrain, atmosphere(), layers);
  const details = scene.children[0].userData.details;
  expect(details.mappedHeights).toBe(pat.layers.profiles.expected.profiles);
  expect(details.estimatedHeights).toBe(
    pat.layers.profiles.excluded.missing.length,
  );
  expect(details.parts).toBe(pat.layers.parts.expected.parts);
  expect(details.hipped).toBeGreaterThan(0);
  expect(details.gable).toBeGreaterThan(0);
  expect(layers.partRoofs?.size).toBe(details.parts);
  expect(layers.roofs?.size).toBe(layers.buildings!.buildings.length);
  const cover = landCover(layers.vegetation!);
  expect(cover.at(0, 0)).toBe("open");
  for (const [x, y] of [
    [-9842, -2445],
    [4033, -185],
    [7749, -4625],
  ]) {
    expect(cover.at(x, y)).toBe("open");
    expect(
      layers.buildings!.buildings.some(
        ({ rings }) =>
          Math.hypot(rings[0][0][0] - x, rings[0][0][1] - y) < 1000,
      ),
    ).toBe(true);
  }
  for (const [x, y] of [
    [-13700, -2500],
    [12000, 2570],
  ]) {
    expect(
      layers.vegetation!.trees.some(
        ({ point: [u, v] }) =>
          Math.hypot(u - x, v - y) < 1250 && cover.at(u, v) === "fir",
      ),
    ).toBe(true);
  }
  const profiles = [...layers.profiles!.profiles.values()];
  for (const [survey, total] of [
    ["PAT", pat.layers.profiles.expected.pat],
    ["BZ", pat.layers.profiles.expected.bz],
  ] as const) {
    expect(profiles.filter((p) => p.survey === survey)).toHaveLength(total);
  }
  expect(
    layers.vegetation!.trees.some(
      (t) => t.height && t.height > 15 && cover.at(...t.point) === "fir",
    ),
  ).toBe(true);
}, 20_000);

it("rejects a shifted outline before fitting LiDAR measurements to the wrong house", async () => {
  const metadata = JSON.parse(
    new TextDecoder().decode(await bytes("area.json")),
  );
  const shifted = JSON.parse(
    new TextDecoder().decode(await bytes("buildings.bin")),
  );
  for (const p of shifted.buildings[0].rings[0])
    p[0] = Math.round(p[0] * 100 + 1) / 100;
  await expect(
    loadScenery(
      metadata,
      async (file) =>
        file === "buildings.bin"
          ? new TextEncoder().encode(JSON.stringify(shifted)).buffer
          : bytes(file),
      "verify",
    ),
  ).rejects.toThrow("Unexpected Fassatal buildings content");
});
