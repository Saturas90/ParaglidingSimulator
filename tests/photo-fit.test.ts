import { Color, Vector2 } from "three";
import { expect, it } from "vitest";
import { roofTint } from "../src/view/photo-fit";

it("matches each roof to the local photo while excluding courtyards, trees and unobserved ground", () => {
  const square = (x: number, y: number, n: number) => [
    new Vector2(x, y),
    new Vector2(x + n, y),
    new Vector2(x + n, y + n),
    new Vector2(x, y + n),
  ];
  const rings = [square(12, 21, 8), square(13, 22, 6)];
  const pixels = new Uint8Array(12 * 12 * 4);
  const photo = { coverage: [10, 20, 22, 32], width: 12, height: 12, pixels };
  const paint = (x: number, y: number, rgb: number[]) =>
    pixels.set([...rgb, 255], 4 * (y * 12 + x));
  for (let i = 0; i < 12; i++)
    for (let j = 0; j < 12; j++) paint(i, j, [122, 119, 108]);
  for (let i = 2; i < 10; i++)
    for (let j = 1; j < 9; j++)
      if (i === 2 || i === 9 || j === 1 || j === 8) paint(i, j, [191, 112, 86]);
  paint(3, 1, [250, 250, 250]);
  paint(8, 8, [86, 135, 90]);
  expect(roofTint([photo], rings)?.getHex()).toBe(new Color(0xbf7056).getHex());
  expect(roofTint([photo], [square(10, 30, 1)])).toBeUndefined();
  const coarse = {
    ...photo,
    width: 6,
    height: 6,
    pixels: new Uint8Array(6 * 6 * 4),
  };
  for (let i = 0; i < coarse.pixels.length; i += 4)
    coarse.pixels.set([160, 103, 87, 255], i);
  const house = [rings[0]];
  for (let i = 3; i < pixels.length; i += 4) pixels[i] = 0;
  expect(roofTint([photo], rings)).toBeUndefined();
  expect(roofTint([coarse, photo], house)?.getHex()).toBe(0xa06757);
  for (let i = 0; i < pixels.length; i += 4)
    pixels.set([116, 155, 108, 255], i);
  expect(roofTint([coarse, photo], house)).toBeUndefined();
});
