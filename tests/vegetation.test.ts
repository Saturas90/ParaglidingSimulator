import {
  BoxGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  Scene,
} from "three";
import { expect, it } from "vitest";
import { scenery } from "../tools/areas";
import { atmosphere } from "../src/view/atmosphere";
import { plantTrees } from "../src/view/vegetation";

it("keeps whole crowns clear of built strips while retaining nearby vegetation at both mesh resolutions", async () => {
  const { terrain } = await scenery("test");
  const scene = new Scene();
  const buildings = new Group();
  buildings.name = "Mapped buildings";
  const block = new BoxGeometry(18, 30, 4100);
  for (let x = -2000; x <= 2000; x += 100) {
    const house = new Mesh(block);
    house.position.set(x, 2015, 0);
    buildings.add(house);
  }
  scene.add(buildings);
  const { update } = plantTrees(scene, terrain, () => false, atmosphere());
  const camera = new PerspectiveCamera();
  camera.position.set(0, 10000, 0);
  for (const distant of [false, true]) {
    if (distant) update(camera);
    let alongside = 0;
    let nearest = Infinity;
    const matrix = new Matrix4();
    scene.traverse((mesh) => {
      if (
        !(mesh instanceof InstancedMesh) ||
        !mesh.geometry.hasAttribute("surfaceTone")
      )
        return;
      const points = mesh.geometry.getAttribute("position");
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        const m = matrix.elements;
        const dx = m[12] - Math.round(m[12] / 100) * 100;
        if (Math.abs(dx) > 24) continue;
        alongside++;
        for (let j = 0; j < points.count; j++) {
          const x = dx + m[0] * points.getX(j) + m[8] * points.getZ(j);
          nearest = Math.min(nearest, Math.sign(dx) * x - 9);
        }
      }
    });
    expect(alongside).toBeGreaterThan(0);
    expect(nearest).toBeGreaterThan(0);
  }
});
