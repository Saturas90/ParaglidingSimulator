import manifest from "../../tools/roofs.json";
import partManifest from "../../tools/part-roofs.json";
import partsManifest from "../../tools/parts.json";
import pat from "../../tools/fassa-lidar.json";
import type { BuildingData } from "./building-data";
import type { BuildingPart } from "./part-data";
import { regionOf } from "./regions";

type RoofNode = [number, number, number];
// East, north, perpendicular distance to the eave, all in metres.
// Each counterclockwise face starts with the original oriented eave.
export type Roof = { nodes: RoofNode[]; faces: number[][] };

function valid(condition: boolean): asserts condition {
  if (!condition) throw Error("Invalid roof layer");
}

function side([a, b]: RoofNode, [c, d]: RoofNode, [x, y]: RoofNode) {
  return (c - a) * (y - b) - (d - b) * (x - a);
}

function intersects(a: RoofNode, b: RoofNode, c: RoofNode, d: RoofNode) {
  for (const k of [0, 1]) {
    if (
      Math.max(a[k], b[k]) < Math.min(c[k], d[k]) ||
      Math.max(c[k], d[k]) < Math.min(a[k], b[k])
    )
      return false;
  }
  return (
    side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0
  );
}

// Work in integer millimetres. Each simple face lies strictly to the left
// of the eave, including edges around the clockwise courtyard rings.
function checkPlane(points: RoofNode[]) {
  const [a, b] = points;
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  for (let i = 2; i < points.length; i++) {
    const p = points[i];
    const distance = side(a, b, p) / length;
    valid(distance > 0 && Math.abs(distance - p[2]) <= 1.25);
    for (let j = 1; j < i - 1; j++) {
      valid(
        !intersects(
          points[j],
          points[j + 1],
          p,
          points[(i + 1) % points.length],
        ),
      );
    }
  }
}

export function readRoofs(
  bytes: ArrayBuffer,
  buildings: BuildingData,
): Map<string, Roof> {
  if (buildings.area === pat.area)
    return decode(bytes, buildings.buildings, "osm", pat.layers.roofs.expected);
  const region = regionOf(buildings.area);
  if (region)
    return decode(bytes, buildings.buildings, "osm", region.roofs.expected);
  valid(buildings.area === manifest.area);
  return decode(bytes, buildings.buildings, "ven", manifest.expected);
}

export function readPartRoofs(
  bytes: ArrayBuffer,
  parts: Map<string, BuildingPart[]>,
  area = partsManifest.area,
): Map<string, Roof> {
  if (area === pat.area) {
    valid(
      parts.size === pat.layers.parts.expected.buildings &&
        pat.layers["part-roofs"].sourceSha256 ===
          pat.layers.parts.packageSha256,
    );
    return decode(
      bytes,
      [...parts.values()].flat(),
      "vol",
      pat.layers["part-roofs"].expected,
    );
  }
  valid(
    area === partsManifest.area &&
      partManifest.area === partsManifest.area &&
      partManifest.sourceSha256 === partsManifest.packageSha256 &&
      parts.size === partsManifest.expected.buildings,
  );
  return decode(
    bytes,
    [...parts.values()].flat(),
    "vol",
    partManifest.expected,
  );
}

// ROF1 records follow the already validated buildings.bin or parts.bin. Each
// stores a regional ID, interior nodes and one index chain per ring edge.
function decode(
  bytes: ArrayBuffer,
  footprints: BuildingData["buildings"],
  prefix: "ven" | "vol" | "osm",
  expected: typeof manifest.expected,
): Map<string, Roof> {
  valid(
    bytes.byteLength === expected.bytes && footprints.length === expected.roofs,
  );
  const view = new DataView(bytes);
  valid(view.getUint32(0) === 0x524f4631); // ROF1
  let pos = 4,
    courtyards = 0,
    planes = 0,
    interior = 0;
  const roofs = new Map<string, Roof>();
  for (const { id, rings } of footprints) {
    valid(pos + 8 <= bytes.byteLength && !roofs.has(id));
    const feature = view.getUint32(pos, true);
    const part = view.getUint16(pos + 4, true);
    const count = view.getUint16(pos + 6, true);
    pos += 8;
    valid(
      id === `${prefix}-${feature}-${part}` &&
        count > 0 &&
        count <= 400 &&
        pos + count * 10 <= bytes.byteLength,
    );
    const nodes: RoofNode[] = [];
    // Two courtyard rings can meet at a single eave node. Keep both
    // perimeters and use that same node for all incident ridges.
    const boundary: number[] = [];
    const byPosition = new Map<string, number>();
    for (const ring of rings) {
      valid(ring.length >= 3 && boundary.length + ring.length <= 384);
      for (const [x, y] of ring) {
        const key = x + "," + y;
        const index = byPosition.get(key) ?? nodes.length;
        if (index === nodes.length) {
          byPosition.set(key, index);
          nodes.push([Math.round(x * 1000), Math.round(y * 1000), 0]);
        }
        boundary.push(index);
      }
    }
    const start = nodes.length;
    const xs = nodes.map((p) => p[0]),
      ys = nodes.map((p) => p[1]);
    const west = Math.min(...xs),
      east = Math.max(...xs);
    const south = Math.min(...ys),
      north = Math.max(...ys);
    for (let i = 0; i < count; i++, pos += 10) {
      const x = view.getInt32(pos, true);
      const y = view.getInt32(pos + 4, true);
      const t = view.getUint16(pos + 8, true);
      const prev = nodes[nodes.length - 1];
      valid(
        x > west &&
          x < east &&
          y > south &&
          y < north &&
          t > 0 &&
          (i === 0 || prev[0] < x || (prev[0] === x && prev[1] < y)),
      );
      nodes.push([x, y, t]);
    }
    // Every internal edge must appear exactly once in both directions.
    // Cancelling these edges leaves precisely the footprint and its holes.
    const edges = new Set<number>();
    const used = new Set<number>();
    const faces: number[][] = [];
    const n = nodes.length;
    for (const ring of rings) {
      const first = faces.length;
      for (let i = 0; i < ring.length; i++) {
        valid(pos < bytes.byteLength);
        const size = view.getUint8(pos++);
        valid(size > 0 && size <= 62 && pos + size * 2 <= bytes.byteLength);
        const face = [
          boundary[first + i],
          boundary[first + ((i + 1) % ring.length)],
        ];
        for (let j = 0; j < size; j++, pos += 2) {
          const index = start + view.getUint16(pos, true);
          valid(index < n && !face.includes(index));
          face.push(index);
          used.add(index);
        }
        checkPlane(face.map((k) => nodes[k]));
        for (let j = 1; j < face.length; j++) {
          const key = face[j] * n + face[(j + 1) % face.length];
          valid(!edges.has(key));
          edges.add(key);
        }
        faces.push(face);
      }
    }
    valid(used.size === count);
    for (const key of edges)
      valid(edges.has((key % n) * n + Math.floor(key / n)));
    for (const p of nodes) {
      p[0] /= 1000;
      p[1] /= 1000;
      p[2] /= 1000;
    }
    roofs.set(id, { nodes, faces });
    courtyards += rings.length - 1;
    planes += faces.length;
    interior += count;
  }
  valid(
    pos === bytes.byteLength &&
      roofs.size === expected.roofs &&
      courtyards === expected.courtyards &&
      planes === expected.faces &&
      interior === expected.nodes,
  );
  return roofs;
}
