import * as T from "three";

type SurfaceSample = readonly [height: number, tone: number, roughness: number];
type Surface = (u: number, v: number) => SurfaceSample;
type Fold = readonly [
  u: number,
  v: number,
  length: number,
  width: number,
  slope: number,
  bend: number,
  depth: number,
];

const sleeveFolds: readonly Fold[] = [
  [0.98, 0.2, 0.17, 0.02, -0.57, 0.073, 0.88],
  [0.15, 0.29, 0.13, 0.017, 0.53, -0.061, 0.61],
  [0.39, 0.17, 0.16, 0.018, 0.48, 0.101, 0.64],
  [0.58, 0.37, 0.17, 0.028, -0.23, -0.092, 0.75],
  [0.03, 0.52, 0.22, 0.025, 0.42, 0.088, 0.93],
  [0.22, 0.58, 0.1, 0.012, -0.55, -0.047, 0.62],
  [0.21, 0.46, 0.12, 0.018, 0.48, 0.035, 0.61],
  [0.28, 0.51, 0.116, 0.029, -0.75, -0.025, 0.86],
  [0.26, 0.59, 0.14, 0.022, -0.58, 0.019, 0.94],
  [0.7, 0.42, 0.086, 0.019, 0.56, 0.04, 0.65],
  [0.79, 0.5, 0.12, 0.029, -0.47, 0.066, 0.61],
  [0.71, 0.47, 0.11, 0.019, 0.53, -0.054, 0.85],
  [0.17, 0.69, 0.14, 0.025, 0.64, -0.083, 1.03],
  [0.13, 0.76, 0.093, 0.014, 0.68, 0.036, 0.8],
  [0.18, 0.83, 0.11, 0.023, -0.48, -0.078, 0.84],
  [0.72, 0.68, 0.18, 0.02, -0.47, 0.062, 0.91],
  [0.87, 0.64, 0.15, 0.026, -0.64, -0.09, 1.03],
  [0.81, 0.74, 0.085, 0.017, -0.72, 0.045, 0.78],
  [0.93, 0.81, 0.15, 0.017, 0.54, -0.063, 0.83],
  [0.82, 0.88, 0.13, 0.026, 0.49, -0.058, 0.94],
  [0.32, 0.84, 0.21, 0.021, 0.24, 0.053, 0.92],
  [0.22, 0.89, 0.12, 0.015, 0.51, 0.037, 0.63],
  [0.46, 0.93, 0.09, 0.012, -0.42, 0.033, 0.43],
];

const trouserFolds: readonly Fold[] = [
  [0.16, 0.27, 0.22, 0.038, -0.49, -0.095, 0.55],
  [0.57, 0.42, 0.28, 0.038, 0.39, 0.075, 0.51],
  [0.92, 0.59, 0.23, 0.034, -0.26, 0.044, 0.57],
  [0.12, 0.77, 0.16, 0.024, -0.27, -0.056, 0.64],
  [0.77, 0.91, 0.26, 0.035, 0.32, -0.068, 0.85],
];

const flexFolds: readonly Fold[] = [
  [0.98, 0.43, 0.29, 0.038, -0.28, 0.075, 0.33],
  [0.86, 0.55, 0.18, 0.024, -0.24, -0.046, 0.29],
  [0.4, 0.78, 0.18, 0.031, 0.34, 0.049, 0.34],
];

const circle = 2 * Math.PI;
const wrap = (index: number, size: number) => (index + size) % size;
const period = (offset: number) => offset - Math.round(offset);

function hash(x: number, y: number, seed: number) {
  let word = Math.imul(x + seed, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77);
  word = Math.imul(word ^ (word >>> 16), 0x7feb352d);
  return ((word ^ (word >>> 15)) >>> 0) / 0xffffffff;
}

function noise(
  u: number,
  v: number,
  columns: number,
  rows: number,
  seed: number,
) {
  const i = Math.floor(u * columns);
  const j = Math.floor(v * rows);
  const x = u * columns - i;
  const y = v * rows - j;
  const s = x * x * (3 - 2 * x);
  const t = y * y * (3 - 2 * y);
  const right = wrap(i + 1, columns);
  const top = wrap(j + 1, rows);
  const a = T.MathUtils.lerp(hash(i, j, seed), hash(right, j, seed), s);
  const b = T.MathUtils.lerp(hash(i, top, seed), hash(right, top, seed), s);
  return T.MathUtils.lerp(a, b, t);
}

// Each fold tapers along its own curved ridge into the surrounding fabric.
function foldsAt(u: number, v: number, folds: readonly Fold[]) {
  let height = 0;
  let shadow = 0;
  for (const [x, y, length, width, slope, bend, depth] of folds) {
    const across = period(u - x);
    const along = across / length;
    if (Math.abs(along) >= 1) continue;
    const envelope = (1 - along * along) ** 2;
    const distance = period(v - y - slope * across - bend * along ** 2);
    const d = distance / (width * (0.32 + 0.68 * envelope));
    if (Math.abs(d) > 4) continue;
    const ridge = Math.exp(-(((d - 0.38) / 0.81) ** 2));
    const trough = Math.exp(-(((d + 0.58) / 0.46) ** 2));
    height += 0.017 * depth * envelope * (ridge - trough * 0.74);
    shadow += depth * envelope * trough;
  }
  return { height, shadow };
}

