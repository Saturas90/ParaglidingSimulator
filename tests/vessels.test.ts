import { expect, it } from "vitest";
import { InstancedMesh, Matrix4, Mesh, Scene, Vector3 } from "three";
import { area } from "../tools/areas";
import { vessels } from "../src/view/vessels";

it("keeps moving boats and wakes on the lake and restores them on restart", async () => {
  const world = await area("monte-baldo");
  const scene = new Scene();
  const update = vessels(scene, world);
  const matrix = new Matrix4();
  const point = new Vector3();
  function sample(time: number) {
    update(time);
    const boats: number[] = [],
      foam: number[] = [];
    let dry = 0;
    function record(x: number, z: number, positions: number[]) {
      if (!world.surface(x, -z).water) dry++;
      positions.push(x, z);
    }
    scene.traverse((part) => {
      if (part instanceof InstancedMesh) {
        for (let i = 0; i < part.count; i++) {
          part.getMatrixAt(i, matrix);
          point.setFromMatrixPosition(matrix);
          record(point.x, point.z, boats);
        }
      } else if (part instanceof Mesh) {
        const position = part.geometry.getAttribute("position");
        for (let i = 0; i < position.count; i++)
          record(position.getX(i), position.getZ(i), foam);
      }
    });
    expect(dry).toBe(0);
    return { boats, foam };
  }
  const initial = sample(0);
  const later = sample(137.5);
  expect(later.boats).not.toEqual(initial.boats);
  expect(later.foam).not.toEqual(initial.foam);
  expect(sample(0)).toEqual(initial);
});
