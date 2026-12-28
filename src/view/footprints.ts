import * as T from "three";
import { areaInfo } from "../areas";
import { center, inside, type Point, type Terrain } from "../sim/area";
import type { Layers } from "./scenery";
import { edgeKey, leanTo, subdivide } from "./volumes";
import type { Roof } from "./roof-data";
import { roofTint } from "./photo-fit";
import type { BuildingData } from "./building-data";
import {
  limewash,
  masonry,
  roofTile,
  stucco,
  timberDeck,
  windowOpening,
} from "./village-materials";

type Footprint = BuildingData["buildings"][number];

function distance(x: number, y: number, a: Point, b: Point) {
  const u = b[0] - a[0],
    v = b[1] - a[1];
  const t = T.MathUtils.clamp(
    ((x - a[0]) * u + (y - a[1]) * v) / (u * u + v * v),
    0,
    1,
  );
  return Math.hypot(x - a[0] - t * u, y - a[1] - t * v);
}

function touches(
  { rings }: Footprint,
  x: number,
  y: number,
  clearance: number,
) {
  if (
    inside(rings[0], x, y) &&
    !rings.slice(1).some((ring) => inside(ring, x, y))
  )
    return true;
  return rings.some((ring) =>
    ring.some(
      (a, i) => distance(x, y, a, ring[(i + 1) % ring.length]) <= clearance,
    ),
  );
}

