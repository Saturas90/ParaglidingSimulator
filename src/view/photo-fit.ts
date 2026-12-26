import * as T from "three";
import { inside, type Point } from "../sim/area";
import type { OrthoData } from "./ortho-data";

// Prefer the finest covering image, as in the terrain overlay.
// Coordinates are east and north in metres, with row zero in the south.
function* details(
  photos: OrthoData,
  left: number,
  bottom: number,
  right: number,
  top: number,
  limit: number,
) {
  for (let k = photos.length - 1; k >= 0; k--) {
    const photo = photos[k];
    const [west, south, east, north] = photo.coverage;
    const dx = (east - west) / photo.width,
      dy = (north - south) / photo.height;
    if (
      dx <= limit &&
      dy <= limit &&
      left >= west &&
      bottom >= south &&
      right <= east &&
      top <= north
    )
      yield { ...photo, dx, dy };
  }
}

// Use texel centres inside this volume. Sample at most
// 9 x 9 points, skipping courts, green or blue casts and deep shade.
export function roofTint(photos: OrthoData, outline: T.Vector2[][]) {
  const { min, max } = new T.Box2().setFromPoints(outline[0]);
  const rings = outline.map((r) => r.map(({ x, y }): Point => [x, y]));
  for (const photo of details(photos, min.x, min.y, max.x, max.y, 2.4)) {
    const {
      coverage: [west, south],
      pixels,
      width,
      dx,
      dy,
    } = photo;
    const reds: number[] = [],
      greens: number[] = [],
      blues: number[] = [];
    const i0 = Math.ceil((min.x - west) / dx - 0.5),
      i1 = Math.ceil((max.x - west) / dx - 0.5);
    const j0 = Math.ceil((min.y - south) / dy - 0.5),
      j1 = Math.ceil((max.y - south) / dy - 0.5);
    const stride = Math.max(1, Math.ceil(Math.max(i1 - i0, j1 - j0) / 9));
    let samples = 0,
      opaque = 0;
    for (let j = j0 + Math.floor(stride / 2); j < j1; j += stride) {
      for (let i = i0 + Math.floor(stride / 2); i < i1; i += stride) {
        const x = west + (i + 0.5) * dx,
          y = south + (j + 0.5) * dy;
        if (
          !inside(rings[0], x, y) ||
          rings.some((ring, k) => k > 0 && inside(ring, x, y))
        )
          continue;
        samples++;
        const p = 4 * (i + j * width);
        const r = pixels[p],
          g = pixels[p + 1],
          b = pixels[p + 2];
        if (pixels[p + 3] !== 255) continue;
        opaque++;
        if (r < 95 || g > r + 2 || b > g + 8) continue;
        reds.push(r);
        greens.push(g);
        blues.push(b);
      }
    }
    // At a feathered edge use the next covering photo. Reject
    // ambiguous colours in a fully observed roof rather than retrying.
    if (opaque < 4 || opaque * 2 < samples) continue;
    if (reds.length < 4 || reds.length * 2 < samples) return;
    const median = (values: number[]) =>
      values.sort((a, b) => a - b)[Math.floor(values.length / 2)] / 255;
    return new T.Color().setRGB(
      median(reds),
      median(greens),
      median(blues),
      T.SRGBColorSpace,
    );
  }
}

// Within an inferred olive's free space, look for a compact patch of
// darker foliage surrounded by lighter ground. Coarser imagery, gaps,
// straight shadow edges and ambiguous colours leave the row unchanged.
export function fitOlive(
  photos: OrthoData,
  tree: { x: number; y: number; angle: number },
  along: number,
  across: number,
) {
  const { x, y, angle } = tree;
  const photo = details(photos, x - 7, y - 7, x + 7, y + 7, 1).next().value;
  if (!photo) return;
  const {
    pixels,
    width,
    coverage: [west, south],
    dx: step,
    dy,
  } = photo;
  const u = Math.cos(angle),
    v = Math.sin(angle);
  const ew = 4 * Math.round(3.5 / step);
  const ns = 4 * width * Math.round(3.5 / dy);
  const offsets = [ew, -ew, ns, -ns];
  let best = 15,
    bestX = x,
    bestY = y;
  for (let a = -2; a <= 2; a++) {
    for (let b = -1; b <= 1; b++) {
      const da = a * Math.min(0.95, along / 2);
      const db = b * Math.min(1.25, across);
      const px = x + da * u - db * v,
        py = y + da * v + db * u;
      const i = Math.floor((px - west) / step);
      const j = Math.floor((py - south) / dy);
      const p = 4 * (j * width + i);
      if (pixels[p + 3] !== 255) return;
      const green = pixels[p + 1];
      // A dark point alone is often the tree's displaced shadow.
      const leaf = 2 * green - pixels[p] - pixels[p + 2];
      if (
        green < 65 ||
        leaf < 23 ||
        green < pixels[p] + 3 ||
        green < pixels[p + 2] + 10
      )
        continue;
      let score = 0,
        sides = 0;
      for (const offset of offsets) {
        const q = p + offset;
        if (pixels[q + 3] !== 255) return;
        const contrast = pixels[q + 1] - green;
        if (contrast > 9) sides++;
        score += Math.min(45, contrast) / 4;
      }
      score += 0.35 * Math.min(20, leaf - 23) - 2 * (da * da + db * db);
      if (sides >= 3 && score > best) {
        bestX = px;
        bestY = py;
        best = score;
      }
    }
  }
  tree.x = bestX;
  tree.y = bestY;
}
