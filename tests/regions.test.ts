import { readFile, readdir, stat } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { area, scenery } from "../tools/areas";
import { areas, areaInfo } from "../src/areas";
import { areaWeather, sampleAir } from "../src/sim/air";
import { centering } from "../src/sim/centering";
import { crossCountry, daySky } from "../src/sim/cross-country";
import { hz, neutral } from "../src/sim/input";
import { v } from "../src/sim/math";
import { planIssue, preset } from "../src/sim/route";
import { score } from "../src/sim/score";
import { Flight, KeyboardFlight } from "../src/sim/session";
import de from "../src/ui/de.json";
import en from "../src/ui/en.json";
import { regionOf } from "../src/view/regions";
import { loadScenery } from "../src/view/scenery";

const summits: Record<string, [string, number][]> = {
  bassano: [
    ["Monte Grappa", 1775],
    ["Monte Asolone", 1520],
    ["Monte Palon", 1306],
  ],
  nebelhorn: [
    ["Nebelhorn", 2224],
    ["Großer Daumen", 2280],
    ["Höfats", 2258],
    ["Rubihorn", 1957],
  ],
};

it("states launch height and download size of every area as packaged", async () => {
  const folders = await readdir("public/areas");
  expect(folders.filter((name) => name !== "test").sort()).toEqual(
    areas.map((a) => a.id).sort(),
  );
  for (const { id, altitude, megabytes } of areas) {
    const root = `public/areas/${id}/`;
    let bytes = 0;
    for (const file of await readdir(root))
      bytes += (await stat(root + file)).size;
    expect(Math.abs(bytes / 1e6 - megabytes), id).toBeLessThanOrEqual(0.6);
    const { current } = new Flight(await area(id), "launch");
    expect(Math.abs(current.p.z - current.height - altitude), id).toBeLessThan(
      3,
    );
    for (const texts of [de, en])
      expect(Object.keys(texts.areas)).toContain(id);
  }
}, 60_000);

describe.each(["bassano", "nebelhorn"])("the area %s", async (id) => {
  const w = await area(id);
  const place = areaInfo(id)!;

  it("has its mountains at their mapped places and heights", () => {
    for (const [name, height] of summits[id]) {
      const [, x, y] = place.peaks.find((peak) => peak[0] === name)!;
      let top = 0;
      for (let dx = -90; dx <= 90; dx += 15)
        for (let dy = -90; dy <= 90; dy += 15)
          top = Math.max(top, w.surface(x + dx, y + dy).height);
      // The 30 m grid rounds off narrow summits.
      expect(top, name).toBeGreaterThan(height - 30);
      expect(top, name).toBeLessThan(height + 8);
    }
  });

  it("takes off, glides to the landing field and lands there", () => {
    const start = new Flight(w, "launch");
    const keys = new KeyboardFlight(start, 0);
    keys.input(0, "KeyW", true);
    keys.input(4000, "ArrowUp", true);
    expect(keys.advanceTo(13000).airborne).toBe(true);
    const end = new Flight(w, "approach");
    end.advance(60, 1, (t) =>
      t < 20 * hz ? neutral() : { left: 0.771, right: 0.771, weight: 0 },
    );
    expect(score(end.state.pilotHit!, w.area.task.polygon).result).toBe(
      "landed",
    );
  });

  it("offers lift ahead of the launch and a valley wind along the valley", () => {
    const free = new Flight(w, "flight", areaWeather(w, centering.wind));
    let best = -Infinity;
    for (let i = 0; i < 40; i++) {
      free.advance(1, 1, neutral);
      best = Math.max(best, free.current.vario);
    }
    expect(best).toBeGreaterThan(1);
    const breeze = (valley: number) =>
      sampleAir(
        areaWeather(w, { ...centering.wind, thermals: 0, speed: 0, valley }),
        v(0, 0, w.surface(0, 0).height + 150),
        0,
        w,
      );
    expect(breeze(4).y).toBeGreaterThan(2);
    expect(breeze(4).y).toBeGreaterThan(Math.abs(breeze(4).x));
    expect(breeze(-4).y).toBeCloseTo(-breeze(4).y);
  });

  it("supports free, open and triangle flights over its named thermals", () => {
    expect(crossCountry(w)).toBeUndefined();
    for (const kind of ["free", "open", "triangle"] as const)
      expect(planIssue(w, preset(kind, w.area)), kind).toBeFalsy();
    const day = w.area.day!;
    expect(day.triggers.length).toBeGreaterThan(100);
    expect(day.triggers.filter((t) => t.name).length).toBeGreaterThan(14);
    const flight = new Flight(w, "flight", daySky(w, day.hour, true));
    flight.advance(1 / hz, 1, neutral);
    expect(flight.current.cells.length).toBeGreaterThan(0);
  });

  it("shows only the reviewed layers of its manifest", async () => {
    const region = regionOf(id)!;
    const scene = await scenery(id);
    expect(scene.buildings!.buildings.length).toBe(
      region.buildings.expected.buildings,
    );
    expect(scene.roads!.roads.length).toBe(region.roads.expected.roads);
    expect(scene.vegetation!.trees.length).toBe(
      region.vegetation.expected.trees,
    );
    // One flipped bit has to be noticed before anything is drawn. In the
    // roads it changes a digit, so the file stays readable.
    const read = (file: string) => readFile(`public/areas/${id}/${file}`);
    const metadata = JSON.parse(String(await read("area.json")));
    for (const changed of ["terrain-30.bin", "roads.bin"]) {
      const altered = async (file: string) => {
        const bytes = new Uint8Array(await read(file));
        const at =
          file === "roads.bin"
            ? String(await read(file)).search(/(?<="width":)\d/)
            : bytes.length >> 1;
        expect(at).toBeGreaterThan(0);
        if (file === changed) bytes[at] ^= 1;
        return bytes.buffer;
      };
      await expect(loadScenery(metadata, altered, "verify")).rejects.toThrow(
        `Unexpected ${id} ${changed} content`,
      );
    }
  }, 60_000);
});
