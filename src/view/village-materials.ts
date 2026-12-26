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

const bayWidth = 80;
const stuccoHeight = 240;

// Pixel bounds of the glazing shared with the mapped facade geometry.
export const windowOpening = {
  left: 31 / bayWidth,
  right: 49 / bayWidth,
  bottom: 0.31,
  top: 0.83,
};

export function stucco(
  storeys: number,
  shutterColor = 0,
  upper = false,
  alpine = false,
) {
  return new T.MeshLambertMaterial({
    map: texture(3 * bayWidth, stuccoHeight, (x, y) => {
      const bay = Math.floor(x / bayWidth);
      const u = (x % bayWidth) / bayWidth;
      const column = Math.abs(u - 0.5);
      const row = y / (stuccoHeight / storeys);
      const floor = Math.floor(row);
      const v = row - floor;
      const tone = 8 * grain(x, y) + 17 * patina(x, y, 17);
      const airStain = 11 * patina(x, y, 52);
      const door = !upper && floor === 0 && bay === 1;
      const full = (bay === 2 && floor % 2 === 0) || (bay === 1 && floor === 2);

      if (door && column < 0.25 && v < 0.86) {
        const rise = Math.max(0, v - 0.68) / 0.18;
        const arch = Math.hypot(column / 0.25, rise);
        if (arch < 1) {
          if (arch > 0.82) {
            const joint =
              v > 0.68 && Math.floor(10 * Math.atan2(rise, u - 0.5)) % 3 === 0;
            const stone = 170 + tone - (joint ? 21 : 0);
            return [stone, stone - 8, stone - 20];
          }
          if (column < 0.015 || v < 0.05 || arch > 0.76) return [62, 46, 37];
          const wood = 72 + tone + (x % 6 === 0 ? 8 : 0);
          return [wood + 24, wood, wood - 13];
        }
      } else if (!door) {
        const { left, right, bottom, top } = windowOpening;
        const shutters = column < (full ? 0.25 : bay === 0 ? 0.29 : 0.34);
        if (v > 0.252 && v <= bottom && column < 0.33) {
          const sill = v > 0.276 ? 212 + tone : 165 + tone;
          return [sill, sill - 8, sill - 20];
        }
        if (v > bottom && v < top && shutters) {
          const glass = u > left && u < right;
          if (glass && !full) {
            if (column < 0.015 || Math.abs(v - 0.585) < 0.019)
              return [143, 126, 104];
            const reveal = Math.min(u - left, right - u, top - v);
            if (reveal < 0.015) return [48, 47, 42];
            const curtain = bay === 1 && u > 0.54;
            const reflection = curtain
              ? 94 + tone
              : 30 + 28 * (1 - v) + 16 * patina(x + 97, y, 5);
            return [
              reflection + (curtain ? 13 : -4),
              reflection + 1,
              reflection + (curtain ? -10 : 9),
            ];
          }
          const board = (y + bay + floor) % 4;
          const wood = (board === 0 ? 49 : board === 1 ? 76 : 64) + tone;
          if (full && column < 0.017) return [59, 58, 46];
          if (shutterColor) return [wood + 14, wood - 1, wood - 12];
          if (bay === 1) return [wood - 9, wood + 13, wood + 20];
          return [wood - 12, wood + 16, wood - 1];
        }
        if (v >= top && v < 0.868 && column < (bay === 1 ? 0.33 : 0.28))
          return [204 + tone, 196 + tone, 183 + tone];
      }
      // Vertical larch boards and continuous sill beams on the upper floor.
      if (alpine && (upper || floor === storeys - 1)) {
        const seam = x % 5 === 0;
        const beam = v < 0.11 || v > 0.91;
        const board =
          123 +
          35 * grain(Math.floor(x / 5), floor) +
          tone -
          (beam ? 47 : seam ? 32 : 0);
        return [board, board * 0.76, board * 0.55];
      }
      // Lime render is warmer beside wet masonry and darker below each
      // sill and where the wall meets the sheltered underside of the roof.
      const plinth = !upper && floor === 0 && v < 0.17;
      if (plinth) {
        const course = Math.floor(y / 7);
        const block = x + (course % 2) * 11;
        const joint = block % 22 < 2 || y % 7 === 0;
        const ashlar = 194 + 20 * grain(block >> 3, course) - (joint ? 26 : 0);
        return [ashlar, ashlar - 4, ashlar - 11];
      }
      const damp = upper ? 0 : 33 * (1 - T.MathUtils.smoothstep(y, 4, 43));
      const eave =
        44 * T.MathUtils.smoothstep(y, 0.925 * stuccoHeight, stuccoHeight);
      const drip = !door
        ? 20 *
          (1 - T.MathUtils.smoothstep(column, 0.26, 0.37)) *
          T.MathUtils.smoothstep(v, 0.12, 0.245) *
          (v < 0.252 ? 1 : 0)
        : 0;
      const shaded = 225 + tone - damp - eave - drip - airStain;
      return [shaded, shaded, shaded - 4];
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
  const columns = 32;
  const courses = 16;
  const width = columns * 10;
  const height = courses * 12;
  const material = new T.MeshLambertMaterial({
    map: texture(width, height, (x, y) => {
      // Over-and-under clay tiles. The crowns run downhill and the dark
      // lip marks the overlap of two courses, rather than a masonry joint.
      const tile = x / 10;
      const column = Math.floor(tile);
      const wave = 0.9 * Math.sin(2 * Math.PI * tile);
      const stagger = 1.6 * (grain(column, 29) - 0.5);
      const row = T.MathUtils.euclideanModulo(y + wave + stagger, height);
      const course = Math.floor(row / 12);
      const run = (row % 12) / 12;
      const crown = Math.abs(tile - column - (0.44 + 0.08 * run));
      const curve = 26 * (1 - T.MathUtils.smoothstep(crown, 0.02, 0.45));
      const trough = 19 * T.MathUtils.smoothstep(crown, 0.28, 0.54);
      const lip =
        26 * (1 - T.MathUtils.smoothstep(run, 0.012, 0.16)) * (1 - crown);
      const repair = grain(column + 13, course);
      const patch = patina(x, y, 41);
      const salt = 15 * patina(x + 73, y + 22, 16);
      const tone =
        170 +
        curve -
        trough -
        lip +
        18 * repair +
        32 * patch -
        12 * (1 - T.MathUtils.smoothstep(repair, 0, 0.11)) +
        6 * grain(x, y) +
        salt;
      const pale = salt * 0.45 + 11 * T.MathUtils.smoothstep(repair, 0.89, 1);
      return [tone, tone - 3 + pale, tone - 9 + 1.55 * pale];
    }),
  });
  material.map!.wrapS = material.map!.wrapT = T.RepeatWrapping;
  return material;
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
