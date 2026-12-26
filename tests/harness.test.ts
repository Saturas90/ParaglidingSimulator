import { expect, it } from "vitest";
import * as T from "three";
import { strap } from "../src/view/gear";
import { loadStraps } from "../src/view/harness";

it.each([-1, 1])(
  "keeps the load strap outside thigh %i while running and sitting down",
  (side) => {
    const body = new T.Group();
    const leg = new T.Vector3(side * 0.129, 0.59, 0);
    const cloth = new T.MeshStandardMaterial();
    const fit = loadStraps(
      body,
      side,
      leg,
      { harness: cloth, stitch: cloth },
      cloth,
    );
    const strap = body.children.find(
      (part): part is T.Mesh => part instanceof T.Mesh,
    )!;
    strap.geometry.computeBoundingBox();
    const bottom = new T.Vector3(0, strap.geometry.boundingBox!.min.y, 0);
    const start = new T.Vector3(side * 0.145, 0.37, 0);
    const seated = new T.Vector3(side * 0.228, 0.819 + side * 0.006, -0.51);
    for (const sweep of [-1, -0.625, 0, 1]) {
      start.z = -0.1 - sweep * 0.16;
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const knee = start.clone().lerp(seated, t);
        fit(knee);
        const attachment = strap.localToWorld(bottom.clone());
        const axis = new T.Line3(leg, knee);
        const center = axis.closestPointToPoint(
          attachment,
          true,
          new T.Vector3(),
        );
        expect((attachment.x - center.x) * side).toBeGreaterThan(0);
        expect(attachment.distanceTo(center)).toBeGreaterThan(0.11);
      }
    }
  },
);

it("keeps the stitch spacing when cutting a short keeper from riser tape", () => {
  const parent = new T.Group();
  const cloth = new T.MeshStandardMaterial();
  const coverage = (length: number) => {
    const { geometry } = strap(
      parent,
      cloth,
      new T.Vector3(),
      new T.Vector3(0, length, 0),
      0.04,
    );
    const uv = geometry.getAttribute("uv");
    const v = Array.from({ length: uv.count }, (_, i) => uv.getY(i));
    return Math.max(...v) - Math.min(...v);
  };
  const full = coverage(0.52);
  expect(full).toBeGreaterThan(0);
  expect(coverage(0.065) / full).toBeCloseTo(0.065 / 0.52);
});
