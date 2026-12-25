import * as T from "three";
import type { Terrain } from "../sim/area";

type Grid = Terrain["grids"][number];

// Use the original height samples for mountain shadows. Recalculate only
// when a different sun direction is selected, never from camera motion.
function gridLight(g: Grid, sun: T.Vector3) {
  const light = new Float32Array(g.nx * g.ny);
  const { nx, ny, step, data } = g;
  const horizontal = Math.hypot(sun.x, sun.z);
  const slope = sun.y / horizontal;
  const offsets = [];
  for (let r = 1; r * step < 3600; r *= 2) {
    const east = Math.round((r * sun.x) / horizontal),
      north = Math.round((-r * sun.z) / horizontal);
    offsets.push({
      east,
      north,
      multiplier: 1 / (10 * step * Math.hypot(east, north)),
    });
  }
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = i + j * nx;
      const h = data[k];
      let horizon = 0;
      for (const { east, north, multiplier } of offsets) {
        const x = i + east,
          y = j + north;
        if (x < 0 || y < 0 || x >= nx || y >= ny) break;
        horizon = Math.max(horizon, (data[x + y * nx] - h) * multiplier);
      }
      let ridge = 0;
      for (const r of [1, 4, 12]) {
        if (i < r || j < r || i + r >= nx || j + r >= ny) continue;
        const sum =
          data[k + r] + data[k - r] + data[k + r * nx] + data[k - r * nx];
        ridge += (4 * h - sum) / (40 * step * r);
      }
      const shade = T.MathUtils.smoothstep(
        horizon,
        slope - 0.045,
        slope + 0.25,
      );
      light[k] =
        (1 + T.MathUtils.clamp(ridge * 0.63, -0.39, 0.22)) * (1 - 0.42 * shade);
    }
  }
  return light;
}

// The fine grid cannot see the same surrounding ridges as the next
// coarser one. Match its interpolated light at the shared edge and fade
// back to the local detail over one coarse cell. Heights stay untouched.
export function reliefLight(grids: Grid[], sun: T.Vector3) {
  const values = grids.map((grid) => gridLight(grid, sun));
  for (let k = grids.length - 2; k >= 0; k--) {
    const g = grids[k],
      outer = grids[k + 1];
    const coarse = values[k + 1],
      fine = values[k];
    const width = outer.step / g.step;
    for (let j = 0; j < g.ny; j++) {
      for (let i = 0; i < g.nx; i++) {
        const edge = Math.min(i, j, g.nx - 1 - i, g.ny - 1 - j);
        if (edge >= width) continue;
        const u = (g.x - outer.x + i * g.step) / outer.step;
        const v = (g.y - outer.y + j * g.step) / outer.step;
        const x = Math.min(Math.floor(u), outer.nx - 2);
        const y = Math.min(Math.floor(v), outer.ny - 2);
        const a = x + y * outer.nx,
          b = a + outer.nx;
        const south = T.MathUtils.lerp(coarse[a], coarse[a + 1], u - x);
        const north = T.MathUtils.lerp(coarse[b], coarse[b + 1], u - x);
        const n = i + j * g.nx;
        fine[n] = T.MathUtils.lerp(
          T.MathUtils.lerp(south, north, v - y),
          fine[n],
          T.MathUtils.smoothstep(edge, 0, width),
        );
      }
    }
  }
  return values;
}

// Seamless scalar maps for limestone, crowns, granular soil and cavities.
// The GPU filters each channel into its mean at grazing angles.
export function reliefTexture() {
  const cells = 32,
    resolution = 32,
    side = cells * resolution;
  let seed = 1403;
  const random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const centres = Array.from({ length: cells * cells }, () => ({
    x: 0.1 + 0.8 * random(),
    y: 0.1 + 0.8 * random(),
    tint: random(),
  }));
  const grainSide = 256;
  const grain = Float32Array.from({ length: grainSide * grainSide }, random);
  const sinX = Float32Array.from({ length: side }, (_, x) =>
    Math.sin((x * 3 * Math.PI * 2) / side),
  );
  const cosY = Float32Array.from({ length: side }, (_, y) =>
    Math.cos((y * 5 * Math.PI * 2) / side),
  );
  const pixels = new Uint8ClampedArray(side * side * 4);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const u = x / resolution + 0.64 * cosY[y] + 0.19 * cosY[(3 * y) % side],
        v = y / resolution + 0.57 * sinX[x] + 0.24 * sinX[(2 * y + x) % side];
      let first = Infinity,
        second = Infinity,
        lit = 0,
        tint = 0;
      for (let j = Math.floor(v) - 1; j <= Math.floor(v) + 1; j++) {
        for (let i = Math.floor(u) - 1; i <= Math.floor(u) + 1; i++) {
          const c =
            centres[((i + cells) % cells) + ((j + cells) % cells) * cells];
          const dx = u - i - c.x,
            dy = v - j - c.y;
          const d = dx * dx + dy * dy;
          if (d < first) {
            second = first;
            first = d;
            lit = 0.62 * dy - 0.78 * dx;
            tint = c.tint;
          } else if (d < second) second = d;
        }
      }
      const seam = T.MathUtils.smoothstep(second - first, 0.011, 0.16);
      const bevel = T.MathUtils.smoothstep(second - first, 0.035, 0.35);
      const gx = x >> 2;
      const gy = y >> 2;
      const tx = (x % 4) / 4;
      const ty = (y % 4) / 4;
      const ix = (gx + 1) % grainSide;
      const iy = ((gy + 1) % grainSide) * grainSide;
      const row = gy * grainSide;
      const grit = T.MathUtils.lerp(
        T.MathUtils.lerp(grain[gx + row], grain[ix + row], tx),
        T.MathUtils.lerp(grain[gx + iy], grain[ix + iy], tx),
        ty,
      );
      const k = 4 * (x + y * side);
      pixels[k] =
        67 + tint * 95 + bevel * 38 + seam * 24 + lit * 46 + 22 * (grit - 0.5);
      pixels[k + 1] =
        158 - 172 * first + lit * 112 + tint * 46 + 52 * (grit - 0.5);
      pixels[k + 2] = 255 * (0.66 * grit + 0.34 * random());
      pixels[k + 3] = 255 * seam;
    }
  }
  const map = new T.DataTexture(new Uint8Array(pixels.buffer), side, side);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 8;
  map.needsUpdate = true;
  return map;
}
