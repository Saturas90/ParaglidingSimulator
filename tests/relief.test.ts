import { expect, test } from "vitest";
import { Vector3 } from "three";
import { reliefLight } from "../src/view/relief";

test("sunlight follows the outer mesh along shared edges and retains local relief inside", () => {
  const fine = { x: 0, y: 0, nx: 9, ny: 9, step: 1, data: new Int16Array(81) };
  const outer = {
    x: -2,
    y: -2,
    nx: 7,
    ny: 7,
    step: 2,
    data: new Int16Array(49),
  };
  fine.data[4 * 9 + 4] = 15;
  outer.data[2] = 80;
  outer.data[3 * 7 + 6] = 60;
  const sun = new Vector3(1, 0.6, 1).normalize();
  const [detail, wide] = reliefLight([fine, outer], sun);
  const [local] = reliefLight([fine], sun);
  expect(wide[8]).not.toBe(wide[9]);
  expect(detail[1]).toBeCloseTo((wide[8] + wide[9]) / 2);
  expect(detail[3 * 9 + 8]).toBeCloseTo(
    (wide[2 * 7 + 5] + wide[3 * 7 + 5]) / 2,
  );
  expect(detail[4 * 9 + 4]).toBe(local[4 * 9 + 4]);
});
