import assert from "node:assert/strict";
import * as T from "three";
import { describe, expect, it } from "vitest";
import { pilotCuff } from "../src/view/pilot-form";
import { pilotFabrics } from "../src/view/pilot-materials";

const reflection = new T.Texture();
const materials = pilotFabrics(reflection);

describe("pilot materials", () => {
  it.each([-1, 1])(
    "keeps cuff %i folds free of negative color factors",
    (side) => {
      const cuff = pilotCuff(side);
      expect(
        Math.min(...cuff.getAttribute("color").array),
      ).toBeGreaterThanOrEqual(0);
    },
  );

  it.each(["jacketPanels", "grip", "gloveShell", "pebble", "leather"] as const)(
    "keeps %s normal detail continuous across the wrap and filtered at distance",
    (name) => {
      const { normalMap, vertexColors } = materials[name];
      expect(vertexColors).toBe(true);
      expect(normalMap).toBeInstanceOf(T.DataTexture);
      expect(normalMap?.wrapS).toBe(T.RepeatWrapping);
      expect(normalMap?.colorSpace).toBe(T.NoColorSpace);
      expect(normalMap?.generateMipmaps).toBe(true);
      expect(normalMap?.minFilter).toBe(T.LinearMipmapLinearFilter);
      const { data, width, height } = (normalMap as T.DataTexture).image;
      assert(data);
      const difference = (i: number, j: number) =>
        Math.abs(data[i] - data[j]) + Math.abs(data[i + 1] - data[j + 1]);
      let seam = 0;
      let interior = 0;
      for (let y = 0; y < height; y++) {
        const row = y * width * 4;
        seam += difference(row, row + (width - 1) * 4);
        for (let x = 1; x < width; x++) {
          interior += difference(row + (x - 1) * 4, row + x * 4);
        }
      }
      expect(interior).toBeGreaterThan(0);
      expect(seam).toBeLessThan((2 * interior) / (width - 1));
    },
  );
});
