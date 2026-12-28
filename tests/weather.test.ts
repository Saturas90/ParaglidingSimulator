import { expect, it } from "vitest";
import { area } from "../tools/areas";
import {
  bubbleWeather,
  calm,
  practiceWeather,
  sampleAir,
  sampleAtmosphere,
} from "../src/sim/air";
import { Terrain } from "../src/sim/area";
import { hz, neutral } from "../src/sim/input";
import { rad, v } from "../src/sim/math";
import { Flight, KeyboardFlight, snapshot } from "../src/sim/session";
import { thermalAssistant } from "../src/view/thermal-assistant";

const baldo = await area("monte-baldo");
const heading = baldo.area.scenarios.flight.heading * rad;
// North-south ridge with a level valley floor on either side.
const grid = { x: -1200, y: -1200, step: 100, nx: 25, ny: 25 };
const ridge = new Terrain((await area("test")).area, [
  {
    ...grid,
    data: Int16Array.from(
      { length: grid.nx * grid.ny },
      (_, i) => 2000 + Math.max(0, 800 - 400 * Math.abs((i % grid.nx) - 12)),
    ),
  },
]);
const east = { ...calm(), wind: v(5), terrain: true };

it("weakens wind close to the ground and only lifts air flowing into the slope", () => {
  const flat = (agl: number) =>
    sampleAir(east, v(-700, 0, 200 + agl), 0, ridge);
  expect(flat(0).z).toBe(0);
  expect(flat(0).x).toBeGreaterThan(0);
  expect(flat(0).x).toBeLessThan(flat(10).x);
  expect(flat(10).x).toBeLessThan(flat(100).x);
  expect(flat(100).x).toBeCloseTo(5, 2);
  const p = v(-100, 0, 250);
  const up = sampleAir(east, p, 0, ridge);
  expect(up.z).toBeGreaterThan(1);
  expect(sampleAir(east, v(-100, 0, 1250), 0, ridge).z).toBeCloseTo(0, 2);
  expect(sampleAir({ ...east, wind: v(0, 5) }, p, 0, ridge).z).toBe(0);
  const oblique = sampleAir({ ...east, wind: v(3, 3) }, p, 0, ridge);
  expect(oblique.y).toBeGreaterThan(oblique.x);
  expect(sampleAir({ ...east, wind: v() }, p, 2, ridge)).toEqual(v());
  expect(sampleAir({ ...east, terrain: false }, p, 2, ridge)).toEqual(
    east.wind,
  );
  const thermal = { center: p, radius: 50, speed: 2 };
  const combined = sampleAir({ ...east, thermal }, p, 0, ridge);
  expect(combined.z - up.z).toBeCloseTo(
    sampleAir({ ...calm(), thermal }, p, 0, ridge).z,
  );
});

it("shelters the flat lee beyond the ridge with bounded, seeded fluctuations that fade with height", () => {
  const p = v(280, 0, 215);
  const lee = sampleAtmosphere(east, p, 0, ridge);
  expect(lee.lee).toBeGreaterThan(1);
  const exposed = sampleAtmosphere({ ...east, wind: v(-5) }, p, 0, ridge);
  expect(exposed.lee).toBe(0);
  const samples = Array.from({ length: 64 }, (_, i) =>
    sampleAir(east, p, i / 4, ridge),
  );
  expect(Math.max(...samples.map((w) => w.x))).toBeLessThan(-exposed.wind.x);
  expect(Math.max(...samples.map((w) => w.z))).toBeGreaterThan(0.25);
  expect(Math.min(...samples.map((w) => w.z))).toBeLessThan(-0.25);
  expect(samples.some((w) => Math.abs(w.y) > 0.2)).toBe(true);
  expect(sampleAir({ ...east, seed: 18 }, p, 0, ridge)).not.toEqual(lee.wind);
  expect(sampleAir(east, p, 0, ridge)).toEqual(lee.wind);
  expect(sampleAtmosphere(east, v(280, 0, 1000), 0, ridge).lee).toBeLessThan(
    0.01,
  );
  expect(sampleAtmosphere(east, v(1120, 0, 215), 0, ridge).lee).toBe(0);
});

it("gains altitude in windward flow and rolls in the lee without pilot input on Monte Baldo", () => {
  const run = (from: number) =>
    new Flight(
      baldo,
      "flight",
      practiceWeather(heading, { speed: 5, from, gust: 0, terrain: true }),
    );
  const up = run(0),
    down = run(180);
  const start = up.current.p.z;
  expect(up.current.wind.z).toBeGreaterThan(1);
  expect(down.current.lee).toBeGreaterThan(0);
  const flying = up.advance(20, 1, neutral);
  expect(flying.airborne).toBe(true);
  expect(flying.p.z).toBeGreaterThan(start + 4);
  const turns = Array.from(
    { length: 10 },
    () => down.advance(1, 1, neutral).roll,
  );
  expect(Math.max(...turns)).toBeGreaterThan(2 * rad);
  expect(Math.min(...turns)).toBeLessThan(-2 * rad);
  const saved = snapshot(down.state);
  const replay = new Flight(baldo, "flight", undefined, saved);
  const leeward = down.advance(10, 1, neutral);
  expect(leeward.airborne).toBe(true);
  expect(leeward.p.z).toBeLessThan(start - 30);
  for (let i = 0; i < 60; i++) {
    sampleAir(saved.weather, replay.current.p, replay.current.tick / hz, baldo);
    replay.advance(1 / 24, 4, neutral);
  }
  expect(replay.state).toEqual(down.state);
});