function textile(
  folds: readonly Fold[],
  columns: number,
  rows: number,
  seed: number,
): Surface {
  return (u, v) => {
    const yarn = noise(u, v, 19, 17, seed);
    const dye = noise(u, v, 6, 9, seed + 2);
    const fibers = noise(u, v, 173, 41, seed + 5);
    const warp = Math.cos(circle * (u * columns + yarn * 0.58));
    const weft = Math.cos(circle * (v * rows + yarn * 0.45 + u * 9));
    const threads = warp * (0.52 + 0.16 * weft) + 0.25 * weft;
    const folding = foldsAt(u, v + (yarn - 0.5) * 0.011, folds);
    return [
      folding.height +
        0.00021 * threads +
        0.00031 * fibers +
        (yarn - 0.5) * 0.00085,
      0.91 +
        0.069 * dye +
        0.014 * fibers +
        0.009 * threads -
        0.18 * folding.shadow,
      0.79 + 0.1 * yarn + 0.09 * dye + 0.06 * folding.shadow,
    ];
  };
}

// A narrow sewn facing flanks the high-stretch patch over each knee.
function kneePanels(): Surface {
  const base = textile(trouserFolds, 48, 53, 67);
  return (u, v) => {
    const [relief, dye, roughness] = base(u, v);
    const seam = Math.min(u, 1 - u) - 0.158 + 0.018 * Math.cos(circle * v);
    const fade = Math.sin(v * Math.PI) ** 2;
    const welt = Math.max(0, 1 - Math.abs(seam) * 36) * fade;
    const stitches =
      Math.max(0, 1 - Math.abs(Math.abs(seam) - 0.022) * 164) * fade;
    const thread = stitches * (0.5 + 0.5 * Math.cos(v * circle * 43));
    return [
      relief - 0.006 * welt + 0.002 * thread,
      dye * (1 - 0.5 * welt + 0.27 * thread),
      roughness - 0.24 * welt,
    ];
  };
}

function hide(columns: number, rows: number, seed: number): Surface {
  const grain = Array.from({ length: columns * rows }, (_, i) => {
    const x = i % columns;
    const y = Math.floor(i / columns);
    return [0.15 + 0.7 * hash(x, y, seed), 0.15 + 0.7 * hash(x, y, seed + 1)];
  });
  return (u, v) => {
    const x = u * columns;
    const y = v * rows;
    const i = Math.floor(x);
    const j = Math.floor(y);
    let nearest = Infinity;
    let neighbor = Infinity;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const [gx, gy] =
          grain[wrap(j + dy, rows) * columns + wrap(i + dx, columns)];
        const distance = (x - (i + dx + gx)) ** 2 + (y - (j + dy + gy)) ** 2;
        if (distance < nearest) {
          neighbor = nearest;
          nearest = distance;
        } else {
          neighbor = Math.min(neighbor, distance);
        }
      }
    }
    const pores = T.MathUtils.smoothstep(neighbor - nearest, 0.01, 0.47);
    const grainTone = noise(u, v, 19, 17, seed + 3);
    const wear = noise(u, v, 5, 7, seed + 4);
    const micro = noise(u, v, 116, 113, seed + 5);
    const flex = foldsAt(u, v, flexFolds);
    return [
      0.00105 * pores + 0.00046 * micro + 0.65 * flex.height,
      0.84 +
        0.071 * grainTone +
        0.086 * wear +
        0.047 * pores -
        0.12 * flex.shadow,
      0.67 + 0.17 * grainTone + 0.11 * (1 - pores) + 0.04 * micro,
    ];
  };
}

// Raised rubber pebbles on the palm side, in staggered rows.
function pebbles(columns: number, rows: number, seed: number): Surface {
  return (u, v) => {
    const row = v * rows;
    let height = 0;
    for (let j = Math.floor(row) - 1; j <= Math.floor(row) + 1; j++) {
      const shift = wrap(j, 2) / 2;
      const column = u * columns - shift;
      for (let i = Math.floor(column) - 1; i <= Math.floor(column) + 1; i++) {
        const a = hash(wrap(i, columns), wrap(j, rows), seed) - 0.5;
        const b = hash(wrap(i, columns), wrap(j, rows), seed + 1) - 0.5;
        const dx = column - i - 0.5 - 0.22 * a;
        const dy = row - j - 0.5 - 0.22 * b;
        height = Math.max(height, 1 - (dx * dx * 1.05 + dy * dy * 1.5) * 3.6);
      }
    }
    const dome = Math.sqrt(Math.max(0, height));
    const wear = noise(u, v, 5, 7, seed + 2);
    return [0.0085 * dome, 0.62 + 0.3 * dome + 0.08 * wear, 0.94 - 0.3 * dome];
  };
}

