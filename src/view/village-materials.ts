import * as T from "three";

function grain(x: number, y: number) {
  const n = Math.imul(x, 0x45d9f3b) ^ Math.imul(y, 0x119de1f3);
  return ((Math.imul(n ^ (n >>> 16), 0x7feb352d) >>> 0) % 1024) / 1024;
}

function patina(x: number, y: number, size: number) {
  const u = x / size;
  const v = y / size;
  const i = Math.floor(u);
  const j = Math.floor(v);
  const a = T.MathUtils.smoothstep(u - i, 0, 1);
  const b = T.MathUtils.smoothstep(v - j, 0, 1);
  return T.MathUtils.lerp(
    T.MathUtils.lerp(grain(i, j), grain(i + 1, j), a),
    T.MathUtils.lerp(grain(i, j + 1), grain(i + 1, j + 1), a),
    b,
  );
}

function texture(
  width: number,
  height: number,
  sample: (x: number, y: number) => [number, number, number],
) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      pixels.set([...sample(x, y), 255], (x + y * width) * 4);
    }
  }
  const map = new T.DataTexture(new Uint8Array(pixels.buffer), width, height);
  map.colorSpace = T.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

export function stucco(storeys: number, shutterColor = 0, upper = false) {
  return new T.MeshLambertMaterial({
    map: texture(192, 192, (x, y) => {
      const tone = 9 * grain(x, y) + 23 * patina(x, y, 13);
      const bay = x % 64;
      const floor = Math.floor(y / (192 / storeys));
      const sill = (y % (192 / storeys)) / (192 / storeys);
      if (!upper && floor === 0 && x >= 64 && x < 128) {
        if (bay >= 21 && bay <= 43 && sill < 0.73) {
          if (bay < 23 || bay > 41 || sill > 0.69) return [186, 172, 148];
          if (bay === 32 || sill < 0.05) return [74, 56, 41];
          return [103 + tone, 76 + tone, 61 + tone];
        }
      }
      if (sill > 0.32 && sill < 0.79 && bay > 22 && bay < 42) {
        if (bay === 31 || bay === 32 || (sill > 0.6 && sill < 0.636))
          return [150, 140, 123];
        const reflection = (sill - 0.32) * 28 + (bay < 31 ? 5 : 0);
        return [38 + reflection, 46 + reflection, 53 + reflection];
      }
      if (sill > 0.29 && sill < 0.805 && bay > 12 && bay < 51) {
        if (sill < 0.335 || sill > 0.78) return [216, 207, 183];
        const shutter = y % 4 === 0 ? 48 : 65 + tone * 0.6;
        return shutterColor
          ? [shutter + 24, shutter + 1, shutter - 6]
          : [shutter - 21, shutter + 15, shutter];
      }
      if (sill > 0.238 && sill < 0.29 && bay >= 10 && bay < 54)
        return [187, 176, 154];
      if ((!upper && y < 14) || x < 10 || x > 181) {
        const course = Math.floor(y / 5);
        const block = x + (course % 2) * 6;
        const edge = block % 12 === 0 || y % 5 === 0;
        const ashlar = edge ? 184 : 211 + 18 * grain(block >> 2, course);
        return [ashlar, ashlar - 3, ashlar - 7];
      }
      const damp = upper ? 0 : 31 * (1 - T.MathUtils.smoothstep(y, 8, 39));
      const eave = 28 * T.MathUtils.smoothstep(y, 183, 191);
      const streak = 12 * patina(x, 0, 4) * T.MathUtils.smoothstep(y, 154, 191);
      const shaded = 225 + tone - damp - eave - streak;
      return [shaded, shaded, shaded - 3];
    }),
  });
}

// Broad, weathered party walls exposed above a neighbouring roof.
// Sample in metres so a tall blank gable never stretches a window texture.
export function limewash() {
  return new T.MeshLambertMaterial({
    map: texture(192, 192, (x, y) => {
      const stains = patina(x, y, 24) * 20 + patina(x, y, 7) * 14;
      const rain = patina(x, Math.floor(y / 5), 4) * 12;
      const tone = 194 + stains + rain + grain(x, y) * 16;
      return [tone, tone - 3, tone - 8];
    }),
  });
}

export function roofTile() {
  return new T.MeshLambertMaterial({
    map: texture(256, 128, (x, y) => {
      const tile = x + 0.55 * Math.sin(y * 0.46) + 1;
      const column = Math.floor(tile / 6);
      const row = y + (column % 2) * 2;
      const course = Math.floor(row / 5);
      const curve = Math.max(0, Math.sin(Math.PI * ((tile % 6) / 6)));
      const joint = row % 5 === 0 ? 29 : 0;
      const worn = 53 * patina(x, y, 19);
      const soot = 21 * patina(x + 67, y + 29, 8);
      const tone =
        150 + 28 * curve + 45 * grain(column, course) + worn - soot - joint;
      return [tone, tone - 3 + 0.09 * worn, tone - 5 + 0.24 * worn];
    }),
  });
}

export function masonry() {
  return new T.MeshLambertMaterial({
    map: texture(128, 192, (x, y) => {
      const course = Math.floor(y / 10);
      const brick =
        x + (course % 2) * 8 + Math.floor(2.4 * grain(x >> 4, course));
      const joint = brick % 16 === 0 || y % 10 === 0 ? -31 : 0;
      const stone =
        169 +
        52 * grain(Math.floor(brick / 16), course) +
        14 * grain(x, y) +
        22 * patina(x, y, 18);
      return [stone + joint, stone + joint - 3, stone + joint - 9];
    }),
  });
}

export function timberDeck() {
  return new T.MeshLambertMaterial({
    map: texture(256, 64, (x, y) => {
      const board = x >> 3;
      const seam = x % 8;
      const rough = 30 * grain(board, 27) + 23 * patina(x, y / 3, 5);
      const knot = 17 * patina(x, y / 5, 2);
      const edge = seam === 0 ? -55 : seam === 1 ? 15 : 0;
      const tone = 182 + rough - knot + edge;
      return [tone, tone - 8, tone - 15];
    }),
  });
}
