import * as T from "three";

const tau = 2 * Math.PI;
const saturate = (x: number) => T.MathUtils.clamp(x, 0, 1);
const cosine = (t: number) => Math.cos(t * tau);

// Keep diffuse dye in sRGB, with separate linear relief (R) and roughness (G).
// The same two filtered textures serve all the objects cut from one cloth.
function surface(
  w: number,
  h: number,
  height: number,
  paint: (u: number, v: number, grain: number) => number[],
) {
  const dye = new Uint8ClampedArray(w * h * 4);
  const relief = new Uint8ClampedArray(dye.length);
  let seed = 937;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const [r, g, b, depth, roughness] = paint(
        (x + 0.5) / w,
        (y + 0.5) / h,
        seed / 0x80000000 - 1,
      );
      const i = (w * y + x) * 4;
      dye[i] = r;
      dye[i + 1] = g;
      dye[i + 2] = b;
      relief[i] = 255 * depth;
      relief[i + 1] = 255 * roughness;
      dye[i + 3] = relief[i + 3] = 255;
    }
  }
  function texture(pixels: Uint8ClampedArray) {
    const t = new T.DataTexture(new Uint8Array(pixels.buffer), w, h);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.generateMipmaps = true;
    t.minFilter = T.LinearMipmapLinearFilter;
    t.magFilter = T.LinearFilter;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  }
  const map = texture(dye);
  map.colorSpace = T.SRGBColorSpace;
  const data = texture(relief);
  return new T.MeshStandardMaterial({
    map,
    roughness: 1,
    roughnessMap: data,
    bumpMap: data,
    bumpScale: height,
  });
}

// Sewn nylon tape. The selvedge has a denser warp and a recessed channel.
// Box stitches and diagonal bar tacks sit proud of the doubled fabric.
export function webbing() {
  return surface(192, 1024, 0.0015, (u, v, grain) => {
    const x = Math.min(u, 1 - u);
    const stitchX = u + 0.002 * cosine(17 * v);
    const yarn =
      0.55 * cosine(34 * u + 0.02 * cosine(24 * v)) + 0.45 * cosine(69 * u);
    const rib = cosine(201 * v + 0.13 * cosine(3 * u) + 0.08 * yarn);
    const side = saturate((0.146 - x) * 70);
    const ridge = Math.max(0, 1 - Math.abs(x - 0.065) * 19);
    const valley = Math.max(0, 1 - Math.abs(x - 0.14) * 120);
    const wear = 0.48 * cosine(6 * u + 2 * v) + 0.52 * cosine(13 * u - 3 * v);
    const thread = 8 * yarn + rib * (7 - 4 * side) + 5 * grain;
    const shade = 36 + 10 * side + 17 * ridge - 15 * valley + thread + 4 * wear;
    let stitch =
      Math.max(0, 1 - Math.abs(x - 0.082) * 58) *
      saturate(0.7 + 1.65 * cosine(v * 87));
    // Three reinforcement zones, narrower at the folded ends.
    const center = v < 0.26 ? 0.069 : v > 0.75 ? 0.93 : 0.49;
    const size = center === 0.49 ? 0.042 : 0.029;
    const a = Math.abs(stitchX - 0.5) / 0.356;
    const b = Math.abs(v - center) / size;
    const edge = Math.max(a, b);
    const patch = saturate((1.12 - edge) * 12);
    const seam = Math.min(Math.abs(edge - 1), Math.abs(a - b));
    const steps = b > a && Math.abs(edge - 1) < 0.05 ? 8 * a : 6 * b;
    stitch = Math.max(
      stitch,
      patch *
        saturate(1.45 - 19 * seam) *
        saturate(0.64 + 0.82 * cosine(steps)),
    );
    const gold = center === 0.49 && patch > 0;
    const base = shade * (1 - 0.37 * patch);
    const light = stitch * (1 + 0.18 * grain);
    return [
      base + light * (gold ? 204 : 133),
      base + 2 + light * (gold ? 107 : 114),
      base + 4 + light * (gold ? 32 : 94),
      0.37 +
        0.11 * ridge -
        0.1 * valley +
        0.006 * thread +
        0.42 * stitch +
        0.12 * patch,
      0.72 - 0.11 * ridge - 0.19 * stitch + 0.07 * grain - 0.045 * yarn,
    ];
  });
}

