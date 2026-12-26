import { expect, it } from "vitest";
import * as T from "three";
import { area } from "../tools/areas";
import { deform, foil, sections, slices } from "../src/sim/canopy";
import { neutral } from "../src/sim/input";
import { attitude } from "../src/view/pose";
import { bridle } from "../src/view/bridle";
import { Flight } from "../src/sim/session";
import { brakeStations, cellCount, lineRows } from "../src/view/canopy-cloth";
import { wingSurface, type MaterialPoint } from "../src/view/wing-surface";

const materialPoint: MaterialPoint = (node, s, lift = 0) => {
  const side = node.u < 0 ? "left" : "right";
  const { x, y, z } = deform(
    node,
    s.canopy[side],
    s.inflation[side],
    s.flow,
    s.launch?.drape,
  );
  return new T.Vector3(x, y + lift, z);
};

it("rounds the loaded cloth between fixed suspension points without moving the framing samples", async () => {
  const parent = new T.Group();
  const material = new T.MeshBasicMaterial();
  const update = wingSurface(
    parent,
    ({ x, y, z }) => new T.Vector3(x, y, z),
    material,
  );
  const state = new Flight(await area("test"), "flight").current;
  const frame = update(state);
  const cloth = parent.children.find(
    (part): part is T.Mesh =>
      part instanceof T.Mesh && part.visible && part.material === material,
  )!;
  const points = cloth.geometry.getAttribute("position");
  const framing = frame.geometry.getAttribute("position");
  const covered = (u: number, angle: number) => {
    const anchor = foil(u, angle);
    const v = new T.Vector3();
    for (let i = 0; i < points.count; i++)
      if (v.fromBufferAttribute(points, i).distanceToSquared(anchor) < 1e-10)
        return true;
    return false;
  };
  // A ray arriving from outside each tip should hit the closed, front-facing end panel.
  for (const side of [-1, 1]) {
    const { x, y, z } = foil(side, Math.PI / 2);
    const lower = foil(side, 1.5 * Math.PI);
    const ray = new T.Raycaster(
      new T.Vector3(x + side, (y + lower.y) / 2, z),
      new T.Vector3(-side, 0, 0),
    );
    expect(ray.intersectObject(cloth)[0]?.distance).toBeCloseTo(1);
  }
  const full = points.array.slice();
  const camera = framing.array.slice();
  for (const tension of [1, 0, 1]) {
    update({ ...state, tension });
    expect(framing.array).toEqual(camera);
    for (const side of [-1, 1]) {
      for (let rib = 1; rib < cellCount / 2; rib += 2)
        for (const row of lineRows)
          expect(covered((side * 2 * rib) / cellCount, row * 2 * Math.PI)).toBe(
            true,
          );
      for (const rib of brakeStations)
        expect(covered(side * rib, Math.PI)).toBe(true);
    }
    const changed = points.array.some(
      (value, i) => Math.abs(value - full[i]) > 0.001,
    );
    expect(changed).toBe(tension === 0);
  }
});

it("forms a one-sided brake fan with a continuous centre and puts the anchors on the deformed cloth", async () => {
  const parent = new T.Group();
  const update = wingSurface(parent, materialPoint, new T.MeshBasicMaterial());
  const state = new Flight(await area("test"), "flight").current;
  const point = (u: number, turn = 0.5) =>
    update.anchor(u, turn, new T.Vector3());
  const tab = brakeStations[1];
  update(state);
  const rest = point(tab);
  const otherSide = point(-tab);
  const brake = 0.85;
  const fit = update({ ...state, canopy: { ...state.canopy, right: brake } });
  const skin = (parent.children[0] as T.Mesh).geometry.getAttribute("position");
  const tabIndex = ((tab + 1) * sections * (slices * 2 + 1)) / 2 + slices;
  expect(point(tab)).toEqual(
    new T.Vector3().fromBufferAttribute(skin, tabIndex),
  );
  expect(point(tab).y).toBeLessThan(rest.y - 0.25);
  expect(point(tab).z).toBeLessThan(rest.z - 0.05);
  expect(point(-tab)).toEqual(otherSide);
  expect(Math.abs(point(-2 / sections).y - point(0).y)).toBeLessThan(0.06);
  const framing = fit.geometry.getAttribute("position");
  const original = deform(foil(tab, Math.PI), brake, 1, state.flow);
  const fitIndex = ((tab + 1) * sections * (slices + 1)) / 2 + slices / 2;
  expect(framing.getY(fitIndex)).toBe(Math.fround(original.y));
});