// Group static faces by neighbourhood and material so a village takes only
// a handful of draws. Keep hard edges between walls and roof planes.
class Faces {
  positions: number[] = [];
  colors: number[] = [];
  uv: number[] = [];
  indices: number[] = [];
  add(p: T.Vector2, height: number, color: T.Color, u: number, v: number) {
    this.positions.push(p.x, height, -p.y);
    this.colors.push(color.r, color.g, color.b);
    this.uv.push(u, v);
  }
  wall(
    a: T.Vector2,
    b: T.Vector2,
    low: number,
    top: number,
    color: T.Color,
    u0: number,
    u1: number,
    v: number,
    baseTint = color,
    v0 = 0,
  ) {
    const i = this.positions.length / 3;
    this.add(a, low, baseTint, u0, v0);
    this.add(b, low, baseTint, u1, v0);
    this.add(b, top, color, u1, v);
    this.add(a, top, color, u0, v);
    this.indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  mesh(material: T.MeshLambertMaterial) {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.positions, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(this.colors, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    // One static transform per sector, shared with the existing lake pass.
    const mesh = new T.InstancedMesh(g, material, 1);
    mesh.receiveShadow = mesh.castShadow = true;
    return mesh;
  }
}

// Build the middle storey's openings in the wall batch. A narrow web,
// corner or courtyard can make an inset unsafe, so check the back of each
// opening against its volume before adding the jambs, head and stone sill.
function recessedStorey(
  plaster: Faces,
  reveal: Faces,
  a: T.Vector2,
  b: T.Vector2,
  outline: Point[],
  low: number,
  high: number,
  paint: T.Color,
  levels: number,
  bays: number,
  phase: number,
) {
  const edge = b.clone().sub(a);
  const inward = new T.Vector2(-edge.y, edge.x).setLength(0.135);
  const dy = (high - low) / levels;
  const bottom = (1 + windowOpening.bottom) / levels;
  const top = (1 + windowOpening.top) / levels;
  const y0 = low + (1 + windowOpening.bottom) * dy;
  const y1 = low + (1 + windowOpening.top) * dy;
  function plasterPanel(
    from: number,
    to: number,
    y0: number,
    y1: number,
    v0: number,
    v1: number,
  ) {
    plaster.wall(
      a.clone().addScaledVector(edge, from / bays),
      a.clone().addScaledVector(edge, to / bays),
      y0,
      y1,
      paint,
      (phase + from) / 3,
      (phase + to) / 3,
      v1,
      paint,
      v0,
    );
  }
  const shade = paint.clone().multiplyScalar(0.63);
  const stone = new T.Color(0xcabda6);
  for (let bay = 0; bay < bays; bay++) {
    const left = bay + windowOpening.left;
    const right = bay + windowOpening.right;
    const p = a.clone().addScaledVector(edge, left / bays);
    const q = a.clone().addScaledVector(edge, right / bays);
    const back = p.clone().add(inward);
    const far = q.clone().add(inward);
    const safe = [back, far].every(({ x, y }) => inside(outline, x, y));
    if (!safe) {
      plasterPanel(bay, bay + 1, low, high, 0, 1);
      continue;
    }
    plasterPanel(bay, left, low, high, 0, 1);
    plasterPanel(right, bay + 1, low, high, 0, 1);
    plasterPanel(left, right, low, y0, 0, bottom);
    plasterPanel(left, right, y1, high, top, 1);
    plaster.wall(
      back,
      far,
      y0,
      y1,
      paint,
      (phase + left) / 3,
      (phase + right) / 3,
      top,
      paint,
      bottom,
    );
    reveal.wall(p, back, y0, y1, shade, 0, 0.026, (y1 - y0) / 5);
    reveal.wall(far, q, y0, y1, shade, 0, 0.026, (y1 - y0) / 5);
    for (const [y, outline, color] of [
      [y0, [p, q, far, back], stone],
      [y1, [q, p, back, far], shade],
    ] as const) {
      const first = reveal.positions.length / 3;
      for (const point of outline)
        reveal.add(point, y, color, point.x / 5, point.y / 5);
      reveal.indices.push(
        first,
        first + 1,
        first + 2,
        first,
        first + 2,
        first + 3,
      );
    }
  }
}
// Recess a timber gallery into one long facade. Keep its rails and floor
// within the mapped outline so that paths and neighbouring houses stay clear.
function gallery(
  wall: Faces,
  timber: Faces,
  a: T.Vector2,
  b: T.Vector2,
  outline: Point[],
  floor: number,
  cornice: number,
  levels: number,
  bays: number,
  phase: number,
  paint: T.Color,
  wood: T.Color,
) {
  const edge = b.clone().sub(a);
  const inset = new T.Vector2(-edge.y, edge.x).setLength(0.96);
  const p = a.clone().lerp(b, 1 / bays),
    q = b.clone().lerp(a, 1 / bays);
  const back = p.clone().add(inset),
    far = q.clone().add(inset);
  const dy = (cornice - floor) / levels,
    sill = floor + dy,
    top = sill + dy;
  const u = phase / 3,
    v = (phase + bays) / 3;
  if (![back, far].every((point) => inside(outline, point.x, point.y)))
    return wall.wall(a, b, floor, cornice, paint, u, v, 1);
  wall.wall(a, b, floor, sill, paint, u, v, 1 / levels);
  if (levels > 2)
    wall.wall(a, b, top, cornice, paint, u, v, 1, paint, 2 / levels);
  const shadow = paint.clone().multiplyScalar(0.57);
  for (const [left, right, x, y, tint] of [
    [a, p, u, u + 1 / 3, paint],
    [q, b, v - 1 / 3, v, paint],
    [back, far, u + 1 / 3, v - 1 / 3, shadow],
  ] as const)
    wall.wall(left, right, sill, top, tint, x, y, 2 / levels, tint, 1 / levels);
  timber.wall(p, back, sill, top, wood, 0, 0.2, 1);
  timber.wall(far, q, sill, top, wood, 0, 0.2, 1);
  const span = p.distanceTo(q) / 5;
  for (const [z, corners] of [
    [sill, [p, q, far, back]],
    [top, [back, far, q, p]],
  ] as const) {
    const start = timber.positions.length / 3;
    for (const [i, point] of corners.entries())
      timber.add(point, z, wood, i === 0 || i === 3 ? 0 : span, i < 2 ? 0 : 1);
    timber.indices.push(
      start,
      start + 1,
      start + 2,
      start,
      start + 2,
      start + 3,
    );
  }
  timber.wall(p, q, sill, sill + 0.16, wood, 0, span, 0.1);
  const count = Math.ceil(p.distanceTo(q) / 0.22);
  for (let i = 0; i < count; i++) {
    const from = p.clone().lerp(q, i / count),
      to = p.clone().lerp(q, (i + 0.78) / count);
    timber.wall(from, to, sill + 0.16, sill + 0.94, wood, 0, 0.03, 1);
  }
  timber.wall(p, q, sill + 0.94, sill + 1.05, wood, 0, span, 0.1);
}

// A straight skeleton gives a separate drainage plane for each eave,
// including returns around inner courts. Its time coordinate is the run
// from that eave, so adjacent faces agree exactly along hips and valleys.
function hippedRoof(
  shape: Roof,
  roof: Faces,
  eaves: number,
  tiles: T.Color,
  pitch: number,
) {
  const points = shape.nodes.map(([x, y]) => new T.Vector2(x, y));
  const slope = Math.min(pitch, 5 / Math.max(...shape.nodes.map((p) => p[2])));
  const height = (i: number) => eaves + slope * shape.nodes[i][2];
  const cap = tiles.clone().multiplyScalar(1.25);
  for (const face of shape.faces) {
    const outline = face.map((i) => points[i]);
    const direction = outline[1].clone().sub(outline[0]).normalize();
    const start = roof.positions.length / 3;
    for (const i of face)
      roof.add(
        points[i],
        height(i),
        tiles,
        direction.dot(points[i]) / 8,
        shape.nodes[i][2] / 5,
      );
    for (const tri of T.ShapeUtils.triangulateShape(outline, []))
      roof.indices.push(start + tri[0], start + tri[1], start + tri[2]);

    // Cap convex creases once. In a CCW face these edges run against
    // the eave. Leave concave valley lines clear for drainage.
    for (const [k, i] of face.entries()) {
      const j = face[(k + 1) % face.length];
      if (i >= j || (!shape.nodes[i][2] && !shape.nodes[j][2])) continue;
      const a = points[i],
        b = points[j],
        edge = b.clone().sub(a);
      const length = edge.length();
      if (length < 0.7 || edge.dot(direction) >= 0) continue;
      const side = new T.Vector2(-edge.y, edge.x).multiplyScalar(
        0.105 / length,
      );
      const base = roof.positions.length / 3;
      for (const m of [-1, 0, 1]) {
        const lift = m === 0 ? 0.105 : -0.035;
        roof.add(
          a.clone().addScaledVector(side, m),
          height(i) + lift,
          cap,
          0,
          (m + 1) * 0.025,
        );
        roof.add(
          b.clone().addScaledVector(side, m),
          height(j) + lift,
          cap,
          length / 6,
          (m + 1) * 0.025,
        );
      }
      for (const t of [base, base + 2])
        roof.indices.push(t, t + 1, t + 2, t + 2, t + 1, t + 3);
    }
  }
}

function flatRoof(
  rings: T.Vector2[][],
  roof: Faces,
  eaves: number,
  stone: T.Color,
) {
  const start = roof.positions.length / 3;
  for (const p of rings.flat()) roof.add(p, eaves, stone, p.x / 9, p.y / 12);
  for (const tri of T.ShapeUtils.triangulateShape(rings[0], rings.slice(1)))
    roof.indices.push(start + tri[0], start + tri[1], start + tri[2]);
}

function roofAxes(outer: T.Vector2[]) {
  const direction = new T.Vector2();
  for (const [i, p] of outer.entries()) {
    const b = outer[(i + 1) % outer.length];
    if (p.distanceToSquared(b) > direction.lengthSq())
      direction.subVectors(b, p);
  }
  direction.normalize();
  const lengths = outer.map((p) => direction.dot(p));
  const offsets = outer.map((p) => direction.cross(p));
  return {
    direction,
    length: Math.max(...lengths) - Math.min(...lengths),
    width: Math.max(...offsets) - Math.min(...offsets),
  };
}

function pitchedRoof(
  rings: T.Vector2[][],
  roof: Faces,
  eaves: number,
  color: T.Color,
  direction: T.Vector2,
  pitch: number,
) {
  const outer = rings[0];
  const offsets = outer.map((p) => direction.cross(p));
  const lo = Math.min(...offsets),
    hi = Math.max(...offsets);
  const mid = (lo + hi) / 2,
    slope = Math.min(pitch, 8 / (hi - lo));
  const offset = (p: T.Vector2) => direction.cross(p) - mid;
  const height = (p: T.Vector2) =>
    eaves + slope * ((hi - lo) / 2 - Math.abs(offset(p)));
  function crossing(a: T.Vector2, b: T.Vector2) {
    const x = offset(a),
      y = offset(b);
    if (x * y < 0) return a.clone().lerp(b, x / (x - y));
  }

  // Cut each constrained triangle at the ridge. Both roof halves and the
  // gable ends use the very same intersections, even around courtyard holes.
  const triangles = T.ShapeUtils.triangulateShape(outer, rings.slice(1));
  const points = rings.flat();
  for (const indices of triangles) {
    const triangle = indices.map((i) => points[i]);
    for (const sign of [-1, 1]) {
      const polygon: T.Vector2[] = [];
      for (const [i, a] of triangle.entries()) {
        if (sign * offset(a) >= 0) polygon.push(a);
        const cut = crossing(a, triangle[(i + 1) % 3]);
        if (cut) polygon.push(cut);
      }
      if (polygon.length < 3) continue;
      const start = roof.positions.length / 3;
      for (const p of polygon)
        roof.add(
          p,
          height(p),
          color,
          direction.dot(p) / 8,
          ((hi - lo) / 2 - Math.abs(offset(p))) / 5,
        );
      for (let j = 2; j < polygon.length; j++)
        roof.indices.push(start, start + j - 1, start + j);
    }
  }
  return { height, crossing };
}

// Paint contact shade into the existing vertices. The higher wall must
// actually border this roof, so a separate lane or court stays open.
function shadeJunctions(
  roof: Faces,
  start: number,
  rings: T.Vector2[][],
  sides: Map<string, number>,
  eaves: number,
) {
  const seams = [];
  for (const ring of rings)
    for (const [i, a] of ring.entries()) {
      const b = ring[(i + 1) % ring.length],
        top = sides.get(edgeKey(b, a));
      if (top !== undefined && top > eaves + 0.15)
        seams.push({ a: a.toArray(), b: b.toArray(), top });
    }
  if (!seams.length) return;
  const { positions: p, colors } = roof;
  for (let i = start; i < p.length; i += 3) {
    let shade = 0;
    for (const { a, b, top } of seams) {
      if (top <= p[i + 1]) continue;
      const run = distance(p[i], -p[i + 2], a, b);
      const wall = T.MathUtils.smoothstep(top - p[i + 1], 0, 4);
      shade = Math.max(
        shade,
        0.32 * wall * (1 - T.MathUtils.smoothstep(run, 0, 2.4)),
      );
    }
    for (let k = 0; k < 3; k++) colors[i + k] *= 1 - shade;
  }
}

// Place one stack inside a broad tiled plane. A triangle's inradius
// bounds the clearance to every eave, courtyard, ridge and adjoining roof.
function chimney(
  roof: Faces,
  start: number,
  stone: Faces,
  paint: T.Color,
  tiles: T.Color,
  seed: number,
) {
  const vertices = roof.positions;
  let clearance = 1.05,
    level = 0;
  let center: T.Vector2 | undefined, along: T.Vector2 | undefined;
  const point = (i: number) => new T.Vector2(vertices[i], -vertices[i + 2]);
  for (let i = start; i < roof.indices.length; i += 3) {
    const u = roof.indices[i] * 3,
      v = roof.indices[i + 1] * 3,
      w = roof.indices[i + 2] * 3;
    const a = point(u),
      b = point(v),
      c = point(w);
    const l = b.distanceTo(c),
      m = c.distanceTo(a),
      n = a.distanceTo(b),
      total = l + m + n;
    const edge = b.clone().sub(a);
    const radius = edge.cross(c.clone().sub(a)) / total;
    if (!(radius > clearance)) continue;
    clearance = radius;
    center = a
      .multiplyScalar(l)
      .addScaledVector(b, m)
      .addScaledVector(c, n)
      .divideScalar(total);
    level =
      (vertices[u + 1] * l + vertices[v + 1] * m + vertices[w + 1] * n) / total;
    along = edge.normalize();
  }
  if (!center || !along) return;
  const p = center,
    x = along,
    y = new T.Vector2(-x.y, x.x);
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  function box(
    width: number,
    depth: number,
    low: number,
    high: number,
    color: T.Color,
    top = false,
  ) {
    const points = corners.map(([a, b]) =>
      p
        .clone()
        .addScaledVector(x, a * width)
        .addScaledVector(y, b * depth),
    );
    for (const [i, a] of points.entries())
      stone.wall(
        a,
        points[(i + 1) % 4],
        low,
        high,
        color,
        0,
        0.19,
        (high - low) / 4,
      );
    if (top) flatRoof([points], stone, high, color);
  }
  const cap = level + 0.76 + (seed % 7) * 0.055;
  box(0.31, 0.245, level - 0.42, cap, paint);
  box(0.295, 0.225, cap, cap + 0.165, new T.Color(0x463d38));
  box(0.395, 0.325, cap + 0.165, cap + 0.285, tiles, true);
}

// The pentagonal keep and the plain volumes beside it on the castle rock of
// Malcesine. Outlines and heights stay those of the survey, only the finish
// differs from a town house. The choice of the side buildings is by eye.
const fortress = new Set([
  "ven-848545-1",
  "ven-81186-1",
  "ven-1035503-1",
  "ven-1997272-1",
  "ven-600362-1",
]);

// Bare stone walls, a flat deck and a parapet with swallow-tail merlons.
function fortify(
  rings: T.Vector2[][],
  stone: Faces,
  low: number,
  deck: number,
  sides?: Map<string, number>,
) {
  const pale = new T.Color(0xe6dcc6);
  const foot = pale.clone().multiplyScalar(0.72);
  const quad = (points: [T.Vector2, number][], color = pale) => {
    const start = stone.positions.length / 3;
    const [origin, base] = points[0];
    for (const [p, height] of points)
      stone.add(
        p,
        height,
        color,
        origin.distanceTo(p) / 5,
        (height - base) / 5,
      );
    stone.indices.push(
      start,
      start + 1,
      start + 2,
      start,
      start + 2,
      start + 3,
    );
  };
  flatRoof(rings, stone, deck, pale.clone().multiplyScalar(0.8));
  const parapet = deck + 0.9;
  const thickness = 0.45;
  for (const ring of rings) {
    // Mitred inner corners, so neighbouring parapets meet without overlap.
    const inner = ring.map((p, i) => {
      const before = p
        .clone()
        .sub(ring[(i + ring.length - 1) % ring.length])
        .normalize();
      const after = ring[(i + 1) % ring.length].clone().sub(p).normalize();
      const scale = thickness / Math.max(0.35, 1 + before.dot(after));
      return new T.Vector2(-before.y - after.y, before.x + after.x)
        .multiplyScalar(scale)
        .add(p);
    });
    for (const [i, a] of ring.entries()) {
      const innerA = inner[i];
      const innerB = inner[(i + 1) % ring.length];
      const b = ring[(i + 1) % ring.length];
      const length = a.distanceTo(b);
      const other = sides?.get(edgeKey(b, a));
      if (other !== undefined && other >= deck) continue;
      const bottom = other ?? low - 0.6;
      stone.wall(
        a,
        b,
        bottom,
        parapet,
        pale,
        0,
        length / 5,
        (parapet - bottom) / 5,
        other === undefined ? foot : pale,
      );
      const along = b.clone().sub(a).divideScalar(length);
      const inward = new T.Vector2(-along.y, along.x).multiplyScalar(thickness);
      const at = (s: number, inside = false) => {
        const p = a.clone().addScaledVector(along, s);
        return inside ? p.add(inward) : p;
      };
      quad([
        [innerB, deck],
        [innerA, deck],
        [innerA, parapet],
        [innerB, parapet],
      ]);
      quad([
        [at(0), parapet],
        [at(length), parapet],
        [innerB, parapet],
        [innerA, parapet],
      ]);
      // Arrow slits, set a hand's breadth in front of the wall plane.
      if (length > 3.5)
        for (let h = deck - 3.2; h > low + 5; h -= 6.4) {
          const middle = length / 2;
          const slit = (s: number) => at(s).addScaledVector(inward, -0.08);
          quad(
            [
              [slit(middle - 0.24), h - 0.8],
              [slit(middle + 0.24), h - 0.8],
              [slit(middle + 0.24), h + 0.8],
              [slit(middle - 0.24), h + 0.8],
            ],
            new T.Color(0x2b2622),
          );
        }
      // Rounded walls consist of short facets, too narrow for a merlon.
      if (length < 1.2) continue;
      const count = Math.max(1, Math.round(length / 2.1));
      const pitch = length / count;
      for (let k = 0; k < count; k++) {
        const from = (k + 0.21) * pitch;
        const to = (k + 0.79) * pitch;
        const middle = (from + to) / 2;
        const horn = parapet + 1.35;
        const notch = horn - 0.5;
        for (const [s, e, hs, he] of [
          [from, middle, horn, notch],
          [middle, to, notch, horn],
        ]) {
          quad([
            [at(s), parapet],
            [at(e), parapet],
            [at(e), he],
            [at(s), hs],
          ]);
          quad([
            [at(e, true), parapet],
            [at(s, true), parapet],
            [at(s, true), hs],
            [at(e, true), he],
          ]);
          quad([
            [at(s), hs],
            [at(e), he],
            [at(e, true), he],
            [at(s, true), hs],
          ]);
        }
        quad([
          [at(from, true), parapet],
          [at(from), parapet],
          [at(from), horn],
          [at(from, true), horn],
        ]);
        quad([
          [at(to), parapet],
          [at(to, true), parapet],
          [at(to, true), horn],
          [at(to), horn],
        ]);
      }
    }
  }
}

function variation(id: string) {
  let seed = 0;
  for (const c of id) seed = (Math.imul(seed, 31) + c.charCodeAt(0)) >>> 0;
  // Consecutive cadastral IDs often identify adjacent annexes.
  if (id.startsWith("vol-") || id.startsWith("osm-")) {
    seed = Math.imul(seed ^ (seed >>> 16), 0x7feb352d);
    seed = Math.imul(seed ^ (seed >>> 15), 0x846ca68b);
    seed = (seed ^ (seed >>> 16)) >>> 0;
  }
  return seed;
}

export function buildFootprints(
  scene: T.Scene,
  world: Terrain,
  data: BuildingData,
  layers: Pick<
    Layers,
    "profiles" | "roofs" | "parts" | "partRoofs" | "ortho"
  > = {},
) {
  const group = new T.Group();
  group.name = "Mapped buildings";
  group.userData.lakeReflection = true;
  const stats = { shown: 0, water: 0, flight: 0 };
  const omissions: { flight: string[]; water: string[] } = {
    flight: [],
    water: [],
  };
  group.userData.stats = stats;
  const details = {
    mappedHeights: 0,
    estimatedHeights: 0,
    underground: 0,
    raised: 0,
    divided: 0,
    parts: 0,
    shed: 0,
    hipped: 0,
    gable: 0,
    flat: 0,
  };
  group.userData.details = details;
  const alpine = !!areaInfo(data.area)?.alpineHouses;
  const materials = [
    masonry(),
    stucco(1, alpine ? 1 : 0),
    stucco(2, alpine ? 1 : 0, false, alpine),
    stucco(3, 1, false, alpine),
    roofTile(),
    stucco(1, 1, true, alpine),
    limewash(),
  ];
  if (alpine) materials.push(timberDeck(), stucco(2, 1), stucco(3, 1));
  for (const material of materials) {
    material.vertexColors = true;
    material.map!.wrapS = material.map!.wrapT = T.RepeatWrapping;
  }
  const sectors = new Map<string, Faces[]>();
  const cell = (x: number) => Math.floor(x / 40);
  const occupied = new Map<string, Footprint[]>();
  const [sx, sy] = world.area.scenarios.flight.at;
  const target = center(world.area.task.polygon);
  const entry = world.area.scenarios.approach.at;
  const finish: Point = [
    target.x - (entry[0] - target.x) * 0.36,
    target.y - (entry[1] - target.y) * 0.36,
  ];

  for (const building of data.buildings) {
    // An underground volume is not a missing above-ground measurement.
    if (layers.profiles?.underground.has(building.id)) {
      details.underground++;
      continue;
    }
    const rings = building.rings.map((ring) =>
      ring.map(([x, y]) => new T.Vector2(x, y)),
    );
    const bounds = new T.Box2().setFromPoints(rings[0]);
    const { min, max } = bounds;
    let low = Infinity,
      high = -Infinity,
      wet = false;
    // Protect the launch and the approach through the entire marked field.
    let reserved =
      touches(building, sx, sy, 45) ||
      touches(building, target.x, target.y, 20) ||
      touches(building, ...entry, 20);
    for (const ring of rings) {
      for (const [i, a] of ring.entries()) {
        const b = ring[(i + 1) % ring.length];
        const steps = Math.ceil(a.distanceTo(b) / 3);
        for (let k = 0; k < steps; k++) {
          const x = T.MathUtils.lerp(a.x, b.x, k / steps);
          const y = T.MathUtils.lerp(a.y, b.y, k / steps);
          const s = world.surface(x, y);
          low = Math.min(low, s.height);
          high = Math.max(high, s.height);
          wet ||= s.water;
          reserved ||=
            distance(x, y, finish, entry) < 20 ||
            Math.hypot(x - sx, y - sy) < 45;
        }
      }
    }
    if (reserved) {
      omissions.flight.push(building.id);
      stats.flight++;
      continue;
    }
    if (wet) {
      omissions.water.push(building.id);
      stats.water++;
      continue;
    }
    stats.shown++;
    for (let i = cell(min.x); i <= cell(max.x); i++)
      for (let j = cell(min.y); j <= cell(max.y); j++) {
        const key = i + ":" + j;
        const list = occupied.get(key) ?? [];
        list.push(building);
        occupied.set(key, list);
      }

    const key = Math.floor(min.x / 900) + ":" + Math.floor(min.y / 900);
    let faces = sectors.get(key);
    if (!faces) {
      faces = materials.map(() => new Faces());
      sectors.set(key, faces);
    }
    const profile = layers.profiles?.profiles.get(building.id);
    if (profile) details.mappedHeights++;
    else details.estimatedHeights++;
    const parts = layers.parts?.get(building.id);
    if (parts) {
      const { units, sides } = subdivide(world, parts, low);
      details.divided++;
      details.parts += units.length;
      for (const unit of units) {
        if (unit.raised) details.raised++;
        if (fortress.has(building.id)) {
          fortify(unit.rings, faces[0], unit.low, unit.eaves, sides);
          details.flat++;
          continue;
        }
        renderVolume(unit, faces, layers.partRoofs?.get(unit.id), sides);
      }
    } else {
      const seed = variation(building.id);
      const area = rings.reduce((a, r) => a + T.ShapeUtils.area(r), 0);
      const estimated = area < 38 ? 1 : area < 105 || seed % 3 === 0 ? 2 : 3;
      const rise = profile?.height ?? estimated * (2.9 + (seed % 13) * 0.035);
      const eaves = Math.max(low + rise, high + 0.9);
      if (eaves > low + rise) details.raised++;
      if (fortress.has(building.id)) {
        fortify(rings, faces[0], low, eaves);
        details.flat++;
        continue;
      }
      renderVolume(
        { id: building.id, rings, low, eaves, rise },
        faces,
        layers.roofs?.get(building.id),
      );
    }
  }

  function renderVolume(
    {
      id,
      rings,
      low,
      eaves,
      rise,
    }: {
      id: string;
      rings: T.Vector2[][];
      low: number;
      eaves: number;
      rise: number;
    },
    faces: Faces[],
    shape: Roof | undefined,
    sides?: Map<string, number>,
  ) {
    const seed = variation(id);
    const area = rings.reduce((a, r) => a + T.ShapeUtils.area(r), 0);
    const floor = low + Math.min(0.38, rise * 0.14);
    const fascia = eaves - 0.14;
    const levels = Math.max(1, Math.round((fascia - floor) / 3.1));
    const baseLevels = Math.min(3, levels);
    const cornice = floor + (fascia - floor) * (baseLevels / levels);
    const paint = new T.Color(
      (alpine
        ? [0xf8f2e7, 0xf3ddbb, 0xe6e1d7, 0xd3c0a9, 0xfdf6e4, 0xe6c99f]
        : [0xefe1c9, 0xf6e0b2, 0xecc494, 0xe9aa89, 0xe9ddc9, 0xdac6a9])[
        (seed >>> 5) % 6
      ],
    );
    const tiles = new T.Color(
      (alpine
        ? [0x827a76, 0x966856, 0x777878, 0x985e4b, 0x746a61, 0x655f60]
        : [0xc37d54, 0xcc8762, 0xb65f42, 0xc57750, 0x956352, 0xb98466])[
        (seed >>> 9) % 6
      ],
    );
    const stone = new T.Color(0xbcb2a2);

    const { direction, length, width } = roofAxes(rings[0]);
    const tower = rise > Math.max(length, width) * 1.6 && rise > 12;
    const pitch =
      (tower ? 0.52 : alpine ? 0.39 : 0.32) + ((seed >>> 12) % 15) * 0.01;
    const simple = rings.length === 1 && area > 0.91 * length * width;
    const flat = rise < 2.35 || (area > 370 && rise < 5.2);
    const gabled =
      simple && !tower && (alpine || length > 1.65 * width || area < 48);
    const mono = sides && !flat ? leanTo(rings, sides, eaves, area) : undefined;
    const colour = layers.ortho && roofTint(layers.ortho, rings);
    // Aerial tiles look washed out by haze and their own sunlight. Keep the
    // variation between houses on top of the regional roof palette.
    if (colour && !flat) tiles.lerp(colour, 0.34);
    const roofStart = faces[4].indices.length;
    const surface = flat ? faces[0] : faces[4];
    const roofVertex = surface.positions.length;
    let ends: ReturnType<typeof pitchedRoof> | undefined;
    if (flat) {
      flatRoof(
        rings,
        faces[0],
        eaves,
        colour ? stone.clone().lerp(colour, 0.56) : stone,
      );
      details.flat++;
    } else if (mono) {
      const start = faces[4].positions.length / 3,
        outer = rings[0];
      for (const p of outer)
        faces[4].add(
          p,
          mono.height(p),
          tiles,
          mono.direction.dot(p) / 8,
          (mono.height(p) - eaves) / (5 * mono.pitch),
        );
      for (const [a, b, c] of T.ShapeUtils.triangulateShape(outer, []))
        faces[4].indices.push(start + a, start + b, start + c);
      ends = { height: mono.height, crossing: () => undefined };
      details.shed++;
    } else if (shape && !gabled) {
      hippedRoof(shape, faces[4], eaves, tiles, pitch);
      details.hipped++;
    } else {
      ends = pitchedRoof(rings, faces[4], eaves, tiles, direction, pitch);
      details.gable++;
    }
    if (!flat) {
      // Break up coincident tile patterns across adjoining houses, keeping
      // the courses coherent on all planes of an individual roof.
      const offset = ((seed >>> 17) % 31) / 31;
      for (let i = (roofVertex / 3) * 2; i < surface.uv.length; i += 2)
        surface.uv[i] += offset;
    }
    if (sides) shadeJunctions(surface, roofVertex, rings, sides, eaves);
    if (!flat && !mono && !tower && area > 54 && rise > 4 && seed % 4 !== 0)
      chimney(faces[4], roofStart, faces[0], paint, tiles, seed);
    const trim = new T.Color(flat ? 0xaca192 : 0x9b7a58);
    const footing = stone.clone().multiplyScalar(0.63);
    const outer = rings[0];
    const convex =
      rings.length === 1 &&
      outer.length <= 6 &&
      outer.every((p, i) => {
        const q = outer[(i + 1) % outer.length];
        const r = outer[(i + 2) % outer.length];
        return q.clone().sub(p).cross(r.clone().sub(q)) >= 0;
      });
    const recessOutline = convex ? outer.map((p) => p.toArray()) : undefined;
    const plaster = alpine && seed % 5 < 2;
    const galleryEdge =
      alpine &&
      simple &&
      !sides &&
      recessOutline &&
      baseLevels > 1 &&
      seed % 4 !== 0
        ? outer.reduce((best, _, i) => {
            const facing = (j: number) =>
              (outer[(j + 1) % outer.length].x - outer[j].x) *
              (seed % 3 ? 1 : -1);
            return facing(i) > facing(best) ? i : best;
          }, 0)
        : -1;
    for (const ring of rings) {
      for (const [i, a] of ring.entries()) {
        const b = ring[(i + 1) % ring.length];
        const length = a.distanceTo(b);
        const other = sides?.get(edgeKey(b, a));
        if (other === undefined)
          faces[0].wall(
            a,
            b,
            low - 0.6,
            floor,
            stone,
            0,
            length / 5,
            (floor - low + 0.6) / 5,
            footing,
          );
        const cut = ends?.crossing(a, b);
        // Shift the shutter sequence per facade. Tight returns have plain
        // render rather than a single window compressed across a corner.
        const bays = Math.max(1, Math.round(length / 3.2));
        const phase = ((seed >>> 16) + i) % 3;
        const u0 = phase / 3;
        const u1 = (phase + bays) / 3;
        const wall =
          faces[plaster && baseLevels > 1 ? 6 + baseLevels : baseLevels];
        const short = length < 2.65;
        if (other !== undefined) {
          // Keep the first four metres above the adjacent eaves clear
          // (the maximum gable rise). Only taller reveals get windows.
          if (other < fascia) {
            const rows = Math.max(0, Math.floor((fascia - other - 4) / 3.1));
            const sill = fascia - rows * 3.1;
            faces[6].wall(
              a,
              b,
              other,
              sill,
              paint,
              0,
              length / 5,
              (sill - other) / 5,
              paint.clone().multiplyScalar(0.56),
            );
            if (rows)
              (short ? faces[6] : faces[5]).wall(
                a,
                b,
                sill,
                fascia,
                paint,
                short ? 0 : u0,
                short ? length / 5 : u1,
                short ? (fascia - sill) / 5 : rows,
              );
          }
        } else if (fascia - floor < 1.8)
          faces[0].wall(
            a,
            b,
            floor,
            fascia,
            stone,
            0,
            length / 5,
            (fascia - floor) / 5,
          );
        else if (short)
          faces[6].wall(
            a,
            b,
            floor,
            cornice,
            paint,
            a.x / 5,
            a.x / 5 + length / 5,
            (cornice - floor) / 5,
          );
        else if (i === galleryEdge && recessOutline && bays >= 4 && length < 32)
          gallery(
            wall,
            faces[7],
            a,
            b,
            recessOutline,
            floor,
            cornice,
            baseLevels,
            bays,
            phase,
            paint,
            trim,
          );
        else if (
          baseLevels > 1 &&
          recessOutline &&
          length >= 5 &&
          length <= 19 &&
          Math.hypot(a.x - target.x, a.y - target.y) < 2250
        )
          recessedStorey(
            wall,
            faces[6],
            a,
            b,
            recessOutline,
            floor,
            cornice,
            paint,
            baseLevels,
            bays,
            phase,
          );
        else wall.wall(a, b, floor, cornice, paint, u0, u1, 1);
        if (other === undefined && levels > baseLevels)
          (short ? faces[6] : faces[5]).wall(
            a,
            b,
            cornice,
            fascia,
            paint,
            short ? 0 : u0,
            short ? length / 5 : u1,
            short ? (fascia - cornice) / 5 : levels - baseLevels,
          );
        if (other === undefined || other < eaves)
          faces[0].wall(
            a,
            b,
            Math.max(other ?? fascia, fascia),
            eaves,
            trim,
            0,
            length / 6,
            0.03,
          );
        if (!ends) continue;
        const { height } = ends;
        // Keep windows level beneath the roof. Alpine gables use timber
        // cladding above the last window row.
        const gable = (p: T.Vector2, q: T.Vector2) => {
          const h1 = height(p),
            h2 = height(q);
          if (Math.max(h1, h2) <= eaves + 0.00001) return;
          const timber = alpine && (!plaster || seed % 2 === 0);
          const g = faces[timber ? 7 : 6],
            i = g.positions.length / 3,
            extent = p.distanceTo(q) / 5,
            finish = timber ? trim : paint;
          g.add(p, eaves, finish, 0, 0);
          g.add(q, eaves, finish, extent, 0);
          g.add(q, h2, finish, extent, (h2 - eaves) / 5);
          g.add(p, h1, finish, 0, (h1 - eaves) / 5);
          if (h2 > eaves + 0.00001) g.indices.push(i, i + 1, i + 2);
          if (h1 > eaves + 0.00001) g.indices.push(i, i + 2, i + 3);
        };
        if (cut) {
          gable(a, cut);
          gable(cut, b);
        } else gable(a, b);
      }
    }
  }
  for (const faces of sectors.values())
    faces.forEach((f, i) => {
      if (f.positions.length) group.add(f.mesh(materials[i]));
    });
  scene.add(group);
  function near(x: number, y: number, clearance: number) {
    for (let i = cell(x - clearance); i <= cell(x + clearance); i++)
      for (let j = cell(y - clearance); j <= cell(y + clearance); j++) {
        if (occupied.get(i + ":" + j)?.some((b) => touches(b, x, y, clearance)))
          return true;
      }
    return false;
  }
  return { near, stats, omissions, details };
}
