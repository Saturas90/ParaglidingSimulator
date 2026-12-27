import * as T from "three";
import type { Point } from "../sim/area";
import type { VegetationData } from "./vegetation-data";

export type Cover = VegetationData["parcels"][number]["kind"] | "open";
type Edge = { x: number; low: number; high: number; slope: number };
type Slice = { kind: Cover; west: number; east: number; edges: Edge[] };
const band = (y: number) => Math.floor(y / 12);

// Keep exact polygon limits for planting, including interior rings. The same
// scan lines feed a smaller mipmapped image for the terrain at flight height.
export function landCover(data: VegetationData) {
  const [west, south, east, north] = data.coverage;
  const rows = new Map<number, Slice[]>();
  function add(rings: Point[][], kind: Cover) {
    const slices = new Map<number, Slice>();
    for (const ring of rings) {
      let a = ring[ring.length - 1];
      for (const b of ring) {
        const [from, to] = a[1] < b[1] ? [a, b] : [b, a];
        a = b;
        const [x, low] = from;
        const high = to[1];
        if (low === high) continue;
        const edge = { x, low, high, slope: (to[0] - x) / (high - low) };
        for (let j = band(low); j <= band(high); j++) {
          let slice = slices.get(j);
          if (!slice) {
            slice = { kind, west: Infinity, east: -Infinity, edges: [] };
            const row = rows.get(j) ?? [];
            row.push(slice);
            rows.set(j, row);
            slices.set(j, slice);
          }
          slice.west = Math.min(slice.west, x, to[0]);
          slice.east = Math.max(slice.east, x, to[0]);
          slice.edges.push(edge);
        }
      }
    }
  }
  // Surveyed clearings override generic forest noise. A cultivated plot
  // takes precedence at a shared or slightly overlapping woodland edge.
  for (const rings of data.boundary) add(rings, "open");
  for (const cultivated of [false, true])
    for (const { rings, kind } of data.parcels)
      if ((kind === "olive" || kind === "vine") === cultivated)
        add(rings, kind);

  function at(x: number, y: number): Cover | undefined {
    if (x < west || x > east || y < south || y > north) return;
    const row = rows.get(band(y));
    if (!row) return;
    for (let i = row.length - 1; i >= 0; i--) {
      const slice = row[i];
      if (x < slice.west || x > slice.east) continue;
      let inside = false;
      for (const edge of slice.edges)
        if (
          y >= edge.low &&
          y < edge.high &&
          x < edge.x + edge.slope * (y - edge.low)
        )
          inside = !inside;
      if (inside) return slice.kind;
    }
  }

  function texture() {
    // Keep pixels roughly square over the wide Dolomite valley.
    const height = 2048;
    const width = east - west > 20000 ? 4096 : 2048;
    const pixels = new Uint8Array(4 * width * height);
    const column = (x: number) =>
      T.MathUtils.clamp(
        Math.ceil(((x - west) * width) / (east - west) - 0.5),
        0,
        width,
      );
    const cuts: number[] = [];
    for (let j = 0; j < height; j++) {
      const y = south + ((j + 0.5) * (north - south)) / height;
      for (const { kind, edges } of rows.get(band(y)) ?? []) {
        cuts.length = 0;
        for (const edge of edges)
          if (y >= edge.low && y < edge.high)
            cuts.push(column(edge.x + edge.slope * (y - edge.low)));
        cuts.sort((a, b) => a - b);
        for (let k = 1; k < cuts.length; k += 2)
          for (let i = cuts[k - 1]; i < cuts[k]; i++) {
            const p = 4 * (j * width + i);
            pixels[p] = 255;
            pixels[p + 1] = kind === "wood" || kind === "fir" ? 255 : 0;
            pixels[p + 2] = kind === "olive" ? 255 : 0;
            pixels[p + 3] = kind === "vine" ? 255 : 0;
          }
      }
    }
    const image = new T.DataTexture(pixels, width, height);
    image.magFilter = T.LinearFilter;
    image.minFilter = T.LinearMipmapLinearFilter;
    image.generateMipmaps = true;
    image.needsUpdate = true;
    return image;
  }
  return { at, texture };
}
