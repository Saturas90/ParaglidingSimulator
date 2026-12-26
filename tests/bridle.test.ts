import { expect, it } from "vitest";
import * as T from "three";
import { area } from "../tools/areas";
import { Flight } from "../src/sim/session";
import { bridle } from "../src/view/bridle";

it("relaxes just the folded side and retensions its lines without losing either wing attachment", async () => {
  const flight = new Flight(await area("test"), "flight");
  const trim = { ...flight.current, heading: 0 };
  const partial = { ...trim, inflation: { left: 0.2, right: 1 } };
  const material = new T.MeshBasicMaterial();
  const canopy = new T.Matrix4().makeTranslation(3, 5, -12);
  for (const side of [-1, 1]) {
    const scene = new T.Scene();
    const start = new T.Vector3(3 + 0.5 * side, 1, -12);
    const tabs = [0.6875 * side, 0.8125 * side];
    const end = (span: number) => new T.Vector3(4 * span, 0, 0);
    const update = bridle(scene, material, tabs, 0.875, 0.32, (u, _, out) =>
      out.copy(end(u)),
    );
    const [stem, ...branches] = scene.children;
    for (const s of [trim, partial, trim]) {
      update(s, start, canopy);
      const junction = stem.localToWorld(new T.Vector3(0, 0.5, 0));
      if (s === partial && side < 0)
        expect(junction.z).toBeGreaterThan(start.z + 0.1);
      else expect(junction.z).toBeCloseTo(start.z);
      for (const [i, branch] of branches.entries()) {
        const lower = branch.localToWorld(new T.Vector3(0, -0.5, 0));
        const upper = branch.localToWorld(new T.Vector3(0, 0.5, 0));
        expect(lower.distanceTo(junction)).toBeCloseTo(0);
        expect(upper.distanceTo(end(tabs[i]).applyMatrix4(canopy))).toBeCloseTo(
          0,
        );
      }
    }
  }
});
