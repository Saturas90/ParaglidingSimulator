import type { Layers } from "./scenery";
import * as T from "three";
import { hazeShader, type Atmosphere } from "./atmosphere";
import { center, contains, inside, type Terrain } from "../sim/area";
import { buildFootprints } from "./footprints";
import { plantLaneRanges, plantOpenGround } from "./plant-clearance";
import { masonry, roofTile, stucco } from "./village-materials";

type Plot = {
  x: number;
  y: number;
  angle: number;
  width: number;
  depth: number;
  floor: number;
  foundation: number;
};

type Batch = {
  geometry: T.BufferGeometry;
  material: T.Material;
  name: string;
  matrices: T.Matrix4[];
  colors: number[];
  openGround?: Set<number>;
};

type LaneKind = "road" | "alley" | "promenade";

const box = new T.BoxGeometry();
const wallColors = [
  0xe8cdab, 0xe5b78f, 0xd9c3a8, 0xf0e3ce, 0xd1a190, 0xd7b18b, 0xe5ddd0,
];
const roofColors = [0xbb653d, 0xb15336, 0xcc8050, 0x895746, 0xb77858, 0xc88d65];
const up = [0, 0.18, 0.42, 0.61, 0.82, 1];

function ridgeRoof(ridge: number) {
  const points = [
    [-0.5, 0, -0.5],
    [0.5, 0, -0.5],
    [0.5, 0, 0.5],
    [-0.5, 0, 0.5],
    [-ridge, 1, 0],
    [ridge, 1, 0],
  ];
  const positions: number[] = [];
  const uvs: number[] = [];
  for (const [a, b, d, ...rest] of [
    [0, 4, 5, 1],
    [2, 5, 4, 3],
    [1, 5, 2],
    [3, 4, 0],
  ]) {
    const useX = rest.length > 0;
    for (const i of useX ? [a, b, d, a, d, rest[0]] : [a, b, d]) {
      const [x, y, z] = points[i];
      positions.push(x, y, z);
      uvs.push(((useX ? x : z) + 0.5) * (useX ? 1.65 : 1.25) + ridge, y * 0.92);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function local(plot: Plot, u: number, v: number) {
  const c = Math.cos(plot.angle);
  const s = Math.sin(plot.angle);
  return [plot.x + u * c + v * s, plot.y + u * s - v * c] as const;
}

function overlap(a: Plot, b: Plot) {
  for (const [p, q] of [
    [a, b],
    [b, a],
  ]) {
    const c = Math.cos(p.angle);
    const s = Math.sin(p.angle);
    const across = Math.abs(Math.sin(q.angle - p.angle));
    const along = Math.abs(Math.cos(q.angle - p.angle));
    const x = q.x - p.x;
    const y = q.y - p.y;
    if (
      Math.abs(c * x + s * y) >
        (p.width + along * q.width + across * q.depth) / 2 + 1.8 ||
      Math.abs(s * x - c * y) >
        (p.depth + along * q.depth + across * q.width) / 2 + 1.8
    )
      return false;
  }
  return true;
}

// For each northing, follow the broad water body defined by the grid. The
// final bisection uses the same signed-depth interpolation as the terrain.
function shores(world: Terrain, origin: { x: number; y: number }) {
  const cache = new Map<number, [number, number] | null>();
  const grid = world.grids.at(-1)!;
  const left = Math.max(grid.x, origin.x - 6500);
  const right = Math.min(grid.x + (grid.nx - 1) * grid.step, origin.x + 4500);
  function row(y: number) {
    if (!contains(grid, left, y)) return null;
    let best = 400;
    let bounds: [number, number] | null = null;
    let first = Infinity;
    let last = Infinity;
    for (let x = left; x <= right; x += 48) {
      if (world.surface(x, y).water) {
        first = Math.min(first, x);
        last = x;
      } else {
        if (last - first > best) {
          best = last - first;
          bounds = [first, last];
        }
        first = Infinity;
        last = Infinity;
      }
    }
    if (last - first > best) bounds = [first, last];
    if (!bounds) return null;
    const edge = (wet: number, dry: number) => {
      if (!contains(grid, dry, y) || world.surface(dry, y).water) return NaN;
      for (let i = 0; i < 7; i++) {
        const x = (wet + dry) / 2;
        if (world.surface(x, y).water) wet = x;
        else dry = x;
      }
      return dry;
    };
    return [
      edge(bounds[0], bounds[0] - 48),
      edge(bounds[1], bounds[1] + 48),
    ] as [number, number];
  }
  return (y: number, side: -1 | 1) => {
    const low = Math.floor(y / 6) * 6;
    const i = side > 0 ? 1 : 0;
    for (const k of [low, low + 6]) {
      if (!cache.has(k)) cache.set(k, row(k));
    }
    return T.MathUtils.lerp(
      cache.get(low)?.[i] ?? NaN,
      cache.get(low + 6)?.[i] ?? NaN,
      (y - low) / 6,
    );
  };
}

// A ground-fitted mesh holds access lanes and the contact shadows of all
// buildings. The fade out at the edge hides the terrain tessellation.
function groundPatches(
  world: Terrain,
  group: T.Group,
  warmth: T.IUniform<number>,
) {
  const points: number[] = [];
  const alpha: number[] = [];
  const tint: number[] = [];
  const paving: number[] = [];
  const tris: number[] = [];
  const lanes: (readonly [number, number])[] = [];
  const color = new T.Color();
  function strips(
    count: number,
    point: (row: number, col: number) => readonly [number, number],
    opacity: (row: number, col: number) => number,
    tone: (col: number) => number,
    lift: number,
    lanePaving?: number,
  ) {
    const begin = alpha.length;
    const first = tris.length;
    for (let i = 0; i < count; i++) {
      for (const j of up.keys()) {
        const [x, y] = point(i, j);
        const s = world.surface(x, y);
        points.push(x, s.height + lift, -y);
        alpha.push(s.water ? 0 : opacity(i, j));
        paving.push(lanePaving ?? 0);
        color.setHex(tone(j), T.LinearSRGBColorSpace);
        tint.push(color.r, color.g, color.b);
        if (!i || !j) continue;
        const k = begin + i * up.length + j;
        tris.push(
          k,
          k - 1,
          k - up.length,
          k - up.length,
          k - 1,
          k - up.length - 1,
        );
      }
    }
    if (lanePaving !== undefined) lanes.push([first, tris.length]);
  }
  function finish() {
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(points, 3));
    geo.setAttribute("tint", new T.Float32BufferAttribute(tint, 3));
    geo.setAttribute("opacity", new T.Float32BufferAttribute(alpha, 1));
    geo.setAttribute("paving", new T.Float32BufferAttribute(paving, 1));
    geo.setIndex(tris);
    plantLaneRanges.set(geo, lanes);
    const mesh = new T.Mesh(
      geo,
      new T.ShaderMaterial({
        side: T.DoubleSide,
        transparent: true,
        forceSinglePass: true,
        depthWrite: false,
        vertexShader: `
        varying vec3 groundTint;
        varying vec3 worldPoint;
        varying float fade;
        varying float stone;
        attribute vec3 tint;
        attribute float opacity;
        attribute float paving;
        void main() {
          groundTint=tint;
          worldPoint=position;
          fade=opacity;
          stone=paving;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }
      `,
        uniforms: { warmth },
        fragmentShader: `
        uniform float warmth;
        ${hazeShader}
        varying vec3 groundTint;
        varying vec3 worldPoint;
        varying float fade;
        varying float stone;
        void main(){
          vec2 uv=worldPoint.xz*1.35;
          uv.x+=.5*mod(floor(uv.y),2.);
          vec2 width=fwidth(uv);
          vec2 cell=abs(fract(uv)-.5);
          vec2 joints=smoothstep(vec2(.43)-width,vec2(.48)+width,cell);
          float block=fract(sin(dot(floor(uv),vec2(38.33,71.9)))*873.12);
          float contrast=stone*(1.-smoothstep(.2,.82,max(width.x,width.y)));
          vec3 color=groundTint*(1.+contrast*(block*.12-.06-.21*max(joints.x,joints.y)));
          float haze=hazeAmount(length(worldPoint-cameraPosition),warmth);
          gl_FragColor=vec4(mix(color,hazeColour(warmth),haze),fade);
          gl_FragColor.rgb=sRGBTransferEOTF(gl_FragColor).rgb;
          #include <colorspace_fragment>
        }
      `,
      }),
    );
    mesh.name = "Village lanes and ground shadows";
    group.add(mesh);
  }
  return { strips, finish };
}

export function buildVillages(
  scene: T.Scene,
  world: Terrain,
  air: Atmosphere,
  layers: Layers = {},
) {
  const { buildings, roads } = layers;
  const mapped = buildings && buildFootprints(scene, world, buildings, layers);
  if (!world.area.water.length)
    return (x: number, y: number, clearance = 3.5) =>
      mapped?.near(x, y, clearance) ?? false;
  const limit = world.grids.at(-1)!;
  const target = center(world.area.task.polygon);
  const [startX, startY] = world.area.scenarios.flight.at;
  const [entryX, entryY] = world.area.scenarios.approach.at;
  const approach = new T.Vector2(entryX - target.x, entryY - target.y);
  const reach = approach.length();
  approach.normalize();
  const bank = shores(world, target);
  function usable(x: number, y: number) {
    // Mapped streets replace decorative lanes, including verge props.
    if (roads) {
      const [west, south, east, north] = roads.coverage;
      if (x >= west - 4 && x <= east + 4 && y >= south - 4 && y <= north + 4)
        return false;
    }
    if (!contains(limit, x, y) || inside(world.area.task.polygon, x, y))
      return false;
    if (Math.hypot(x - startX, y - startY) < 110) return false;
    const dx = x - target.x;
    const dy = y - target.y;
    const along = dx * approach.x + dy * approach.y;
    return (
      Math.hypot(dx, dy) >= 128 &&
      (along < -110 ||
        along > reach + 100 ||
        Math.abs(dx * approach.y - dy * approach.x) >= 42)
    );
  }

  const group = new T.Group();
  group.name = "Lake villages";
  const ground = groundPatches(world, group, air.warmth);
  const occupied = new Map<string, Plot[]>();
  const key = (i: number, j: number) => `${i}:${j}`;
  const cell = 18;
  function footprint(plot: Plot) {
    const r = Math.hypot(plot.width, plot.depth) / 2 + 3.5;
    const keys: string[] = [];
    for (
      let j = Math.floor((plot.y - r) / cell);
      j <= Math.floor((plot.y + r) / cell);
      j++
    ) {
      for (
        let i = Math.floor((plot.x - r) / cell);
        i <= Math.floor((plot.x + r) / cell);
        i++
      ) {
        keys.push(key(i, j));
      }
    }
    return keys;
  }
  function nearHouse(x: number, y: number, clearance = 3.5) {
    if (mapped?.near(x, y, clearance)) return true;
    const plots = occupied.get(key(Math.floor(x / cell), Math.floor(y / cell)));
    if (!plots) return false;
    return plots.some((p) => {
      const dx = x - p.x;
      const dy = y - p.y;
      const c = Math.cos(p.angle);
      const s = Math.sin(p.angle);
      return (
        Math.abs(dx * c + dy * s) < p.width / 2 + clearance &&
        Math.abs(dx * s - dy * c) < p.depth / 2 + clearance
      );
    });
  }
  function level(
    x: number,
    y: number,
    angle: number,
    width: number,
    depth: number,
    maxSlope: number,
  ) {
    if (!Number.isFinite(x) || !usable(x, y)) return;
    // Never fill intentional omissions or courtyards with generated houses.
    if (buildings) {
      const [west, south, east, north] = buildings.coverage;
      const r = Math.hypot(width, depth) / 2 + 2;
      if (x + r >= west && y + r >= south && x - r <= east && y - r <= north)
        return;
    }
    const pts: Plot = { x, y, angle, width, depth, floor: 0, foundation: 0 };
    let low = Infinity;
    let high = -Infinity;
    for (const u of [-0.5, 0, 0.5]) {
      for (const v of [-0.5, 0, 0.5]) {
        const [a, b] = local(pts, u * (width + 1.4), v * (depth + 1.4));
        if (!usable(a, b)) return;
        const s = world.surface(a, b);
        if (s.water || s.normal.z < maxSlope) return;
        low = Math.min(low, s.height);
        high = Math.max(high, s.height);
      }
    }
    if (high - low > 10) return;
    pts.floor = high;
    pts.foundation = low - 0.45;
    const keys = footprint(pts);
    if (keys.some((k) => occupied.get(k)?.some((p) => overlap(p, pts)))) return;
    for (const k of keys) {
      const plots = occupied.get(k);
      if (plots) plots.push(pts);
      else occupied.set(k, [pts]);
    }
    return pts;
  }

  const batches: Batch[] = [];
  function batch(
    name: string,
    geometry: T.BufferGeometry,
    material: T.Material,
  ) {
    const items: Batch = { geometry, material, name, matrices: [], colors: [] };
    batches.push(items);
    return items;
  }
  const plain = new T.MeshLambertMaterial();
  const walls = [2, 3].map((n) =>
    [0, 1].map((c) => batch("Shuttered stucco", box, stucco(n, c))),
  );
  const roof = roofTile();
  const roofs = [0.19, 0.34].map((r) =>
    batch("Terracotta hips", ridgeRoof(r), roof),
  );
  const trim = batch("Cornices, plinths and chimneys", box, plain);
  const stone = batch("Coursed limestone", box, masonry());
  const quays = batch("Limestone waterfront walls", box, stone.material);
  const quayCoping = batch("Waterfront coping", box, plain);
  const peak = batch("Tower caps", ridgeRoof(0), roof);
  const dummy = new T.Object3D();
  function put(
    into: Batch,
    plot: Plot,
    u: number,
    v: number,
    height: number,
    width: number,
    rise: number,
    depth: number,
    color: number,
    openGround = false,
  ) {
    const [x, y] = local(plot, u, v);
    dummy.position.set(x, height, -y);
    dummy.rotation.y = plot.angle;
    dummy.scale.set(width, rise, depth);
    dummy.updateMatrix();
    if (openGround) (into.openGround ??= new Set()).add(into.matrices.length);
    into.matrices.push(dummy.matrix.clone());
    into.colors.push(color);
  }

  const closeDetails = new Map<number, Batch>();
  function detailBatch(mid: number) {
    let b = closeDetails.get(mid);
    if (!b) {
      b = {
        name: "Shops, balconies and street furniture",
        geometry: box,
        material: plain,
        matrices: [],
        colors: [],
      };
      closeDetails.set(mid, b);
    }
    return b;
  }
  function base(plot: Plot, openGround = false) {
    const h = plot.floor - plot.foundation;
    put(
      stone,
      plot,
      0,
      0,
      plot.foundation + 0.5 * h,
      plot.width,
      h,
      plot.depth,
      0xaea18c,
      openGround,
    );
  }
  // Static shading only marks the contact with the ground. Directional
  // shadows come from the scene light and follow the selected time of day.
  function contactShadow(plot: Plot) {
    ground.strips(
      6,
      (i, j) =>
        local(
          plot,
          (up[i] - 0.5) * (plot.width + 1.6),
          (up[j] - 0.5) * (plot.depth + 1.6),
        ),
      (i, j) => (i === 0 || i === 5 || j === 0 || j === 5 ? 0 : 0.36),
      () => 0x232e24,
      0.22,
    );
  }
  let seed = 12026;
  const rand = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  function house(
    plot: Plot,
    taller: boolean,
    side: -1 | 1,
    decor?: Batch,
    shop = false,
  ) {
    base(plot);
    const variant = rand();
    const count = taller ? 3 : 2;
    const wall = count * (2.78 + 0.48 * rand());
    const eave = plot.floor + wall;
    const skin = wallColors[Math.floor(rand() * wallColors.length)];
    const red = roofColors[Math.floor(rand() * roofColors.length)];
    const rise = 0.25 * plot.depth + 0.53 * rand();
    put(
      walls[count - 2][variant > 0.53 ? 1 : 0],
      plot,
      0,
      0,
      plot.floor + wall / 2,
      plot.width,
      wall,
      plot.depth,
      skin,
    );
    put(
      trim,
      plot,
      0,
      0,
      eave - 0.08,
      plot.width + 0.87,
      0.22,
      plot.depth + 0.87,
      0x988064,
    );
    const longRidge = variant >= 0.61;
    put(
      roofs[longRidge ? 1 : 0],
      plot,
      0,
      0,
      eave,
      plot.width + 1,
      rise,
      plot.depth + 1,
      red,
    );
    put(
      trim,
      plot,
      0,
      0,
      eave + rise - 0.015,
      (plot.width + 1) * (longRidge ? 0.69 : 0.39),
      0.25,
      0.29,
      red,
    );
    if (taller && variant > 0.72) {
      const step = plot.floor + wall / count;
      const outer = -side * (plot.depth / 2 + 0.55);
      put(trim, plot, 0, outer, step, plot.width * 0.68, 0.21, 1.24, 0xcbb9a2);
      put(
        trim,
        plot,
        0,
        outer - 0.46 * side,
        step + 0.44,
        plot.width * 0.65,
        0.11,
        0.09,
        0x5c5144,
      );
      for (const u of [-0.29, -0.15, 0, 0.15, 0.29]) {
        put(
          trim,
          plot,
          u * plot.width,
          outer - 0.46 * side,
          step + 0.23,
          0.08,
          0.46,
          0.07,
          0x5c5144,
        );
      }
    }
    if (variant < 0.26) {
      const u = (variant - 0.13) * plot.width;
      put(trim, plot, u, 0.84, eave + rise * 0.92, 0.74, 1.76, 0.62, skin);
      put(
        trim,
        plot,
        u,
        0.84,
        eave + rise * 0.92 + 0.87,
        0.98,
        0.18,
        0.85,
        0x815341,
      );
    }
    if (decor) {
      const front = -side * (plot.depth / 2 + 0.07);
      const step = wall / count;
      const finish = 0xdec7a9;
      for (let floor = 0; floor < count; floor++) {
        const height = plot.floor + step * (floor + 0.25);
        for (const bay of [-1 / 3, 0, 1 / 3]) {
          if (floor === 0 && (bay === 0 || shop)) continue;
          put(
            decor,
            plot,
            bay * plot.width,
            front,
            height,
            plot.width * 0.242,
            0.11,
            0.26,
            finish,
          );
          if (variant > 0.52)
            put(
              decor,
              plot,
              bay * plot.width,
              front,
              height + 1.74,
              plot.width * 0.222,
              0.1,
              0.18,
              finish,
            );
        }
      }
      if (shop) {
        const awning = [0xb36650, 0xad8051, 0x798474, 0xa65748][
          Math.floor(4 * variant)
        ];
        const glass = 0x3e5557;
        const reach = 0.26 * plot.width;
        for (const u of [-reach, reach]) {
          put(
            decor,
            plot,
            u,
            front,
            plot.floor + 1.1,
            plot.width * 0.265,
            1.7,
            0.09,
            glass,
          );
          put(
            decor,
            plot,
            u,
            front - side * 0.57,
            plot.floor + 2.26,
            plot.width * 0.29,
            0.14,
            1.2,
            awning,
          );
          put(
            decor,
            plot,
            u,
            front - side * 1.14,
            plot.floor + 2.16,
            plot.width * 0.29,
            0.27,
            0.11,
            awning,
          );
          for (const offset of [-0.105, 0, 0.105])
            put(
              decor,
              plot,
              u + offset * plot.width,
              front - side * 0.63,
              plot.floor + 2.33,
              0.17,
              0.031,
              1.09,
              0xf0dabb,
            );
        }
        put(
          decor,
          plot,
          0,
          front - side * 0.03,
          plot.floor + 2.7,
          plot.width * 0.42,
          0.27,
          0.12,
          finish,
        );
      } else if (taller && variant > 0.24 && variant < 0.72) {
        const h = plot.floor + step;
        const w = plot.width / 3.8;
        put(decor, plot, 0, front - side * 0.42, h, w, 0.17, 1.03, finish);
        put(
          decor,
          plot,
          0,
          front - side * 0.89,
          h + 0.87,
          w,
          0.064,
          0.072,
          0x454239,
        );
        for (let i = -3; i <= 3; i++)
          put(
            decor,
            plot,
            (w * i) / 6,
            front - side * 0.89,
            h + 0.48,
            0.047,
            0.77,
            0.048,
            0x454239,
          );
        put(
          decor,
          plot,
          w * 0.26,
          front - side * 0.8,
          h + 0.72,
          w * 0.29,
          0.18,
          0.33,
          0xa86647,
        );
        put(
          decor,
          plot,
          w * 0.26,
          front - side * 0.8,
          h + 0.9,
          w * 0.31,
          0.19,
          0.34,
          0x687341,
        );
      }
    }
    contactShadow(plot);
  }

  function landmark(plot: Plot, keep: boolean) {
    base(plot);
    const h = keep ? 21 : 12.5;
    const top = plot.floor + h;
    const colour = keep ? 0xc7b392 : 0xe2c495;
    const edge = plot.width / 2;
    put(
      stone,
      plot,
      0,
      0,
      plot.floor + h / 2,
      plot.width,
      h,
      plot.depth,
      colour,
    );
    put(
      trim,
      plot,
      0,
      0,
      top,
      plot.width + 0.75,
      0.58,
      plot.depth + 0.75,
      colour,
    );
    for (const side of [-1, 1]) {
      put(
        trim,
        plot,
        side * edge,
        0,
        top - 3.6,
        0.08,
        2.6,
        keep ? 0.44 : 1.2,
        0x42413a,
      );
      put(
        trim,
        plot,
        0,
        side * edge,
        top - 3.6,
        keep ? 0.44 : 1.2,
        2.6,
        0.08,
        0x42413a,
      );
    }
    if (keep) {
      const rim = edge + 0.08;
      for (const side of [-1, 1]) {
        put(
          stone,
          plot,
          side * rim,
          0,
          top + 0.44,
          0.62,
          0.78,
          plot.depth,
          colour,
        );
        put(
          stone,
          plot,
          0,
          side * rim,
          top + 0.44,
          plot.width,
          0.78,
          0.62,
          colour,
        );
        for (const u of [-rim, -rim / 3, rim / 3, rim]) {
          put(stone, plot, u, side * rim, top + 1.08, 1.24, 1.12, 1.02, colour);
        }
        for (const v of [-rim / 3, rim / 3]) {
          put(stone, plot, side * rim, v, top + 1.08, 1.02, 1.12, 1.24, colour);
        }
      }
    } else {
      put(
        peak,
        plot,
        0,
        0,
        top + 0.29,
        plot.width + 0.66,
        4.1,
        plot.depth + 0.66,
        0xa15338,
      );
    }
    contactShadow(plot);
  }

  function bend(y: number, offset: number, side: -1 | 1) {
    const a = bank(y - 12, side);
    const b = bank(y + 12, side);
    return (a + 2 * bank(y, side) + b) / 4 + side * offset;
  }
  function heading(y: number, side: -1 | 1) {
    return Math.atan2(48, bend(y + 24, 0, side) - bend(y - 24, 0, side));
  }
  function lane(
    from: number,
    to: number,
    offset: number,
    side: -1 | 1,
    width: number,
    kind: LaneKind,
    decor?: Batch,
  ) {
    const count = Math.ceil((to - from) / 3) + 1;
    let run: [number, number][] = [];
    function clear(x: number, y: number) {
      // Check the whole width, including intermediate rows on a sharp bend.
      const [a, b] = run.at(-1) ?? [x, y];
      const steps = Math.max(1, Math.ceil(Math.hypot(x - a, y - b) / 2));
      for (let i = 1; i <= steps; i++) {
        const east = T.MathUtils.lerp(a, x, i / steps),
          north = T.MathUtils.lerp(b, y, i / steps);
        for (const t of up) {
          const across = east + width * (t - 0.5);
          if (
            !usable(across, north) ||
            nearHouse(across, north, 1.2) ||
            world.surface(across, north).water
          )
            return false;
        }
      }
      return true;
    }
    function finishLane() {
      if (run.length < 2) return;
      ground.strips(
        run.length,
        (i, j) => [run[i][0] + width * (up[j] - 0.5), run[i][1]],
        (i, j) =>
          i === 0 || i === run.length - 1 || j === 0 || j === 5 ? 0 : 0.91,
        (j) =>
          kind === "road"
            ? j === 1 || j === 4
              ? 0x9c988c
              : 0x7d7b75
            : kind === "promenade"
              ? 0xcbbba1
              : 0xab9e87,
        0.24,
        kind === "road" ? 0 : 1,
      );
      if (kind === "promenade") {
        if (run.length < 4) return;
        const edge = (p: [number, number]) => p[0] - side * width * 0.33;
        for (let i = 1; i < run.length; i++) {
          const a = run[i - 1],
            b = run[i];
          const x = (edge(a) + edge(b)) / 2;
          const y = (a[1] + b[1]) / 2;
          const angle = Math.atan2(b[1] - a[1], edge(b) - edge(a));
          const width = Math.hypot(edge(b) - edge(a), b[1] - a[1]);
          const at = world.surface(x, y);
          const before = world.surface(edge(a), a[1]);
          const after = world.surface(edge(b), b[1]);
          if (at.water || Math.abs(before.height - after.height) > 0.48)
            continue;
          const low = Math.min(before.height, after.height, at.height);
          const floor = Math.max(before.height, after.height, at.height);
          const h = floor - low + 0.63;
          const plot = {
            x,
            y,
            angle,
            width,
            depth: 0.53,
            floor,
            foundation: low - 0.13,
          };
          put(quays, plot, 0, 0, low + h / 2 - 0.13, width, h, 0.53, 0xb8a68b);
          put(
            quayCoping,
            plot,
            0,
            0,
            low + h - 0.065,
            width,
            0.13,
            0.65,
            0xd5c8b3,
          );
          if (decor && i % 9 === 4) {
            const mast = -side * 0.14;
            const top = floor + 3.32;
            put(decor, plot, 0, mast, floor + 1.73, 0.11, 3.18, 0.11, 0x4b5148);
            put(decor, plot, 0, mast, top, 0.36, 0.47, 0.34, 0xe7d8b7);
            put(decor, plot, 0, mast, top + 0.24, 0.42, 0.12, 0.4, 0x4b5148);
          }
        }
      } else if (decor && kind === "road") {
        for (let i = 3; i < run.length - 3; i += 5) {
          const [x, y] = run[i];
          parkedCar(x + side * width * 0.33, y, heading(y, side), decor);
        }
      }
    }
    for (let i = 0; i < count; i++) {
      const y = T.MathUtils.lerp(from, to, i / (count - 1));
      const x = bend(y, offset, side);
      if (
        usable(x - width / 2, y) &&
        usable(x + width / 2, y) &&
        !world.surface(x - width / 2, y).water &&
        !world.surface(x + width / 2, y).water &&
        world.surface(x, y).normal.z >= 0.91 &&
        clear(x, y)
      )
        run.push([x, y]);
      else {
        finishLane();
        run = [];
      }
    }
    finishLane();
  }

  function parkedCar(x: number, y: number, angle: number, decor: Batch) {
    const plot: Plot = {
      x,
      y,
      angle,
      width: 4.12,
      depth: 1.71,
      floor: 0,
      foundation: 0,
    };
    let low = Infinity;
    let high = -Infinity;
    for (const u of [-2.2, 0, 2.2]) {
      for (const v of [-1, 0, 1]) {
        const [a, b] = local(plot, u, v);
        const at = world.surface(a, b);
        if (!usable(a, b) || nearHouse(a, b, 0.9) || at.water) return;
        low = Math.min(low, at.height);
        high = Math.max(high, at.height);
      }
    }
    if (high - low > 0.29) return;
    const ground = (low + high) / 2 + 0.24;
    const paint = [0x995040, 0xcdc6b8, 0x667675, 0x496074, 0x404645][
      Math.abs(Math.round(x * 13 + y)) % 5
    ];
    put(decor, plot, 0, 0, ground + 0.48, 4.12, 0.51, 1.71, paint);
    put(decor, plot, 0.07, 0, ground + 0.91, 2.22, 0.42, 1.48, 0x43595f);
    put(decor, plot, 0.03, 0, ground + 1.15, 1.88, 0.1, 1.42, paint);
    for (const side of [-1, 1]) {
      for (const u of [-1.23, 1.23])
        put(
          decor,
          plot,
          u,
          side * 0.8,
          ground + 0.24,
          0.52,
          0.5,
          0.22,
          0x2d302c,
        );
      put(
        decor,
        plot,
        2.08,
        side * 0.55,
        ground + 0.53,
        0.06,
        0.12,
        0.34,
        0xffedc4,
      );
      put(
        decor,
        plot,
        -2.08,
        side * 0.58,
        ground + 0.52,
        0.06,
        0.15,
        0.25,
        0x9a4134,
      );
    }
  }

  function crossLane(x: number, y: number, side: -1 | 1, length: number) {
    const rows = Math.ceil(length / 3);
    const point = (i: number, j: number) =>
      [x + 3 * side * i, y + 0.1 * i + (up[j] - 0.5) * 4.8] as const;
    for (let i = 0; i < rows; i++) {
      for (const j of [0, 5]) {
        const [u, v] = point(i, j);
        if (!usable(u, v) || nearHouse(u, v)) return;
        const s = world.surface(u, v);
        if (s.water || s.normal.z < 0.88) return;
      }
    }
    ground.strips(
      rows,
      point,
      (i, j) => (i === 0 || i === rows - 1 || j === 0 || j === 5 ? 0 : 0.9),
      () => 0xa39a81,
      0.27,
      1,
    );
  }

  // Decorative locations are relative to the landing area. The denser
  // waterfront blocks taper into villas, and each bank has its own gaps.
  const blocks = [
    { site: 795, extent: 305, rows: 7, side: 1, tower: true },
    { site: -510, extent: 205, rows: 5, side: 1, tower: true },
    { site: 1840, extent: 170, rows: 4, side: 1 },
    { site: 2420, extent: 155, rows: 4, side: 1 },
    { site: 3000, extent: 160, rows: 5, side: 1 },
    { site: -2010, extent: 215, rows: 6, side: 1 },
    { site: -3400, extent: 145, rows: 5, side: 1 },
    { site: -5450, extent: 195, rows: 6, side: 1 },
    { site: -335, extent: 190, rows: 4, side: -1 },
    { site: 2100, extent: 180, rows: 5, side: -1 },
    { site: 2870, extent: 285, rows: 8, side: -1 },
    { site: 4790, extent: 320, rows: 8, side: -1 },
    { site: -2030, extent: 210, rows: 5, side: -1 },
    { site: -3825, extent: 230, rows: 7, side: -1 },
  ] as const;
  for (const block of blocks) {
    const { extent, side, rows } = block;
    const mid = target.y + block.site;
    const decor = "tower" in block ? detailBatch(mid) : undefined;
    if ("tower" in block) {
      const keep = block.site > 0;
      for (const shift of [0, 27, -29, 68]) {
        const y = mid + shift;
        const x = bend(y, keep ? 37 : 45, side);
        const width = keep ? 9.5 : 5.2;
        const plot = level(x, y, heading(y, side), width, width, 0.93);
        if (plot) {
          landmark(plot, keep);
          if (keep) {
            let enclosure: Plot | undefined;
            for (const [u, v] of [
              [22, 0],
              [17, 15],
              [-16, 15],
              [2, 20],
              [-19, 3],
            ]) {
              const [east, north] = local(plot, u, v);
              enclosure = level(east, north, plot.angle, 15.5, 17.5, 0.88);
              if (enclosure) break;
            }
            if (enclosure) {
              base(enclosure, true);
              const floor = enclosure.floor;
              put(
                trim,
                enclosure,
                0,
                0,
                floor + 0.02,
                14.8,
                0.21,
                17,
                0xa49878,
                true,
              );
              for (const side of [-1, 1]) {
                put(
                  stone,
                  enclosure,
                  side * 7.1,
                  0,
                  floor + 3.1,
                  1.34,
                  6.2,
                  17.5,
                  0xc6b79c,
                );
                put(
                  stone,
                  enclosure,
                  0,
                  side * 8.04,
                  floor + 3.1,
                  15.5,
                  6.2,
                  1.42,
                  0xc6b79c,
                );
                put(
                  trim,
                  enclosure,
                  side * 7.11,
                  0,
                  floor + 6.25,
                  1.51,
                  0.27,
                  17.75,
                  0xafa08a,
                );
                put(
                  trim,
                  enclosure,
                  0,
                  side * 8.06,
                  floor + 6.25,
                  15.75,
                  0.27,
                  1.62,
                  0xafa08a,
                );
                for (const v of [-4.6, -1.5, 1.5, 4.6])
                  put(
                    stone,
                    enclosure,
                    side * 7.1,
                    v,
                    floor + 7,
                    1.34,
                    1.3,
                    1.4,
                    0xc6b79c,
                  );
              }
              for (let u = -6.4; u <= 6.4; u += 3.2) {
                for (const v of [-7.8, 7.8]) {
                  put(
                    stone,
                    enclosure,
                    u,
                    v,
                    enclosure.floor + 7,
                    1.4,
                    1.3,
                    1.4,
                    0xc6b79c,
                  );
                }
              }
              contactShadow(enclosure);
            }
          }
          break;
        }
      }
    }
    const streetCrossing = mid - extent * 0.27;
    for (let row = 0; row < rows; row++) {
      const offset = 30 + 24 * row;
      const length = extent * (1 - 0.077 * row);
      for (
        let y = mid - length + 4 * (row % 3);
        y < mid + length;
        y += 12 + 14 * rand()
      ) {
        const central = Math.abs(y - mid) < 0.62 * extent && row < rows - 1;
        if (row < 3 && Math.abs(y - streetCrossing) < 12.5) continue;
        if (rand() > (central ? 0.94 : 0.68)) continue;
        const x = bend(y, offset + 9.5 * (rand() - 0.5), side);
        const angle = heading(y, side) + 0.54 * (rand() - 0.5);
        const width = (central ? 10 : 7.5) + 9.2 * rand();
        const depth = 8.3 + 5.7 * rand();
        const plot = level(x, y, angle, width, depth, 0.921);
        if (plot)
          house(
            plot,
            central && rand() < 0.62,
            side,
            row <= 3 ? decor : undefined,
            row === 0 && central && Math.sin(x * 1.29 + y * 0.37) > -0.37,
          );
      }
    }
  }
  for (const [from, to, side] of [
    [-5100, -220, 1],
    [355, 3310, 1],
    [-3900, 2900, -1],
  ] as const) {
    for (let y = target.y + from; y < target.y + to; y += 61 + rand() * 170) {
      const x = bend(y, 22 + 105 * rand(), side);
      const plot = level(
        x,
        y,
        heading(y, side) + 0.42 * (rand() - 0.5),
        10.4,
        7.8,
        0.945,
      );
      if (plot) house(plot, false, side);
    }
  }
  // All footprints must be known, including isolated houses between villages.
  for (const { site, extent, side, rows } of blocks) {
    const mid = target.y + site;
    const decor = closeDetails.get(mid);
    lane(
      mid - extent * 1.12,
      mid + extent * 1.12,
      14,
      side,
      7.8,
      "road",
      decor,
    );
    if (decor)
      lane(mid - extent, mid + extent, 5.2, side, 5.1, "promenade", decor);
    for (let row = 0; row < Math.min(4, rows); row++) {
      const length = extent * (1 - 0.077 * row);
      lane(mid - length, mid + length, 41 + 24 * row, side, 4.2, "alley");
    }
    const streetCrossing = mid - extent * 0.27;
    const x = bend(streetCrossing, 14, side);
    if (Number.isFinite(x))
      crossLane(x, streetCrossing, side, Math.min(78, rows * 24));
  }
  function instanceMesh({
    geometry,
    material,
    name,
    matrices,
    colors,
    openGround,
  }: Batch) {
    if (!matrices.length) return;
    const mesh = new T.InstancedMesh(geometry, material, matrices.length);
    const color = new T.Color();
    for (const [i, matrix] of matrices.entries()) {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, color.setHex(colors[i]));
    }
    if (openGround) plantOpenGround.set(mesh, openGround);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }
  for (const b of batches) {
    const mesh = instanceMesh(b);
    if (mesh) group.add(mesh);
  }
  for (const [mid, b] of closeDetails) {
    const mesh = instanceMesh(b);
    const x = bend(mid, 62, 1);
    if (!mesh || !Number.isFinite(x)) continue;
    const lod = new T.LOD();
    lod.name = "Old-town street detail";
    lod.position.set(x, world.surface(x, mid).height, -mid);
    mesh.position.copy(lod.position).negate();
    mesh.castShadow = false;
    lod.addLevel(mesh, 0);
    lod.addLevel(new T.Object3D(), 685, 0.12);
    group.add(lod);
  }
  if (group.children.length) {
    ground.finish();
    scene.add(group);
  }
  return nearHouse;
}
