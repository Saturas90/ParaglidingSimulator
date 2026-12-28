import { contains, type Terrain } from "../sim/area";
import { areaInfo } from "../areas";
import type { Frame } from "../sim/session";
import { columnLift, depth } from "../sim/thermal-day";
import { rimRatio, thermalVelocity } from "../sim/thermals";

// Each view has its own moving window. Height and air are sampled on the
// same grid so neither thermal cores nor their rims bleed through mountains.
export function terrainMap(w: Terrain, relief = false) {
  const map = document.createElement("canvas"),
    mc = map.getContext("2d")!;
  map.width = map.height = 288;
  const heights = new Float32Array(map.width * map.height);
  const overlay = document.createElement("canvas");
  overlay.width = overlay.height = map.width;
  const weather = overlay.getContext("2d")!;
  const pixels = weather.createImageData(map.width, map.height);
  const lift = new Float32Array(heights.length),
    sink = new Float32Array(heights.length),
    outline = new Uint8Array(heights.length);
  let painted = { x: NaN, y: 0, zoom: 0, time: 0 };
  let ox = Infinity,
    oy = 0,
    zoom = 0;
  function paintMap(x: number, y: number, r: number) {
    ox = x;
    oy = y;
    zoom = r;
    const img = mc.createImageData(288, 288);
    for (let row = 0; row < 288; row++)
      for (let col = 0; col < 288; col++) {
        const east = x + (col - 144) * r,
          north = y - (row - 144) * r;
        const k = row * map.width + col;
        if (relief && !contains(w.grids.at(-1)!, east, north)) {
          heights[k] = Infinity;
          img.data.set([58, 77, 82, 255], k * 4);
          continue;
        }
        const g = w.surface(east, north);
        heights[k] = g.height;
        if (relief) {
          const shade = 0.94 - 0.43 * g.normal.x + 0.34 * g.normal.y;
          const base = areaInfo(w.area.id)?.lowland ?? 0;
          const band = Math.max(0, Math.min(1, (g.height - base) / 2000));
          const level = Math.floor(g.height / 100);
          const contour =
            (col > 0 && Math.floor(heights[k - 1] / 100) !== level) ||
            (row > 0 && Math.floor(heights[k - map.width] / 100) !== level);
          const light = shade * (contour ? 0.82 : 1);
          img.data.set(
            g.water
              ? [37, 115, 157, 255]
              : [
                  (127 + 107 * band) * light,
                  (175 + 31 * band) * light,
                  (126 + 36 * band) * light,
                  255,
                ],
            k * 4,
          );
          continue;
        }
        const a =
          0.8 -
          g.normal.x * 0.38 +
          g.normal.y * 0.26 +
          0.13 * Math.cos(g.height / 7);
        const rgb = g.water ? [25, 94, 125] : [120 * a, 150 * a, 86 * a];
        img.data.set([...rgb, 255], (row * 288 + col) * 4);
      }
    mc.putImageData(img, 0, 0);
  }
  // Use the terrain raster to clip the horizontal slice to air. Sum the
  // same contributions as the wing before colouring overlapping bubbles.
  function paintThermals(s: Frame) {
    // Sustained thermals change slowly. Four slices a second are enough.
    const time = Math.floor(s.tick / 30);
    if (
      painted.x === ox &&
      painted.y === oy &&
      painted.zoom === zoom &&
      painted.time === time
    )
      return;
    painted = { x: ox, y: oy, zoom, time };
    for (const field of [lift, sink, outline, pixels.data]) field.fill(0);
    const p = { x: 0, y: 0, z: s.wing.z };
    for (const cell of s.cells) {
      const x = 144 + (cell.x - ox) / zoom,
        y = 144 - (cell.y - oy) / zoom;
      const { shape } = cell;
      const r = (shape?.reach ?? cell.radius * rimRatio) / zoom;
      const cut = [cell];
      for (
        let row = Math.max(0, Math.ceil(y - r));
        row <= y + r && row < map.height;
        row++
      ) {
        p.y = oy - (row - 144) * zoom;
        for (
          let col = Math.max(0, Math.ceil(x - r));
          col <= x + r && col < map.width;
          col++
        ) {
          const i = row * map.width + col;
          if (heights[i] > p.z) continue;
          p.x = ox + (col - 144) * zoom;
          if (!shape) lift[i] += thermalVelocity(cut, p);
          else {
            const up = columnLift(cell, shape, p.x, p.y);
            lift[i] = Math.max(lift[i], up);
            sink[i] = Math.min(sink[i], up);
            const inside = 1 - depth(cell, shape, p.x, p.y);
            if (inside > 0 && inside * cell.radius < 1.6 * zoom) outline[i] = 1;
          }
        }
      }
    }
    for (let i = 0; i < lift.length; i++) {
      const up = lift[i] + sink[i] / (1 + lift[i]);
      const k = 4 * i;
      if (outline[i]) {
        pixels.data.set([0, 255, 222, 235], k);
        continue;
      }
      if (!up) continue;
      pixels.data[k] = up > 0 ? 16 : 255;
      pixels.data[k + 1] = up > 0 ? 230 : 132;
      pixels.data[k + 2] = up > 0 ? 192 : 32;
      pixels.data[k + 3] =
        190 * Math.sqrt(Math.min(1, Math.abs(up) / (up > 0 ? 1.5 : 0.45)));
    }
    weather.putImageData(pixels, 0, 0);
  }
  return (
    s: Frame,
    x: number,
    y: number,
    m: number,
    thermals: boolean,
    exact = false,
  ) => {
    if (zoom !== m || Math.hypot(ox - x, oy - y) > (exact ? 0 : m * 34))
      paintMap(x, y, m);
    const show = thermals && s.cells.length > 0;
    if (show) paintThermals(s);
    return { map, overlay: show ? overlay : undefined, ox, oy };
  };
}