it("samples the wind gradient as the wing rises and carries it through reverse launch", () => {
  const weather = practiceWeather(heading, {
    speed: 4,
    from: 0,
    gust: 0,
    terrain: true,
  });
  const f = new Flight(baldo, "reverse", weather);
  const keys = new KeyboardFlight(f, 0);
  const start = f.current;
  keys.input(0, "KeyW", true);
  keys.input(4000, "KeyW", false);
  const raised = keys.advanceTo(5000);
  expect(raised.launch?.balanced).toBe(true);
  expect(raised.p).toEqual(start.p);
  expect(raised.speed).toBeGreaterThan(start.speed + 0.2);
  expect(raised.wind).toEqual(sampleAir(weather, raised.wing, 5, baldo));
  keys.input(5000, "KeyX", true);
  keys.input(6250, "ArrowUp", true);
  const flying = keys.advanceTo(13000);
  expect(flying.airborne).toBe(true);
  expect(flying.height).toBeGreaterThan(8);
  expect(flying.wind.z).toBeGreaterThan(1);
});

it("releases separate rising bubbles with a drifting core and a finite sink ring", () => {
  const source = {
    base: v(-700, 0, 200),
    radius: 100,
    strength: 5,
    interval: 120,
    phase: 0,
  };
  const wind = v(2);
  const weather = {
    ...calm(),
    wind,
    convection: { sources: [source], drift: wind },
  };
  const at = (time: number, x: number, z = 350) =>
    sampleAir(weather, v(x, 0, z), time, ridge);
  expect(at(0, -700)).toEqual(wind);
  // After 50 s the parcel has risen 150 m and moved 100 m east.
  expect(at(50, -600)).toEqual(v(2, 0, 5));
  expect(at(50, -700).z).toBeLessThan(1);
  expect(at(50, -450.5).z).toBeCloseTo(-1.5);
  expect(at(50, -400)).toEqual(wind);
  expect(at(110, -600)).toEqual(wind);
  expect(at(110, -480, 530).z).toBeCloseTo(5);
  expect(at(170, -600)).toEqual(at(50, -600));
  expect(at(550, 400, 1850)).toEqual(wind);
});

const summer = {
  speed: 1.5,
  from: 0,
  gust: 0,
  terrain: false,
  thermals: 4,
  valley: 0,
};

it("channels reversible valley flow along the low ground and transports thermals with it", () => {
  const valley = (speed: number) =>
    bubbleWeather(baldo, { ...summer, speed: 0, valley: speed });
  const north = valley(4),
    south = valley(-4);
  const lake = v(-1500, 0, 100);
  const flow = sampleAir(north, lake, 0, baldo);
  expect(flow.y).toBeGreaterThan(2);
  expect(sampleAir(south, lake, 0, baldo).y).toBeCloseTo(-flow.y);
  const bend = sampleAir(north, v(-1500, -3000, 100), 0, baldo);
  expect(bend.x / bend.y).not.toBeCloseTo(flow.x / flow.y, 1);
  expect(sampleAir(north, lake, 200, baldo).y).not.toBeCloseTo(flow.y, 1);
  const aloft = sampleAir(north, v(-1500, 0, 2100), 0, baldo);
  expect(aloft.y).toBeLessThan(flow.y);
  expect(sampleAir(north, v(5000, 0, 2100), 0, baldo).y).toBeLessThan(aloft.y);
  const atLaunch = new Flight(baldo, "flight").current.wing;
  const parcel = (weather: typeof north) =>
    sampleAtmosphere(weather, atLaunch, 25, baldo).cells[0];
  const still = parcel(valley(0));
  expect(parcel(north).y).toBeGreaterThan(still.y);
  expect(parcel(south).y).toBeLessThan(still.y);
  expect(parcel(bubbleWeather(baldo, summer)).x).toBeGreaterThan(still.x);

  const mixed = bubbleWeather(baldo, {
    ...summer,
    terrain: true,
    gust: 1,
    valley: 3,
  });
  const { x, y, lift } = parcel(mixed);
  const p = v(x, y, atLaunch.z);
  const ambient = sampleAir({ ...mixed, convection: undefined }, p, 25, baldo);
  const combined = sampleAir(mixed, p, 25, baldo);
  expect(combined.x).toEqual(ambient.x);
  expect(combined.y).toEqual(ambient.y);
  expect(combined.z - ambient.z).toBeCloseTo(lift);
});

it("climbs by circling in the detached Monte Baldo thermal and replays the drifting air mass", () => {
  const f = new Flight(baldo, "flight", bubbleWeather(baldo, summer));
  const keys = new KeyboardFlight(f, 0);
  const start = f.current.p.z;
  const edge = keys.advanceTo(12000);
  expect(edge.thermal).toBeLessThan(-0.4);
  expect(edge.vario).toBeLessThan(-1.2);
  keys.input(21000, "KeyE", true);
  const core = keys.advanceTo(25000);
  expect(core.thermal).toBeGreaterThan(3);
  expect(core.vario).toBeGreaterThan(1);
  expect(thermalAssistant(f.track, core.tick).circle).toBeUndefined();
  keys.advanceTo(40000);
  const saved = snapshot(f.state);
  const circling = keys.advanceTo(65000);
  const estimate = thermalAssistant(f.track, circling.tick).circle?.core;
  expect(estimate).toBeDefined();
  // Only the test can compare the instrument with the model's actual cells.
  const error = Math.min(
    ...circling.cells.map((c) =>
      Math.hypot(estimate!.x - c.x, estimate!.y - c.y),
    ),
  );
  expect(error).toBeLessThan(16);
  const top = keys.advanceTo(90000);
  expect(top.airborne).toBe(true);
  expect(top.p.z).toBeGreaterThan(start + 50);
  const replay = new Flight(baldo, "flight", undefined, saved);
  replay.advance(50, 1, (tick) => f.inputs[tick]);
  expect(replay.state).toEqual(f.state);
});