function packFabric(pocket = false) {
  return surface(512, 384, 0.003, (u, v, grain) => {
    // The rear of softForm wraps at U=0. Work in unsigned distance from
    // this seam to keep the pocket's paired rows of topstitching continuous.
    const x = Math.min(u, 1 - u);
    const warp = cosine(93 * u);
    const weft = cosine(71 * v);
    const weave = warp * weft + 0.45 * cosine(186 * u) + 0.32 * cosine(142 * v);
    const pull = 0.5 + 0.5 * cosine(5 * u - 3 * v + 0.21 * cosine(3 * v));
    const a = cosine(4 * u + v) + 0.42 * cosine(9 * u - 3 * v);
    const b = cosine(2 * u - 2 * v) + 0.45 * cosine(8 * u - v);
    const crease = cosine(16 * v + 3 * u + 0.24 * a + 0.28 * b);
    // Longer folds stop at the edge of the inset pocket.
    const tension = pocket ? saturate(1 - Math.abs(x - 0.138) * 10) : 0.74;
    const fold = tension * pull * Math.max(0, crease) ** 6;
    let shade = 42 + 7 * weave + 9 * grain + 3 * a + 3 * b - 14 * fold;
    let depth =
      0.56 + 0.065 * weave + 0.04 * grain + 0.05 * a + 0.043 * b - 0.35 * fold;
    let roughness = 0.76 + 0.065 * grain + 0.07 * weave - 0.03 * a;
    if (pocket) {
      // A low-sheen reinforced base under the finer, slightly elastic pocket.
      const y = v - 0.35 - 0.04 * (1 - cosine(u)) - 0.026 * (1 - cosine(2 * u));
      const cord = x - 0.097 - 0.013 * cosine(v - 0.48);
      const groove = Math.abs(Math.min(y, -cord));
      const cap = 1 - T.MathUtils.smoothstep(v, 0.695, 0.72);
      const facing =
        T.MathUtils.smoothstep(y, 0, 0.03) *
        (1 - T.MathUtils.smoothstep(cord, -0.02, 0));
      const needle = cap * saturate(1 - Math.abs(groove - 0.009) * 420);
      const thread =
        needle *
        saturate(0.6 + cosine(Math.abs(y) < Math.abs(cord) ? 101 * u : 72 * v));
      const edge = cap * saturate(1 - groove * 125);
      const pores = Math.max(0, cosine(107 * u) * cosine(79 * v)) ** 2;
      shade += 7 * facing - 13 * pores * facing - 17 * edge + 64 * thread;
      depth +=
        0.12 * facing - 0.12 * pores * facing - 0.28 * edge + 0.18 * thread;
      roughness += 0.1 * facing - 0.13 * edge;
    }
    return [shade, shade + 1, shade + (pocket ? 2 : 5), depth, roughness];
  });
}

// Braided sheathing: two interlacing sets of fibres and a darker tracer.
export function suspensionCords() {
  const sheath = surface(32, 512, 0.00018, (u, v, grain) => {
    const left = cosine(7 * u + 101 * v),
      right = cosine(7 * u - 101 * v);
    const crossing = cosine(3 * u + 39 * v);
    const thread = left * 0.5 + right * 0.5;
    const level =
      221 + 28 * thread + 13 * grain - 51 * saturate((crossing - 0.79) * 6);
    return [
      level,
      level,
      level,
      0.47 + 0.26 * thread,
      0.61 - 0.08 * thread + 0.07 * grain,
    ];
  });
  return [0xffc333, 0xff3d1c, 0x348ab7].map((color) => {
    const line = sheath.clone();
    line.color.setHex(color);
    return line;
  });
}

function cord() {
  return surface(256, 32, 0.00075, (u, v, grain) => {
    const twist = cosine(56 * u - 3 * v) * 0.68 + cosine(56 * u + 3 * v) * 0.32;
    const light = 215 + 26 * twist + 11 * grain;
    return [
      light,
      light,
      light,
      0.53 + 0.26 * twist + 0.06 * grain,
      0.62 - 0.12 * twist,
    ];
  });
}

function hardware(reflection: T.Texture) {
  const steel = surface(128, 128, 0.000035, (u, v, grain) => {
    const brush = cosine(43 * v + 0.033 * cosine(2 * u)) * 0.65 + grain * 0.35;
    const level = 185 + 14 * brush;
    return [
      level,
      level + 9,
      level + 14,
      0.5 + 0.28 * brush,
      0.49 + 0.19 * brush,
    ];
  });
  steel.metalness = 0.91;
  steel.envMap = reflection;
  steel.envMapIntensity = 0.78;
  steel.roughness = 0.44;
  const anodized = steel.clone();
  anodized.color.setHex(0x585e65);
  anodized.metalness = 0.74;
  anodized.roughness = 0.9;
  return { steel, anodized };
}

export function harnessFabrics(reflection: T.Texture) {
  const harness = packFabric();
  const pocket = packFabric(true);
  const panel = harness.clone();
  panel.color.setHex(0xc9c1b6);
  panel.roughness = 0.86;
  const thread = cord();
  thread.color.setHex(0xff822a);
  const stitch = thread.clone();
  stitch.color.setHex(0xb4a68f);
  const zip = surface(512, 32, 0.0016, (u, v, grain) => {
    const tooth = saturate(0.5 + 1.6 * cosine(60 * u + 0.16 * cosine(v)));
    const t = tooth * (0.7 + 0.3 * cosine(2 * v));
    const shade = 21 + 74 * t + 6 * grain;
    return [shade, shade + 1, shade + 3, 0.22 + 0.61 * t, 0.78 - 0.38 * t];
  });
  return {
    harness,
    panel,
    pocket,
    thread,
    stitch,
    zip,
    ...hardware(reflection),
  };
}
