import { Group, Mesh, Vector3 } from "three";
import { expect, it } from "vitest";
import { boot, fabrics } from "../src/view/gear";
import { runningStep } from "../src/view/running";

it("settles both feet as the pilot slows and stands still at any distance", () => {
  for (const distance of [0, 0.6, 9.1]) {
    for (const side of [-1, 1]) {
      expect(runningStep(side, distance, 0, 0)).toEqual({
        x: 0,
        z: 0,
        lift: 0,
        pitch: 0,
        drop: 0,
      });
      for (const offset of Object.values(
        runningStep(side, distance, 0.18, 0),
      )) {
        expect(Math.abs(offset)).toBeLessThan(0.003);
      }
    }
  }
});

it("follows signed movement without stepping across the other ankle track", () => {
  expect(runningStep(1, 0, 8, 0).z).toBeLessThan(-0.36);
  expect(runningStep(1, 0, -8, 0).z).toBeGreaterThan(0.36);
  for (const lateral of [-8, 8]) {
    expect(lateral * runningStep(1, 0, 0, lateral).x).toBeGreaterThan(0);
    for (const side of [-1, 1]) {
      const start = 2.08 + (side < 0 ? 0.52 : 0);
      const placed = runningStep(side, start, 0, lateral);
      const planted = runningStep(side, start + 0.3, 0, lateral);
      expect(placed.lift + planted.lift).toBeCloseTo(0);
      expect(placed.x - planted.x).toBeCloseTo(Math.sign(lateral) * 0.3);
    }
    for (let distance = 0; distance < 5; distance += 0.04) {
      for (const side of [-1, 1]) {
        const { x, z } = runningStep(side, distance, 0, lateral);
        expect(side * (side * 0.14 + x)).toBeGreaterThan(0.06);
        expect(z).toBeCloseTo(0);
      }
    }
  }
});

it("rolls the planted sole while alternating high swing feet and absorbing load", () => {
  const ankle = new Group();
  const shoe = boot(ankle, fabrics());
  shoe.position.set(0, -0.055, -0.019);
  const vertex = new Vector3();
  const clearance = (side: number, distance: number) => {
    const step = runningStep(side, distance, 8, 0);
    ankle.position.y = 0.137 + step.lift;
    ankle.rotation.x = step.pitch;
    ankle.updateMatrixWorld(true);
    let min = Infinity;
    shoe.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      const positions = part.geometry.getAttribute("position");
      for (let i = 0; i < positions.count; i++) {
        vertex.fromBufferAttribute(positions, i).applyMatrix4(part.matrixWorld);
        min = Math.min(min, vertex.y);
      }
    });
    return min;
  };
  for (const distance of [0, 0.1, 0.2, 0.35]) {
    expect(Math.abs(clearance(1, distance))).toBeLessThan(0.001);
    expect(clearance(-1, distance)).toBeGreaterThan(0.15);
  }
  expect(runningStep(1, 0, 8, 0).pitch).toBeGreaterThan(0.15);
  expect(runningStep(1, 0.35, 8, 0).pitch).toBeLessThan(-0.4);
  expect(Math.abs(clearance(-1, 1.03))).toBeLessThan(0.001);
  expect(clearance(1, 1.03)).toBeGreaterThan(0.15);
  const loading = runningStep(1, 0.1, 8, 0).drop;
  expect(loading).toBeGreaterThan(0.04);
  expect(loading).toBe(runningStep(-1, 0.1, 8, 0).drop);
  expect(runningStep(1, 0.35, 8, 0).drop).toBeLessThan(loading);
});