it("changes curvature under load and animates loose fabric by tick while keeping sewn edges joined", async () => {
  const parent = new T.Group();
  const update = wingSurface(parent, materialPoint, new T.MeshBasicMaterial());
  const world = await area("test");
  const state = new Flight(world, "flight").current;
  const fit = update(state).geometry.getAttribute("position");
  const skin = (parent.children[0] as T.Mesh).geometry.getAttribute("position");
  const trim = skin.array.slice();
  const framing = fit.array.slice();
  update({ ...state, tick: 121 });
  expect(skin.array).toEqual(trim);
  const tip = () => update.anchor(1, 0.5, new T.Vector3());
  const rest = tip();
  update({ ...state, tension: 2, rollRate: -0.75, pitchRate: 0.6 });
  expect(tip().y).toBeGreaterThan(rest.y + 0.2);
  expect(fit.array).toEqual(framing);

  const loose = {
    ...state,
    inflation: { left: 1, right: 0.3 },
    flow: { ...state.flow, frontal: 0.6 },
    tension: 0.2,
    tick: 62,
  };
  update(loose);
  const collapsed = skin.array.slice();
  update({ ...loose, tick: 83 });
  expect(
    skin.array.some((value, i) => Math.abs(value - collapsed[i]) > 0.02),
  ).toBe(true);
  update({ ...loose, airborne: false });
  expect(skin.array).toEqual(collapsed);
  const stride = 2 * slices + 1;
  const tipStart = sections * stride;
  const capStart = (sections + 1) * stride + 2 * slices;
  const vertex = (i: number) => new T.Vector3().fromBufferAttribute(skin, i);
  expect(vertex(tipStart)).toEqual(vertex(tipStart + stride - 1));
  for (let j = 0; j < stride - 1; j++)
    expect(vertex(capStart + j)).toEqual(vertex(tipStart + j));

  const launch = new Flight(world, "launch").current;
  update(launch);
  const laidOut = skin.array.slice();
  update({ ...launch, speed: 10, rollRate: -1, pitchRate: 1, tick: 135 });
  expect(skin.array).toEqual(laidOut);
});

it("keeps the visible footprint, sewn tabs and relaxed lines together on the slope and after landing", async () => {
  const world = await area("monte-baldo");
  const canopy = new T.Group(),
    lines = new T.Scene();
  const material = new T.MeshBasicMaterial();
  const update = wingSurface(canopy, materialPoint, material, world);
  const tabs = [0.8125, 0.9375];
  const fan = bridle(lines, material, tabs, 0.875, 0.32, update.anchor, world);
  const floorGap = (mesh: T.Mesh) => {
    const positions = mesh.geometry.getAttribute("position");
    let min = Infinity;
    const point = new T.Vector3();
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
      min = Math.min(min, point.y - world.surface(point.x, -point.z).height);
    }
    return min;
  };
  const landing = new Flight(world, "approach");
  landing.advance(24, 1, neutral);
  function render(s: Flight["current"]) {
    canopy.position.set(s.wing.x, s.wing.z, -s.wing.y);
    canopy.quaternion.copy(attitude(s));
    const fit = update(s);
    canopy.updateMatrixWorld(true);
    return fit;
  }
  let previous: T.Vector3 | undefined;
  for (let i = 0; i < 24; i++) {
    landing.advance(1 / 120, 1, neutral);
    render(landing.current);
    const ear = update.anchor(1, 0.5, new T.Vector3());
    if (previous) expect(ear.distanceTo(previous)).toBeLessThan(0.06);
    previous = ear;
  }
  // An ear that is already folded must not invert as the cells empty.
  const asymmetric = new Flight(world, "approach");
  asymmetric.advance(2932 / 120, 1, (tick) =>
    tick < 2700 ? neutral() : { ...neutral(), collapse: 1 },
  );
  expect(asymmetric.current.travel.contact).not.toBeNull();
  expect(asymmetric.current.wingContact).toBeNull();
  render(asymmetric.current);
  const surfaceY = (slice: number) =>
    update.anchor(0.84375, slice / 32, new T.Vector3()).y;
  expect(surfaceY(6)).toBeGreaterThan(surfaceY(26));

  landing.advance(3.8, 1, neutral);
  expect(landing.current.wingContact).toBeTruthy();
  for (const s of [new Flight(world, "launch").current, landing.current]) {
    const fit = render(s);
    fan(s, new T.Vector3(s.p.x, s.p.z + 1.8, -s.p.y), canopy.matrixWorld);
    lines.updateMatrixWorld(true);
    const skin = canopy.children[0] as T.Mesh;
    const clearance = floorGap(skin);
    expect(clearance).toBeGreaterThan(0.02);
    expect(clearance).toBeLessThan(0.1);
    expect(
      new T.Box3()
        .setFromBufferAttribute(
          fit.geometry.getAttribute("position") as T.BufferAttribute,
        )
        .getSize(new T.Vector3()).x,
    ).toBeGreaterThan(7.5);
    for (const line of lines.children)
      expect(floorGap(line as T.Mesh)).toBeGreaterThan(0.015);
    for (const [i, u] of tabs.entries()) {
      const tab = update
        .anchor(u, 0.875, new T.Vector3())
        .applyMatrix4(canopy.matrixWorld);
      const end = lines.children[i + 1].localToWorld(new T.Vector3(0, 0.5, 0));
      expect(tab.distanceTo(end)).toBeLessThan(1e-5);
    }
  }
}, 20_000);
