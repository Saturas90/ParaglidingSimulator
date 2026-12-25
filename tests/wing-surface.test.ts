import { expect, it } from "vitest";
import * as T from "three";
import { area } from "../tools/areas";
import { foil } from "../src/sim/canopy";
import { Flight } from "../src/sim/session";
import { brakeStations, cellCount, lineRows } from "../src/view/canopy-cloth";
import { wingSurface } from "../src/view/wing-surface";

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