function tile(
  bytes: Uint8Array,
  size: number,
  colorSpace: T.ColorSpace = T.NoColorSpace,
) {
  const texture = new T.DataTexture(bytes, size, size);
  texture.colorSpace = colorSpace;
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function put(
  bytes: Uint8Array,
  offset: number,
  r: number,
  g: number,
  b: number,
) {
  bytes[offset] = Math.round(255 * T.MathUtils.clamp(r, 0, 1));
  bytes[offset + 1] = Math.round(255 * T.MathUtils.clamp(g, 0, 1));
  bytes[offset + 2] = Math.round(255 * T.MathUtils.clamp(b, 0, 1));
  bytes[offset + 3] = 255;
}

function surfaceMaps(size: number, sample: Surface) {
  const height = new Float32Array(size * size);
  const diffuse = new Uint8Array(height.length * 4);
  const roughness = new Uint8Array(diffuse.length);
  const normals = new Uint8Array(diffuse.length);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const index = y * size + x;
      const [relief, tone, rough] = sample((x + 0.5) / size, (y + 0.5) / size);
      height[index] = relief;
      put(diffuse, index * 4, tone, tone, tone);
      put(roughness, index * 4, rough, rough, rough);
    }
  }
  // Central differences wrap across both texture boundaries, including the
  // U seam of cylindrical sleeves, gloves and boots.
  for (let y = 0; y < size; y++) {
    const row = y * size;
    const below = wrap(y - 1, size) * size;
    const above = wrap(y + 1, size) * size;
    for (let x = 0; x < size; x++) {
      const dx =
        (height[row + wrap(x - 1, size)] - height[row + wrap(x + 1, size)]) *
        size *
        0.5;
      const dy = (height[below + x] - height[above + x]) * size * 0.5;
      const inverse = 0.5 / Math.hypot(dx, dy, 1);
      put(
        normals,
        (row + x) * 4,
        0.5 + dx * inverse,
        0.5 + dy * inverse,
        0.5 + inverse,
      );
    }
  }
  return {
    map: tile(diffuse, size, T.SRGBColorSpace),
    normalMap: tile(normals, size),
    roughnessMap: tile(roughness, size),
  };
}

type Maps = ReturnType<typeof surfaceMaps>;

// Meshes use independent materials and share the textures across pilot instances.
let swatches: ReturnType<typeof createSwatches> | undefined;

function createSwatches() {
  const lacquer = surfaceMaps(128, (u, v) => {
    const peel = noise(u, v, 43, 41, 106);
    return [peel * 0.00028, 1, 0.86 + 0.13 * peel];
  });
  return {
    jacket: surfaceMaps(512, textile(sleeveFolds, 106, 88, 17)),
    stretch: surfaceMaps(256, textile([], 47, 59, 73)),
    knee: surfaceMaps(256, kneePanels()),
    pants: surfaceMaps(256, textile(trouserFolds, 61, 43, 47)),
    grip: surfaceMaps(256, hide(61, 49, 87)),
    pebble: surfaceMaps(256, pebbles(20, 20, 131)),
    leather: surfaceMaps(256, hide(55, 68, 25)),
    shell: { normalMap: lacquer.normalMap, roughnessMap: lacquer.roughnessMap },
  };
}

function material(
  maps: Maps,
  color: number,
  roughness: number,
  relief: number,
  vertexColors = false,
) {
  return new T.MeshStandardMaterial({
    ...maps,
    color,
    roughness,
    normalScale: new T.Vector2(relief, relief),
    vertexColors,
  });
}

export function pilotFabrics(reflection: T.Texture) {
  const { jacket, stretch, knee, pants, grip, pebble, leather, shell } =
    (swatches ??= createSwatches());
  return {
    jacket: material(jacket, 0x147f9f, 0.88, 1),
    jacketPanels: material(jacket, 0x147f9f, 0.88, 1.12, true),
    jacketTrim: material(stretch, 0x226982, 0.94, 0.69),
    cuff: material(stretch, 0x2a7087, 0.99, 0.86, true),
    pants: material(pants, 0x54545d, 0.98, 0.83, true),
    knee: material(knee, 0x56575f, 1, 0.95, true),
    glove: material(grip, 0x353639, 0.94, 0.91),
    grip: material(grip, 0x393a3e, 0.9, 0.8, true),
    gloveShell: material(stretch, 0x3b3b3c, 0.97, 1.7, true),
    pebble: material(pebble, 0x3d3b39, 0.92, 0.8, true),
    leather: material(leather, 0x8b8370, 0.94, 0.93, true),
    sole: material(stretch, 0x514b42, 1, 0.48),
    lace: material(stretch, 0xcdbb8a, 1, 0.52),
    shell: new T.MeshPhysicalMaterial({
      ...shell,
      color: 0xf7f5ea,
      roughness: 0.39,
      clearcoat: 0.48,
      clearcoatRoughness: 0.23,
      envMap: reflection,
      envMapIntensity: 0.48,
    }),
    visor: new T.MeshPhysicalMaterial({
      color: 0x253945,
      roughness: 0.25,
      metalness: 0.24,
      clearcoat: 0.74,
      clearcoatRoughness: 0.18,
      envMap: reflection,
      envMapIntensity: 0.79,
    }),
  };
}
