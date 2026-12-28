import * as T from "three";
import { areaInfo } from "../areas";
import { airShader, type Atmosphere } from "./atmosphere";
import { center, contains, inside, type Terrain } from "../sim/area";
import { plantClearance } from "./plant-clearance";
import { landCover, type Cover } from "./land-cover";
import { groveRows } from "./groves";
import type { OrthoData } from "./ortho-data";
import type { VegetationData } from "./vegetation-data";

type Species = "wood" | "fir" | "olive" | "cypress" | "vine";
type Tree = {
  x: number;
  y: number;
  z: number;
  width: number;
  depth?: number;
  height: number;
  angle: number;
  tint: number;
  species: Species;
};
type Cluster = [
  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  rz: number,
];

const crowns: Record<Species, Cluster[]> = {
  wood: [
    [-0.07, 0.7, 0.025, 0.3, 0.237, 0.28],
    [-0.29, 0.52, -0.07, 0.185, 0.163, 0.217],
    [0.28, 0.64, 0.095, 0.205, 0.239, 0.217],
    [0.025, 0.68, -0.253, 0.239, 0.209, 0.231],
    [-0.11, 0.598, 0.253, 0.251, 0.192, 0.217],
    [0.105, 0.841, -0.048, 0.235, 0.167, 0.224],
  ],
  fir: [
    [-0.015, 0.27, -0.018, 0.348, 0.088, 0.32],
    [0.022, 0.391, -0.024, 0.309, 0.091, 0.284],
    [-0.021, 0.513, 0.027, 0.25, 0.095, 0.244],
    [0.022, 0.632, -0.02, 0.193, 0.101, 0.191],
    [-0.005, 0.743, 0.02, 0.148, 0.101, 0.143],
    [-0.032, 0.839, 0.007, 0.107, 0.11, 0.103],
    [-0.036, 0.939, 0.014, 0.047, 0.079, 0.044],
  ],
  olive: [
    [-0.242, 0.69, 0.12, 0.237, 0.181, 0.23],
    [0.251, 0.62, 0.105, 0.232, 0.153, 0.235],
    [-0.178, 0.773, -0.221, 0.208, 0.174, 0.23],
    [0.212, 0.79, -0.207, 0.234, 0.172, 0.225],
    [-0.04, 0.574, 0.257, 0.195, 0.139, 0.182],
    [0.01, 0.842, -0.031, 0.198, 0.166, 0.184],
  ],
  cypress: [
    [-0.017, 0.23, -0.045, 0.375, 0.2, 0.35],
    [0.034, 0.39, 0.018, 0.395, 0.23, 0.414],
    [-0.031, 0.52, 0.026, 0.335, 0.231, 0.345],
    [0.002, 0.66, -0.014, 0.31, 0.205, 0.28],
    [-0.065, 0.79, 0.02, 0.232, 0.161, 0.22],
    [-0.093, 0.91, 0.024, 0.14, 0.106, 0.14],
  ],
  vine: [
    [-0.37, 0.68, 0.01, 0.15, 0.25, 0.38],
    [-0.2, 0.66, -0.07, 0.17, 0.31, 0.38],
    [-0.01, 0.78, 0.019, 0.17, 0.25, 0.43],
    [0.19, 0.69, -0.008, 0.18, 0.31, 0.44],
    [0.36, 0.77, -0.045, 0.16, 0.29, 0.36],
  ],
};

function hash(x: number, y: number, salt: number) {
  let bits = Math.imul(x, 0x45d9f3b) ^ Math.imul(y, 0x119de1f3) ^ salt;
  bits = Math.imul(bits ^ (bits >>> 16), 0x7feb352d);
  bits = Math.imul(bits ^ (bits >>> 15), 0x846ca68b);
  return ((bits ^ (bits >>> 16)) >>> 0) / 4294967296;
}

function patch(x: number, y: number, scale: number) {
  const u = x / scale;
  const v = y / scale;
  const i = Math.floor(u);
  const j = Math.floor(v);
  const a = u - i;
  const b = v - j;
  const s = a * a * (3 - 2 * a);
  const t = b * b * (3 - 2 * b);
  return T.MathUtils.lerp(
    T.MathUtils.lerp(hash(i, j, 17), hash(i + 1, j, 17), s),
    T.MathUtils.lerp(hash(i, j + 1, 17), hash(i + 1, j + 1, 17), s),
    t,
  );
}

// Keep the shaded forest floor in register with the visible canopy at the
// edge of meadows and beyond the region where we can afford individual trees.
export const forestShader = `
  float woodlandHash(ivec2 cell) {
    uint h=uint(cell.x)*0x45d9f3bu ^ uint(cell.y)*0x119de1f3u ^ 17u;
    h=(h^(h>>16u))*0x7feb352du;
    h=(h^(h>>15u))*0x846ca68bu;
    return float(h^(h>>16u))/4294967296.;
  }
  float woodlandPatch(vec2 p) {
    ivec2 cell=ivec2(floor(p));
    vec2 f=fract(p);
    vec2 t=f*f*(3.-2.*f);
    return mix(
      mix(woodlandHash(cell),woodlandHash(cell+ivec2(1,0)),t.x),
      mix(woodlandHash(cell+ivec2(0,1)),woodlandHash(cell+ivec2(1)),t.x),
      t.y
    );
  }
  float forestCover(vec3 p) {
    vec2 at=vec2(p.x,-p.z);
    float mass=.61*woodlandPatch(at/610.)+.25*woodlandPatch(at/175.)+.14*woodlandPatch(at/39.);
    float high=alpineBase>0. ? smoothstep(1830.,2180.,p.y) : smoothstep(1250.,1740.,p.y);
    return smoothstep(.37+.31*high,.62+.28*high,mass)*(alpineBase>0. ? 1.-high : 1.);
  }
`;

// Each silhouette is built from interlocking branch masses with individual
// crown, bark and underside shading. The same main masses survive each LOD.
function treeGeometry(species: Species, detailed: boolean) {
  const broadleaf = species === "wood" || species === "olive";
  const crown = new T.IcosahedronGeometry(
    1,
    detailed ? (broadleaf ? 2 : 1) : 0,
  );
  const tips = new T.IcosahedronGeometry(1, 0);
  const branch = new T.CylinderGeometry(0.52, 1, 1, detailed ? 6 : 4);
  const positions: number[] = [];
  const normals: number[] = [];
  const surfaces: number[] = [];
  const sprayUV: number[] = [];
  const primitive = new T.Vector3();
  const normal = new T.Vector3();
  const up = new T.Vector3(0, 1, 0);
  function twig(a: T.Vector3, b: T.Vector3, radius: number) {
    const axis = b.clone().sub(a);
    const height = axis.length();
    const q = new T.Quaternion().setFromUnitVectors(up, axis.normalize());
    const middle = a.clone().lerp(b, 0.5);
    const p = branch.getAttribute("position");
    const n = branch.getAttribute("normal");
    const index = branch.getIndex()!;
    for (let i = 0; i < index.count; i++) {
      const k = index.getX(i);
      primitive
        .fromBufferAttribute(p, k)
        .multiplyScalar(radius)
        .setY(p.getY(k) * height)
        .applyQuaternion(q)
        .add(middle);
      normal.fromBufferAttribute(n, k).applyQuaternion(q);
      positions.push(primitive.x, primitive.y, primitive.z);
      normals.push(normal.x, normal.y, normal.z);
      surfaces.push(0, 0.75);
      sprayUV.push(0, 0);
    }
  }

  function leaves(
    [x, y, z, rx, ry, rz]: Cluster,
    branchIndex: number,
    shade: number,
    isTip = false,
    angle = 0,
  ) {
    const p = (isTip ? tips : crown).getAttribute("position");
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i);
      const v = p.getY(i);
      const w = p.getZ(i);
      const azimuth = Math.atan2(w, u);
      const lobed =
        1 +
        0.12 * Math.sin(3 * azimuth + 4 * v + branchIndex) * (1 - v * v) +
        0.09 *
          Math.sin(9 * u + 2.7 * v + branchIndex) *
          Math.cos(7.5 * w - 3.9 * v) +
        (broadleaf
          ? 0.065 * Math.sin(16 * u - 8 * v) * Math.sin(13 * w + branchIndex)
          : 0);
      const taper = species === "fir" ? 1 - 0.47 * v : 1;
      const dx = rx * u * lobed * taper;
      const dz = rz * w * lobed * taper;
      positions.push(
        x + ca * dx - sa * dz,
        y + ry * v * lobed - (species === "fir" ? 0.11 * ry * u : 0),
        z + sa * dx + ca * dz,
      );
      normal
        .set(
          (ca * u) / rx - (sa * w) / rz,
          (v + (species === "fir" ? 0.21 * (1 - v * v) : 0)) / ry,
          (sa * u) / rx + (ca * w) / rz,
        )
        .normalize();
      normals.push(normal.x, normal.y, normal.z);
      surfaces.push(1, shade);
      sprayUV.push(0, 0);
    }
  }

  const faceU = new T.Vector3();
  const faceV = new T.Vector3();
  const corners = [
    [0, 0],
    [1, 0],
    [0, 1],
    [0, 1],
    [1, 0],
    [1, 1],
  ];
  function spray([x, y, z, rx, ry, rz]: Cluster, i: number, j: number) {
    const theta = j * 2.4 + i * 0.94;
    const v = -0.75 + 1.6 * hash(i, j, 736);
    const r = Math.sqrt(1 - v * v);
    const u = r * Math.cos(theta);
    const w = r * Math.sin(theta);
    normal.set(u, v, w);
    faceU.crossVectors(up, normal).normalize();
    faceV.crossVectors(normal, faceU);
    // Let each shoot emerge from inside the crown. A purely tangential
    // cutout would look detached when seen edge-on from below.
    faceV.multiplyScalar(0.66).addScaledVector(normal, 0.75);
    const size = 0.37 + 0.35 * hash(j, i, 115);
    const fine =
      species === "olive" || species === "fir" || species === "cypress";
    for (const [s, t] of corners) {
      primitive
        .copy(faceU)
        .multiplyScalar((s * 2 - 1) * size * (fine ? 0.63 : 1))
        .addScaledVector(
          faceV,
          (t * 2 - 1) * size * (species === "fir" ? 0.71 : 1),
        );
      positions.push(
        x + rx * (u * 0.93 + primitive.x),
        y + ry * (v * 0.93 + primitive.y),
        z + rz * (w * 0.93 + primitive.z),
      );
      normals.push(normal.x, normal.y, normal.z);
      surfaces.push(2, 0.83 + 0.28 * hash(i, j, 18));
      sprayUV.push(s, t);
    }
  }

  const olive = species === "olive";
  const fir = species === "fir";
  const vine = species === "vine";
  const fork = new T.Vector3(
    olive ? 0.068 : -0.022,
    olive ? 0.33 : 0.37,
    0.013,
  );
  const foot = new T.Vector3(0, -0.07, 0);
  if (olive) {
    const bend = new T.Vector3(-0.027, 0.15, 0.016);
    twig(foot, bend, 0.073);
    twig(bend, fork, 0.046);
  } else {
    twig(foot, fork, vine ? 0.013 : 0.031);
  }
  twig(
    fork,
    new T.Vector3(olive ? -0.04 : -0.032, fir ? 0.87 : 0.62, 0.018),
    olive ? 0.038 : vine ? 0.008 : 0.021,
  );
  if (vine) {
    for (const x of [-0.41, 0.39]) {
      twig(new T.Vector3(x, -0.07, 0), new T.Vector3(x, 0.82, 0), 0.008);
    }
  }
  for (const [i, lobe] of crowns[species].entries()) {
    const [x, y, z, rx, ry, rz] = lobe;
    leaves(lobe, i, 0.8 + 0.25 * hash(i, 2, 5));
    if (olive || (detailed && species === "wood")) {
      twig(
        fork.clone().lerp(new T.Vector3(-0.03, 0.57, 0.016), i * 0.13),
        new T.Vector3(x, y, z),
        olive ? 0.038 - i * 0.0035 : 0.017,
      );
    }
    if (detailed) {
      for (let j = 0; j < (vine ? 7 : broadleaf ? 19 : 14); j++)
        spray(lobe, i, j);
    }
    // Both meshes retain the outer branch tips that define each silhouette.
    const tipsPerLobe = fir ? (i < 5 ? 4 : 0) : detailed ? 4 : 2;
    for (let j = 0; j < tipsPerLobe; j++) {
      const a =
        i * 2.399 +
        j * (fir ? Math.PI * 0.5 : 2.39) +
        (fir ? 0.46 * (hash(i, j, 871) - 0.5) : 0);
      const weight = 0.67 + 0.16 * hash(i, j, 19);
      const push = fir ? 0.66 + 0.3 * hash(j, i, 88) : 0.79;
      leaves(
        [
          x + Math.cos(a) * rx * push,
          y +
            ry * (fir ? -0.42 + 0.24 * weight : -0.14 + 0.83 * hash(j, i, 172)),
          z + Math.sin(a) * rz * push,
          rx * weight * (fir ? 0.89 : 0.61),
          ry * weight * (species === "cypress" ? 1.08 : 0.64),
          rz * weight * (fir ? 0.44 : 0.72),
        ],
        7 + i * 4 + j,
        0.84 + 0.26 * hash(i, j, 24),
        true,
        a,
      );
    }
  }
  crown.dispose();
  tips.dispose();
  branch.dispose();
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new T.Float32BufferAttribute(normals, 3));
  geometry.setAttribute(
    "surfaceTone",
    new T.Float32BufferAttribute(surfaces, 2),
  );
  geometry.setAttribute("sprayUV", new T.Float32BufferAttribute(sprayUV, 2));
  geometry.computeBoundingSphere();
  return geometry;
}

// A repeating leaf-scale relief samples softened cell edges at a distance.
// It is stored as linear scalar data so it can also modulate bark.
// A small repeating volume gives the canopy a porous, irregular surface.
// RGB encodes the outward density gradient, alpha the amount of foliage.
// Both are sampled in metres, so the tufts stay put when the view changes.
function leafClusters() {
  const n = 32;
  const data = new Uint8Array(4 * n ** 3);
  const index = (x: number, y: number, z: number) =>
    4 * (((x + n) % n) + n * (((y + n) % n) + n * ((z + n) % n)));
  for (let i = 3; i < data.length; i += 4)
    data[i] = Math.floor(256 * hash(i, 8, 207));
  const density = (x: number, y: number, z: number) => data[index(x, y, z) + 3];
  for (let z = 0; z < n; z++)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const i = index(x, y, z);
        data[i] = 128 + 0.5 * (density(x - 1, y, z) - density(x + 1, y, z));
        data[i + 1] = 128 + 0.5 * (density(x, y - 1, z) - density(x, y + 1, z));
        data[i + 2] = 128 + 0.5 * (density(x, y, z - 1) - density(x, y, z + 1));
      }
  const map = new T.Data3DTexture(data, n, n, n);
  map.wrapS = map.wrapT = map.wrapR = T.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}

function leafTexture() {
  const size = 256;
  const pixels = new Uint8Array(size * size * 2);
  function periodic(x: number, y: number, cells: number) {
    const u = (x * cells) / size;
    const v = (y * cells) / size;
    const i = Math.floor(u);
    const j = Math.floor(v);
    const a = u - i;
    const b = v - j;
    const s = a * a * (3 - 2 * a);
    const t = b * b * (3 - 2 * b);
    const n = (a: number, b: number) => hash(a % cells, b % cells, 718);
    return T.MathUtils.lerp(
      T.MathUtils.lerp(n(i, j), n(i + 1, j), s),
      T.MathUtils.lerp(n(i, j + 1), n(i + 1, j + 1), s),
      t,
    );
  }
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const sprays = periodic(x, y, 7);
      const cluster = periodic(x, y, 21);
      const leaf = periodic(x, y, 52);
      pixels[2 * (x + y * size)] = Math.round(
        255 *
          (0.5 * sprays +
            0.23 * cluster +
            0.22 * leaf +
            0.05 * hash(x, y, 671)),
      );
    }
  // The red channel tiles across the big lobes. Stamp leaves in pairs
  // along a stem, with a bright fold down the midrib. Green is a separate
  // cutout for the shoots that break up the outer edge of the canopy.
  function blade(
    x: number,
    y: number,
    a: number,
    radius: number,
    light: number,
    cutout: boolean,
  ) {
    const u = Math.cos(a),
      v = Math.sin(a);
    for (let j = Math.floor(y - radius); j <= y + radius; j++)
      for (let k = Math.floor(x - radius); k <= x + radius; k++) {
        const along = ((k - x) * u + (j - y) * v) / radius;
        const across = ((j - y) * u - (k - x) * v) / radius;
        const rim = Math.abs(along) + 3.8 * across * across;
        if (rim >= 1) continue;
        const opacity = 1 - T.MathUtils.smoothstep(rim, 0.72, 1);
        const index = 2 * (((k + size) % size) + ((j + size) % size) * size);
        if (cutout) {
          pixels[index + 1] = Math.max(
            pixels[index + 1],
            Math.round(255 * opacity),
          );
        } else {
          const fold = Math.abs(across) < 0.085 ? 40 : across > 0 ? 14 : -14;
          pixels[index] = Math.round(
            T.MathUtils.lerp(pixels[index], light + fold, 0.68 * opacity),
          );
        }
      }
  }
  for (let i = 0; i < 180; i++) {
    const a = hash(i, 8, 57) * Math.PI * 2;
    const x = size * hash(i, 1, 39),
      y = size * hash(i, 5, 85);
    for (let j = 0; j < 7; j++) {
      const radius = 5 + hash(i, j, 61) * 6;
      const tilt = a + (j % 2 ? 0.77 : -0.77);
      const cx = x + j * 3 * Math.cos(a) + radius * 0.82 * Math.cos(tilt);
      const cy = y + j * 3 * Math.sin(a) + radius * 0.82 * Math.sin(tilt);
      blade(cx, cy, tilt, radius, 38 + 168 * hash(i, j, 9), false);
    }
  }
  for (let i = 0; i < 5; i++) {
    const angle = 0.29 + i * 0.637;
    for (let j = 0; j < 20; j++) {
      const t = 0.07 + j * 0.041;
      const a = angle + 0.13 * Math.sin(4 * t + i);
      const tilt = a + (j % 2 ? 0.76 : -0.77);
      const radius = 0.035 + 0.027 * hash(i, j, 219);
      const x = 0.5 + 0.38 * Math.cos(a) * t + 0.8 * radius * Math.cos(tilt);
      const y =
        0.12 + (0.68 * Math.sin(a) + 0.11) * t + 0.8 * radius * Math.sin(tilt);
      blade(x * size, y * size, tilt, radius * size, 0, true);
    }
  }
  const map = new T.DataTexture(pixels, size, size, T.RGFormat);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Bake the middle LOD itself, keeping the branch silhouettes and lighting
// aligned as these meshes give way to a single distant quad.
const atlasAzimuths = 4;
const atlasElevations = 6;
const atlasSize = 96;
const atlasGutter = 4;

function crownAtlas(species: Species) {
  const stride = atlasSize * atlasAzimuths;
  const data = new Uint8Array(stride * atlasSize * atlasElevations * 4);
  const mesh = treeGeometry(species, false);
  const position = mesh.getAttribute("position");
  const normal = mesh.getAttribute("normal");
  const tone = mesh.getAttribute("surfaceTone");
  const depths = new Float32Array(atlasSize * atlasSize);
  const projected = new Float32Array(position.count * 3);
  const reach = 1.34;
  const pixelsPerUnit = (atlasSize - 2 * atlasGutter) / reach;
  const point = new T.Vector3();
  const direction = new T.Vector3();
  const eye = new T.Vector3();
  const right = new T.Vector3();
  const vertical = new T.Vector3();
  const n = new T.Vector3();
  const aNormal = new T.Vector3();
  const bNormal = new T.Vector3();
  const cNormal = new T.Vector3();
  for (let row = 0; row < atlasElevations; row++) {
    const elevation = T.MathUtils.degToRad(-18 + row * 21.6);
    for (let col = 0; col < atlasAzimuths; col++) {
      const azimuth = (col * 2 * Math.PI) / atlasAzimuths;
      direction.set(Math.sin(azimuth), 0, Math.cos(azimuth));
      right.set(direction.z, 0, -direction.x);
      eye
        .copy(direction)
        .multiplyScalar(Math.cos(elevation))
        .setY(Math.sin(elevation));
      vertical.crossVectors(eye, right);
      depths.fill(-Infinity);
      for (let vertex = 0; vertex < position.count; vertex++) {
        point.fromBufferAttribute(position, vertex);
        point.y -= 0.5;
        const index = vertex * 3;
        projected[index] = point.dot(right) * pixelsPerUnit + atlasSize / 2;
        projected[index + 1] =
          point.dot(vertical) * pixelsPerUnit + atlasSize / 2;
        projected[index + 2] = point.dot(eye);
      }
      for (let vertex = 0; vertex < position.count; vertex += 3) {
        if (tone.getX(vertex) < 0.5) continue;
        const a = vertex * 3;
        const ax = projected[a];
        const ay = projected[a + 1];
        const ux = projected[a + 3] - ax;
        const uy = projected[a + 4] - ay;
        const vx = projected[a + 6] - ax;
        const vy = projected[a + 7] - ay;
        const determinant = ux * vy - uy * vx;
        if (determinant < 0.0001) continue;
        const x0 = Math.max(atlasGutter, Math.floor(ax + Math.min(0, ux, vx)));
        const x1 = Math.min(
          atlasSize - atlasGutter,
          Math.ceil(ax + Math.max(0, ux, vx)),
        );
        const y0 = Math.max(atlasGutter, Math.floor(ay + Math.min(0, uy, vy)));
        const y1 = Math.min(
          atlasSize - atlasGutter,
          Math.ceil(ay + Math.max(0, uy, vy)),
        );
        aNormal.fromBufferAttribute(normal, vertex);
        bNormal.fromBufferAttribute(normal, vertex + 1);
        cNormal.fromBufferAttribute(normal, vertex + 2);
        const shade = tone.getY(vertex);
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            const dx = x + 0.5 - ax;
            const dy = y + 0.5 - ay;
            const wb = (dx * vy - dy * vx) / determinant;
            const wc = (ux * dy - uy * dx) / determinant;
            const wa = 1 - wb - wc;
            if (wa < 0 || wb < 0 || wc < 0) continue;
            const depth =
              wa * projected[a + 2] +
              wb * projected[a + 5] +
              wc * projected[a + 8];
            const pixel = x + y * atlasSize;
            if (depth <= depths[pixel]) continue;
            depths[pixel] = depth;
            n.copy(aNormal)
              .multiplyScalar(wa)
              .addScaledVector(bNormal, wb)
              .addScaledVector(cNormal, wc)
              .normalize();
            const height =
              wa * position.getY(vertex) +
              wb * position.getY(vertex + 1) +
              wc * position.getY(vertex + 2);
            const canopyLight = T.MathUtils.smoothstep(height, 0.16, 0.88);
            const leafDetail = 0.52 * patch(x, y, 5) + 0.48 * hash(x, y, 415);
            const index =
              4 * (col * atlasSize + x + (row * atlasSize + y) * stride);
            data[index] = Math.round(127.5 * (1 + n.dot(right)));
            data[index + 1] = Math.round(127.5 * (1 + n.dot(vertical)));
            data[index + 2] = Math.round(127.5 * (1 + n.dot(eye)));
            data[index + 3] =
              128 +
              Math.round(
                127 * (0.46 * canopyLight + 0.16 * shade + 0.38 * leafDetail),
              );
          }
        }
      }
    }
  }
  mesh.dispose();
  // Extend edge normals under the transparent border for the atlas mipmaps.
  for (let i = 0; i < 3; i++) {
    const previous = data.slice();
    for (let y = 1; y < atlasSize * atlasElevations - 1; y++)
      for (let x = 1; x < stride - 1; x++) {
        const index = 4 * (x + y * stride);
        if (previous[index] || previous[index + 1] || previous[index + 2])
          continue;
        for (const neighbor of [
          index - 4,
          index + 4,
          index - stride * 4,
          index + stride * 4,
        ]) {
          if (
            !previous[neighbor] &&
            !previous[neighbor + 1] &&
            !previous[neighbor + 2]
          )
            continue;
          data.set(previous.subarray(neighbor, neighbor + 3), index);
          break;
        }
      }
  }
  // Coarse mipmaps reach far beyond the dilated rim. Face the remaining
  // background to the viewer so small crowns never gain a black outline.
  for (let i = 0; i < data.length; i += 4)
    if (!data[i] && !data[i + 1] && !data[i + 2]) {
      data[i] = data[i + 1] = 128;
      data[i + 2] = 255;
    }
  const atlas = new T.DataTexture(data, stride, atlasSize * atlasElevations);
  atlas.generateMipmaps = true;
  atlas.minFilter = T.LinearMipmapLinearFilter;
  atlas.magFilter = T.LinearFilter;
  atlas.needsUpdate = true;
  return atlas;
}

const palette = {
  wood: { shade: 0x24382a, light: 0x7a9150, bark: 0x635342, scale: 0.85 },
  fir: { shade: 0x1d3630, light: 0x5c7c4d, bark: 0x584d42, scale: 1.32 },
  olive: { shade: 0x3a4735, light: 0xa2a87b, bark: 0x776a57, scale: 1.1 },
  cypress: { shade: 0x182b24, light: 0x5e733f, bark: 0x594a35, scale: 1.45 },
  vine: { shade: 0x374726, light: 0x808d47, bark: 0x65523b, scale: 0.73 },
};

function foliageUniforms(species: Species, air: Atmosphere) {
  const { shade, light, bark, scale } = palette[species];
  return {
    foliageShade: {
      value: new T.Color().setHex(shade, T.LinearSRGBColorSpace),
    },
    foliageLight: {
      value: new T.Color().setHex(light, T.LinearSRGBColorSpace),
    },
    barkColour: { value: new T.Color().setHex(bark, T.LinearSRGBColorSpace) },
    leafScale: { value: scale },
    ...air,
  };
}

const foliageLighting = `
  uniform vec3 foliageShade;
  uniform vec3 foliageLight;
  ${airShader}
  vec3 crownColour(vec3 normal,vec3 viewDir,vec3 tint,float dapple,float exposure){
    float incidence=dot(normal,sunDir);
    float direct=smoothstep(-.28,.88,incidence+.72*(dapple-.5));
    float againstSun=pow(max(0.,dot(-viewDir,sunDir)),3.);
    float rim=1.-abs(dot(viewDir,normal));
    float through=(.13+.87*againstSun)*smoothstep(.2,.94,rim)*(.3+.7*dapple);
    float sky=smoothstep(-.67,.67,normal.y);
    vec3 shaded=foliageShade*(.66+.3*sky+.34*dapple);
    vec3 lit=foliageLight*(.72+.54*dapple);
    lit+=vec3(.09,.076,.027)*sky*smoothstep(.57,1.,dapple);
    vec3 leaves=mix(shaded,lit,.09+.91*direct)*tint;
    return (leaves+vec3(.32,.23,.062)*through)*exposure;
  }
  vec3 crownAir(vec3 colour,vec3 position,float distanceToTree){
    colour*=.52+.48*cloudShade(position);
    float haze=hazeAmount(distanceToTree,warmth);
    colour*=mix(vec3(1.),vec3(1.,.742,.617),warmth);
    return mix(colour,hazeColour(warmth),haze);
  }
`;

const atlasGrid = `
  const vec2 tiles=vec2(${atlasAzimuths}.0,${atlasElevations}.0);
  const float gutter=${atlasGutter / atlasSize};
  const float interior=1.-2.*gutter;
`;

function distantMaterial(species: Species, air: Atmosphere) {
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: {
      atlas: { value: crownAtlas(species) },
      ...foliageUniforms(species, air),
    },
    vertexShader: `
      uniform float quality;
      ${atlasGrid}
      uniform vec3 sunDir;
      attribute vec4 batchBounds;
      varying vec3 crownPoint;
      varying vec3 crownRight;
      varying vec3 crownUp;
      varying vec3 crownEye;
      varying vec3 tint;
      varying vec2 atlasUV;
      varying vec2 horizontalOffset;
      void main(){
        #ifndef SUN_VIEW
        float distanceToGroup=length(cameraPosition-batchBounds.xyz)-.34*batchBounds.w;
        float geometryRange=420.+100.*quality;
        if(distanceToGroup<geometryRange || distanceToGroup>4700.+1133.*quality){
          gl_Position=vec4(0.,0.,2.,1.);
          return;
        }
        #endif
        vec3 center=(instanceMatrix*vec4(0.,.5,0.,1.)).xyz;
        mat3 basis=mat3(instanceMatrix);
        vec3 dimensions=vec3(length(basis[0]),length(basis[1]),length(basis[2]));
        vec3 invSquare=1./(dimensions*dimensions);
        #ifdef SUN_VIEW
          vec3 eye=normalize(sunDir*basis*invSquare);
        #else
          vec3 eye=normalize((cameraPosition-center)*basis*invSquare);
        #endif
        vec3 axis=vec3(eye.z,0.,-eye.x);
        vec3 right=length(axis)>.0001 ? normalize(axis) : vec3(1.,0.,0.);
        vec3 up=cross(eye,right);
        crownRight=basis*(right*invSquare);
        crownUp=basis*(up*invSquare);
        crownEye=basis*(eye*invSquare);
        vec3 local=position.x*right+position.y*up;
        horizontalOffset=local.xz;
        crownPoint=center+basis*local;
        float azimuth=length(axis)>.0001 ? atan(eye.x,eye.z) : 0.;
        float column=mod(floor(.5+azimuth*tiles.x/6.2831853),tiles.x);
        float elevation=asin(clamp(eye.y,-1.,1.));
        float row=clamp(floor(.5+(elevation+.3141593)/.3769911),0.,tiles.y-1.);
        atlasUV=(vec2(column,row)+gutter+interior*uv)/tiles;
        tint=instanceColor;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(crownPoint,1.);
      }`,
    fragmentShader: `
      uniform sampler2D atlas;
      ${foliageLighting}
      varying vec3 crownPoint;
      varying vec3 crownRight;
      varying vec3 crownUp;
      varying vec3 crownEye;
      varying vec3 tint;
      varying vec2 atlasUV;
      varying vec2 horizontalOffset;
      void main(){
        vec2 texels=fwidth(atlasUV)*vec2(${atlasAzimuths * atlasSize}.,${atlasElevations * atlasSize}.);
        vec4 texel=texture2D(atlas,atlasUV);
        if(texel.a<.32 || dot(horizontalOffset,horizontalOffset)>${atlasRadius * atlasRadius}) discard;
        #ifdef SUN_VIEW
          gl_FragColor=vec4(1.);
        #else
        vec3 shape=texel.rgb*2.-1.;
        vec3 normal=normalize(shape.x*crownRight+shape.y*crownUp+shape.z*crownEye);
        float exposure=mix(.66,.99,smoothstep(.48,.93,texel.a));
        float detail=clamp((texel.a-.69)*2.7,0.,1.);
        // Alpha carries both shade and coverage. Once a crown spans only a
        // few pixels its rim would read as shade, so settle on the mean.
        float coarse=smoothstep(1.2,5.,max(texels.x,texels.y));
        exposure=mix(exposure,.88,coarse);
        detail=mix(detail,.5,coarse);
        vec3 colour=crownColour(normal,normalize(cameraPosition-crownPoint),tint,detail,exposure);
        colour=crownAir(colour,crownPoint,length(crownPoint-cameraPosition));
        gl_FragColor=vec4(colour,1.);
        gl_FragColor.rgb=sRGBTransferEOTF(gl_FragColor).rgb;
        #include <colorspace_fragment>
        #endif
      }`,
  });
}

function crownMaterial(
  texture: T.DataTexture,
  clusters: T.Data3DTexture,
  species: Species,
  air: Atmosphere,
) {
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: {
      leaf: { value: texture },
      clusters: { value: clusters },
      ...foliageUniforms(species, air),
    },
    vertexShader: `
      attribute vec2 surfaceTone;
      attribute vec2 sprayUV;
      varying vec3 treePosition;
      varying vec3 treeNormal;
      varying vec3 leafUV;
      varying vec3 leafNormal;
      varying vec3 tint;
      varying vec2 tone;
      varying vec2 cutout;
      varying float height;
      void main() {
        vec4 p=instanceMatrix*vec4(position,1.);
        treePosition=p.xyz;
        mat3 basis=mat3(instanceMatrix);
        vec3 scale=vec3(length(basis[0]),length(basis[1]),length(basis[2]));
        treeNormal=normalize(basis*(normal/(scale*scale)));
        leafUV=position*scale;
        leafNormal=normalize(normal/(scale*scale));
        tone=surfaceTone;
        cutout=sprayUV;
        tint=instanceColor;
        height=position.y;
        gl_Position=projectionMatrix*modelViewMatrix*p;
      }`,
    fragmentShader: `
      uniform sampler2D leaf;
      uniform highp sampler3D clusters;
      uniform vec3 barkColour;
      uniform float leafScale;
      ${foliageLighting}
      varying vec3 treePosition;
      varying vec3 treeNormal;
      varying vec3 leafUV;
      varying vec3 leafNormal;
      varying vec3 tint;
      varying vec2 tone;
      varying vec2 cutout;
      varying float height;
      void main() {
        vec3 n=normalize(treeNormal);
        float distanceToTree=length(treePosition-cameraPosition);
        if(tone.x>1.5 && texture2D(leaf,cutout).g<.40) discard;
        vec3 colour;
        if(tone.x<.5) {
          vec2 barkUV=vec2(leafUV.x+leafUV.z,leafUV.y)*vec2(3.2,.22);
          float grain=smoothstep(.22,.77,texture2D(leaf,barkUV).r);
          colour=barkColour*(.44+.44*max(0.,dot(n,sunDir))+.34*grain);
        } else {
          vec3 p=leafUV*leafScale;
          float detail=texture2D(leaf,p.xz).r;
          if(quality>0. && distanceToTree<210.+47.*quality) {
            vec3 blend=pow(abs(leafNormal),vec3(3.));
            blend/=dot(blend,vec3(1.));
            float triplanar=dot(blend,vec3(texture2D(leaf,p.zy).r,detail,texture2D(leaf,p.xy).r));
            detail=mix(triplanar,detail,smoothstep(165.+47.*quality,210.+47.*quality,distanceToTree));
          }
          vec3 viewDir=normalize(cameraPosition-treePosition);
          vec4 tuft=texture(clusters,treePosition*(.248*leafScale));
          float edge=1.-abs(dot(n,viewDir));
          float resolved=1.-smoothstep(95.,285.,distanceToTree);
          // Loose outer leaves partly reveal the darker inner branches.
          float density=.67*tuft.a+.33*detail;
          if(tone.x<1.5 && density < resolved*(.311+.221*edge*edge)) discard;
          vec3 slope=tuft.rgb*2.-1.;
          n=normalize(n+1.36*(slope-n*dot(n,slope)));
          float dapple=smoothstep(.3,.72,.64*detail+.36*tuft.a);
          float occlusion=.65+.35*smoothstep(.16,.88,height);
          if(tone.x>1.5) n=normalize(mix(n,vec3(0.,1.,0.),.23));
          colour=crownColour(n,viewDir,tint,dapple,occlusion*tone.y);
        }
        colour=crownAir(colour,treePosition,distanceToTree);
        gl_FragColor=vec4(colour,1.);
        gl_FragColor.rgb=sRGBTransferEOTF(gl_FragColor).rgb;
        #include <colorspace_fragment>
      }`,
  });
}

// A rotating billboard can show the canopy from any elevation. Its fragment
// shader clips to this horizontal radius in local crown coordinates.
const atlasRadius = 0.68;
function crownExtent(lod: T.BufferGeometry[]) {
  let radius = atlasRadius;
  for (const shape of lod) {
    const p = shape.getAttribute("position");
    for (let i = 0; i < p.count; i++)
      radius = Math.max(radius, Math.hypot(p.getX(i), p.getZ(i)));
  }
  return radius;
}

// ALBERO gives positions. Estimate the tree from its parcel and elevation.
function individualTree(
  x: number,
  y: number,
  elevation: number,
  kind: Cover | undefined,
  measured?: number,
  conifers = false,
): Tree {
  const east = Math.round(x * 100),
    north = Math.round(y * 100);
  const variety = hash(east, north, 972);
  const species =
    measured !== undefined
      ? conifers
        ? kind === "fir" || elevation > 1650 || measured > 12 || variety > 0.46
          ? "fir"
          : "wood"
        : // Spruce was planted between the beeches high on the mountain.
          variety < 0.55 * T.MathUtils.smoothstep(elevation, 700, 1500)
          ? "fir"
          : "wood"
      : kind === "olive" || kind === "fir"
        ? kind
        : elevation < 380 && variety > 0.84
          ? "cypress"
          : "wood";
  const h = hash(east, north, 361);
  const height =
    measured ??
    (species === "olive"
      ? 3.8 + 2.2 * h
      : species === "cypress"
        ? 7.6 + 5.2 * h
        : 5 + 7.4 * h);
  const width =
    measured !== undefined
      ? Math.min(
          10,
          height *
            (species === "fir" ? 0.31 + 0.15 * variety : 0.65 + 0.19 * variety),
        )
      : height *
        (species === "cypress"
          ? 0.2
          : species === "fir"
            ? 0.48
            : species === "olive"
              ? 1.09
              : 0.59 + 0.26 * variety);
  return {
    x,
    y,
    z: elevation,
    width,
    height,
    species,
    depth: width * (0.78 + 0.25 * hash(east, north, 125)),
    angle: 6.28 * hash(east, north, 26),
    tint: 0.84 + 0.29 * hash(east, north, 57),
  };
}

function collect(
  world: Terrain,
  nearHouse: (x: number, y: number) => boolean,
  blocked: ReturnType<typeof plantClearance>,
  extent: Record<string, number>,
  mapped?: VegetationData,
  photos?: OrthoData,
) {
  const target = center(world.area.task.polygon);
  const [startX, startY] = world.area.scenarios.flight.at;
  const { clouds: alpine, conifers = false } = areaInfo(world.area.id) ?? {};
  const [entryX, entryY] = world.area.scenarios.approach.at;
  const upwind = new T.Vector2(entryX - target.x, entryY - target.y);
  const corridor = upwind.length();
  upwind.normalize();
  const limit = world.grids.at(-1)!;
  const trees: Tree[] = [];
  type Grove = { x: number; y: number; u: number; v: number };
  const groves = new Map<number, Grove[]>();
  const strip = (y: number) => Math.floor(y / 121);
  const halfWidth = 44,
    halfDepth = 31;
  const radius = Math.hypot(halfWidth, halfDepth);
  const cover = mapped && landCover(mapped);
  // Give individual surveyed roots priority over inferred trees in a plot.
  const reserved = new Map<number, Tree[]>();
  const tile = (x: number, y: number) =>
    Math.floor(x / 12) + 65536 * Math.floor(y / 12);
  function nearRoot(x: number, y: number, width: number) {
    if (!reserved.size) return false;
    const cell = tile(x, y);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const row = reserved.get(cell + i + 65536 * j);
        if (
          row &&
          row.some(
            (t) =>
              (x - t.x) ** 2 + (y - t.y) ** 2 < (0.32 * (t.width + width)) ** 2,
          )
        )
          return true;
      }
    return false;
  }
  // The footprint of all LODs fits in one circle even after rotation and
  // nonuniform scale. Leave a small margin beyond the last projected leaf.
  function plant(tree: Tree, individual = false) {
    const { x, y, width, height, species } = tree;
    if (!individual && nearRoot(x, y, width)) return false;
    const radius = Math.max(width, tree.depth ?? width) * extent[species];
    if (blocked(x, y, radius + 0.3)) {
      // A smaller tree can fit on a narrow verge. Never distort a vineyard
      // row or move the trunk sideways onto a different terrain sample.
      if (species === "vine" || blocked(x, y, radius * 0.62 + 0.3))
        return false;
      const factor = blocked(x, y, radius * 0.82 + 0.3) ? 0.62 : 0.82;
      tree.width = width * factor;
      if (tree.depth) tree.depth *= factor;
      tree.height = height * Math.sqrt(factor);
    }
    trees.push(tree);
    return true;
  }
  function excluded(x: number, y: number) {
    if (
      !contains(limit, x, y) ||
      Math.hypot(x - startX, y - startY) < 83 ||
      inside(world.area.task.polygon, x, y) ||
      nearHouse(x, y)
    )
      return true;
    const dx = x - target.x;
    const dy = y - target.y;
    const along = dx * upwind.x + dy * upwind.y;
    return (
      Math.hypot(dx, dy) < 83 ||
      (along > -105 &&
        along < corridor + 80 &&
        Math.abs(dx * upwind.y - dy * upwind.x) < 33)
    );
  }
  const inGrove = (x: number, y: number) =>
    groves.get(strip(y))?.some((g) => {
      const dx = x - g.x;
      const dy = y - g.y;
      return (
        Math.abs(dx * g.u + dy * g.v) < halfWidth &&
        Math.abs(dx * g.v - dy * g.u) < halfDepth
      );
    });

  if (mapped && cover) {
    for (const {
      point: [x, y],
      height,
    } of mapped.trees) {
      if (excluded(x, y)) continue;
      const ground = world.surface(x, y);
      if (ground.water || ground.depth > -1.7 || ground.normal.z < 0.66)
        continue;
      const tree = individualTree(
        x,
        y,
        ground.height,
        cover.at(x, y),
        height,
        conifers,
      );
      if (!plant(tree, true)) continue;
      const key = tile(x, y);
      const row = reserved.get(key) ?? [];
      row.push(tree);
      reserved.set(key, row);
    }

    for (const parcel of mapped.parcels) {
      const { kind } = parcel;
      if (kind !== "olive" && kind !== "vine") continue;
      groveRows(
        world,
        parcel,
        ({ x, y, angle, width, depth, variation }) => {
          if (excluded(x, y) || cover.at(x, y) !== kind) return;
          const ground = world.surface(x, y);
          if (ground.water || ground.depth > -1.5 || ground.normal.z < 0.72)
            return;
          const height =
            kind === "vine"
              ? 1.32 + 0.54 * variation
              : Math.min(3.75 + 2.2 * variation, 1.2 * width);
          plant({
            x,
            y,
            z: ground.height,
            width,
            depth,
            height,
            species: kind,
            angle: kind === "vine" ? angle : angle + 6.28 * variation,
            tint: 0.87 + 0.25 * variation,
          });
        },
        photos,
      );
    }
  }
  // Keep the decorative parcels for areas without a local survey.
  if (world.area.water.length) {
    for (let j = -19; j <= 19; j++)
      for (let i = -10; i <= 10; i++) {
        const x = target.x + 121 * (i + 0.54 * hash(i, j, 95));
        const y = target.y + 121 * (j + 0.54 * hash(i, j, 96));
        if (cover?.at(x, y) || excluded(x, y) || hash(i, j, 97) < 0.34)
          continue;
        const s = world.surface(x, y);
        if (s.water || s.height < 91 || s.height > 470 || s.normal.z < 0.902)
          continue;
        const a =
          Math.atan2(s.normal.y, s.normal.x) +
          Math.PI / 2 +
          0.24 * (hash(i, j, 208) - 0.5);
        const u = Math.cos(a);
        const v = Math.sin(a);
        // Include every strip touched by the rotated parcel, even at a corner.
        for (let band = strip(y - radius); band <= strip(y + radius); band++) {
          const row = groves.get(band) ?? [];
          row.push({ x, y, u, v });
          groves.set(band, row);
        }
        // Short, broken windbreaks along a few parcel boundaries. Leave the
        // headlands at either end of the planting rows open.
        if (hash(i, j, 283) < 0.42) {
          const across = hash(i, j, 284) > 0.5 ? 29 : -29;
          const offset = (hash(i, j, 285) - 0.5) * 22;
          for (let k = -3; k <= 3; k++) {
            const r = hash(i * 9 + k, j, 659);
            if (r < 0.16) continue;
            const along = offset + k * 6.2 + 0.9 * (r - 0.5);
            const east = x + along * u - across * v;
            const north = y + along * v + across * u;
            if (cover?.at(east, north) || excluded(east, north)) continue;
            const ground = world.surface(east, north);
            if (ground.water || ground.depth > -1.7 || ground.normal.z < 0.88)
              continue;
            plant({
              x: east,
              y: north,
              z: ground.height,
              species: "cypress",
              width: 1.6 + 0.93 * r,
              height: 6.3 + 5.2 * r,
              angle: r * 2 * Math.PI,
              tint: 0.86 + 0.2 * r,
            });
          }
        }
        if (s.normal.z > 0.947 && hash(i, j, 937) < 0.43) {
          for (let row = -5; row <= 5; row++) {
            const length = 7 + Math.floor(4 * hash(i * 19 + row, j, 41));
            for (let col = -length; col <= length; col++) {
              const along = col * 3.65;
              const across = row * 4.7 + 0.0016 * along * along;
              const east = x + along * u - across * v;
              const north = y + along * v + across * u;
              if (cover?.at(east, north) || excluded(east, north)) continue;
              const ground = world.surface(east, north);
              if (ground.water || ground.depth > -1.5 || ground.normal.z < 0.91)
                continue;
              const r = hash(i * 29 + col, j * 13 + row, 934);
              plant({
                x: east,
                y: north,
                z: ground.height,
                height: 1.25 + 0.54 * r,
                width: 3.6 + 0.23 * r,
                depth: 0.88 + 0.3 * r,
                angle: a + Math.atan(0.0032 * along),
                tint: 0.85 + 0.28 * r,
                species: "vine",
              });
            }
          }
          continue;
        }
        for (let row = -3; row <= 3; row++)
          for (let col = -4; col <= 4; col++) {
            const r = hash(i * 19 + col, j * 19 + row, 582);
            const along = 9.0 * col + (r - 0.5) * 1.1;
            const across = 7.7 * row + Math.sin(col * 0.48) * 1.55;
            const east = x + along * u - across * v;
            const north = y + along * v + across * u;
            if (r < 0.057 || cover?.at(east, north) || excluded(east, north))
              continue;
            const ground = world.surface(east, north);
            if (ground.water || ground.depth > -1.5 || ground.normal.z < 0.9)
              continue;
            const species =
              row === -3 && col % 3 === 0 && r > 0.55 ? "cypress" : "olive";
            plant({
              x: east,
              y: north,
              z: ground.height,
              height: species === "olive" ? 3.6 + 2.4 * r : 7 + 4 * r,
              width: species === "olive" ? 4.8 + 1.5 * r : 1.5 + 0.6 * r,
              angle: 6.28 * r,
              tint: 0.88 + 0.26 * r,
              species,
            });
          }
      }
  }

  const rings = [
    { from: 0, to: 1500, step: 9.6 },
    { from: 1500, to: 3250, step: 16 },
    { from: 3250, to: 6750, step: 32 },
  ];
  for (const { from, to, step } of rings) {
    const minX = Math.max(limit.x, Math.min(startX, target.x) - to);
    const minY = Math.max(limit.y, Math.min(startY, target.y) - to);
    const maxX = Math.min(
      limit.x + limit.step * (limit.nx - 1),
      Math.max(startX, target.x) + to,
    );
    const maxY = Math.min(
      limit.y + limit.step * (limit.ny - 1),
      Math.max(startY, target.y) + to,
    );
    for (let j = Math.floor(minY / step); j <= maxY / step; j++)
      for (let i = Math.floor(minX / step); i <= maxX / step; i++) {
        const x = step * (i + 0.13 + 0.74 * hash(i, j, 11));
        const y = step * (j + 0.13 + 0.74 * hash(i, j, 29));
        const distance = Math.min(
          Math.hypot(x - target.x, y - target.y),
          Math.hypot(x - startX, y - startY),
        );
        if (distance < from || distance >= to || !contains(limit, x, y))
          continue;
        const stand = cover?.at(x, y);
        if (stand && stand !== "wood" && stand !== "fir") continue;
        const ground = world.surface(x, y);
        if (
          ground.water ||
          ground.depth > -1.7 ||
          ground.normal.z < 0.66 ||
          excluded(x, y) ||
          (!stand && inGrove(x, y))
        )
          continue;
        const mass =
          0.61 * patch(x, y, 610) +
          0.25 * patch(x, y, 175) +
          0.14 * patch(x, y, 39);
        const high = alpine
          ? T.MathUtils.smoothstep(ground.height, 1830, 2180)
          : T.MathUtils.smoothstep(ground.height, 1250, 1740);
        if (alpine && (high === 1 || hash(i, j, 931) < high)) continue;
        const cliff = 1 - T.MathUtils.smoothstep(ground.normal.z, 0.68, 0.87);
        const forest = stand
          ? 0.81 + 0.19 * mass
          : T.MathUtils.smoothstep(
              mass,
              0.37 + 0.31 * high,
              0.62 + 0.28 * high + 0.08 * cliff,
            );
        const r = hash(i, j, 427);
        const scrub = T.MathUtils.smoothstep(patch(x + 62, y, 28), 0.56, 0.9);
        const woodland = forest * (0.98 - 0.36 * cliff);
        if (r > woodland + (0.009 + 0.12 * scrub) * (1 - 0.62 * high)) continue;
        const variant = hash(i, j, 183);
        const low = world.area.water.length > 0 && ground.height < 370;
        const cypress =
          !stand && low && (variant > 0.92 || (forest < 0.3 && variant > 0.64));
        const fir = stand
          ? stand === "fir"
          : !cypress &&
            variant < 0.77 * T.MathUtils.smoothstep(ground.height, 310, 1450);
        const h = hash(i, j, 534);
        const height =
          (cypress ? 7.3 + h * 5.2 : fir ? 7 + h * 10 : 5 + h * 9.5) *
          (1 - 0.28 * high) *
          (r > woodland && !cypress ? 0.42 + 0.31 * h : 1);
        const width =
          height *
          (cypress
            ? 0.15 + 0.11 * variant
            : fir
              ? 0.37 + 0.3 * h
              : 0.72 + 0.25 * variant);
        const species = cypress ? "cypress" : fir ? "fir" : "wood";
        const tint =
          0.81 + 0.29 * hash(i, j, 105) + 0.16 * (patch(x, y, 84) - 0.5);
        plant({
          x,
          y,
          z: ground.height,
          width,
          depth: width * (0.77 + 0.31 * hash(i, j, 513)),
          height,
          angle: 6.28 * hash(i, j, 265),
          tint,
          species,
        });
        // Saplings and low scrub form uneven stands on the sunny woodland
        // margins. Sample their own roots on the slope, not the parent tree.
        if (
          distance > 2750 ||
          cypress ||
          forest > 0.93 ||
          hash(i, j, 817) > 0.17 + 0.39 * scrub
        )
          continue;
        const aspect =
          Math.atan2(ground.normal.y, ground.normal.x) +
          2.8 * (hash(i, j, 523) - 0.5);
        const count = 2 + Math.floor(3 * hash(i, j, 149));
        for (let k = 0; k < count; k++) {
          const direction = aspect + 1.65 * (hash(i, j, 830 + k) - 0.5);
          const reach = 0.4 * width + 1.4 + hash(i, j, 810 + k) * 4.7;
          const east = x + Math.cos(direction) * reach;
          const north = y + Math.sin(direction) * reach;
          if (
            cover?.at(east, north) !== stand ||
            excluded(east, north) ||
            (!stand && inGrove(east, north))
          )
            continue;
          const local = world.surface(east, north);
          if (local.water || local.depth > -1.7 || local.normal.z < 0.72)
            continue;
          const sapling = hash(i, j, 562 + k) > 0.7;
          const h = hash(i, j, 719 + k);
          const spread = sapling ? 1.4 + 2.1 * h : 1.1 + 1.9 * h;
          plant({
            x: east,
            y: north,
            z: local.height,
            species: sapling && fir ? "fir" : "wood",
            width: spread,
            depth: spread * (0.69 + 0.33 * hash(i, j, 283 + k)),
            height: sapling ? 2.4 + 3.8 * h : 0.85 + 1.13 * h,
            angle: direction,
            tint: tint * (0.88 + 0.25 * hash(i, j, 606 + k)),
          });
        }
      }
  }
  return { trees, cover };
}

// Static ground colour under the actual stand, independent of the direction
// of the moving sun. Red records canopy cover, green cultivated ground.
function forestFloor(trees: Tree[], world: Terrain) {
  const { x, y } = center(world.area.task.polygon);
  const size = 2048,
    step = 2;
  const data = new Uint8Array(size * size * 2);
  for (const tree of trees) {
    const u = (tree.x - x) / step + size / 2 - 0.5;
    const v = (tree.y - y) / step + size / 2 - 0.5;
    const olive = tree.species === "olive",
      vine = tree.species === "vine";
    const r = Math.max(1.25, (tree.width * 0.88) / step);
    const reach = olive ? 4.7 : vine ? 2.2 : r;
    for (
      let j = Math.max(0, Math.ceil(v - reach));
      j <= Math.min(size - 1, v + reach);
      j++
    )
      for (
        let i = Math.max(0, Math.ceil(u - reach));
        i <= Math.min(size - 1, u + reach);
        i++
      ) {
        const k = (j * size + i) * 2;
        const d2 = (i - u) ** 2 + (j - v) ** 2;
        const shade = Math.max(0, 1 - d2 / (r * r));
        data[k] = Math.max(data[k], Math.round(255 * shade * shade));
        if (olive || vine)
          data[k + 1] = Math.max(
            data[k + 1],
            Math.round(
              255 *
                (1 -
                  T.MathUtils.smoothstep(
                    d2,
                    reach * reach * 0.2,
                    reach * reach,
                  )),
            ),
          );
      }
  }
  const map = new T.DataTexture(data, size, size, T.RGFormat);
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return { map, origin: new T.Vector3(x, y, size * step) };
}

// Tessellate small crown shadows onto the DEM instead of relying on a
// shadow map large enough to hold the whole lake and mountainside.
function groundShadows(
  world: Terrain,
  trees: Tree[],
  sunDir: T.Vector3,
  material: T.ShaderMaterial,
) {
  const coords: number[] = [];
  const shade: number[] = [];
  const contact: number[] = [];
  const indices: number[] = [];
  const goal = center(world.area.task.polygon);
  const [startX, startY] = world.area.scenarios.flight.at;
  const limit = world.grids.at(-1)!;
  const horizontal = new T.Vector2(sunDir.x, -sunDir.z);
  if (horizontal.lengthSq() < 0.0001) horizontal.set(1, 0);
  horizontal.normalize();
  function spot(x: number, y: number, opacity: number, root: boolean) {
    const z = world.surface(x, y);
    coords.push(x, z.height + 0.19, -y);
    shade.push(z.water ? 0 : opacity);
    contact.push(root ? 1 : 0);
  }
  function ellipse(
    x: number,
    y: number,
    reach: number,
    spread: number,
    opacity: number,
    rings: number[],
    rim: number,
    root = false,
  ) {
    const base = shade.length;
    spot(x, y, opacity, root);
    for (const [j, radius] of rings.entries()) {
      for (let i = 0; i < rim; i++) {
        const a = (2 * Math.PI * i) / rim;
        const along = radius * reach * Math.cos(a);
        const across = radius * spread * Math.sin(a);
        spot(
          x + horizontal.x * along + horizontal.y * across,
          y + horizontal.y * along - horizontal.x * across,
          j < rings.length - 1 ? opacity * 0.78 : 0,
          root,
        );
      }
    }
    for (let i = 0; i < rim; i++) {
      const a = base + 1 + i;
      const b = base + 1 + ((i + 1) % rim);
      indices.push(base, a, b);
      for (let j = 1; j < rings.length; j++) {
        const u = a + (j - 1) * rim;
        const v = b + (j - 1) * rim;
        indices.push(u, u + rim, v, v, u + rim, v + rim);
      }
    }
  }
  for (const tree of trees) {
    if (tree.species === "vine") continue;
    // The valley-wide layer is already culled per crown cluster.
    const distance = areaInfo(world.area.id)?.clouds
      ? 0
      : Math.min(
          Math.hypot(tree.x - goal.x, tree.y - goal.y),
          Math.hypot(tree.x - startX, tree.y - startY),
        );
    if (distance > 1280) continue;
    // Broad crown shade follows the slope. A separate footprint anchors
    // the trunk even when the sun moves the canopy shadow several metres.
    const slope = world.surface(tree.x, tree.y).normal;
    const projection = Math.max(
      0.42,
      sunDir.y + (slope.x * sunDir.x - slope.y * sunDir.z) / slope.z,
    );
    const shift = (tree.height * 0.49) / projection;
    const cx = tree.x - sunDir.x * shift;
    const cy = tree.y + sunDir.z * shift;
    if (contains(limit, cx, cy)) {
      ellipse(
        cx,
        cy,
        0.45 * (tree.width + shift),
        0.49 * tree.width,
        0.62,
        [0.56, 1],
        9,
      );
    }
    if (distance < 540) {
      const root = 0.51 + 0.21 * tree.width;
      ellipse(tree.x, tree.y, root * 1.21, root, 0.71, [1], 7, true);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(coords, 3));
  geometry.setAttribute("opacity", new T.Float32BufferAttribute(shade, 1));
  geometry.setAttribute("contact", new T.Float32BufferAttribute(contact, 1));
  geometry.setIndex(indices);
  const shadows = new T.Mesh(geometry, material);
  shadows.name = "Crown shadows";
  return shadows;
}

function shadowMaterial({ quality, distantMatrix, distantTexel }: Atmosphere) {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    uniforms: { quality, distantMatrix, distantTexel },
    vertexShader: `
        uniform float quality;
        uniform mat4 distantMatrix;
        uniform float distantTexel;
        attribute float opacity;
        attribute float contact;
        varying float shadow;
        void main(){
          float distanceToCamera=length(position-cameraPosition);
          float range=630.+207.*quality;
          float baked=(1.-step(2.,quality))+.99*step(2.,quality)*smoothstep(75.,126.,distanceToCamera);
          if(distantTexel>0.){
            vec2 uv=(distantMatrix*vec4(position,1.)).xy*.5+.5;
            vec2 inset=min(uv,1.-uv);
            baked*=1.-smoothstep(0.,.027,min(inset.x,inset.y));
          }
          shadow=opacity*(1.-smoothstep(.42*range,range,distanceToCamera))*mix(baked,1.,contact);
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
    fragmentShader: `
        varying float shadow;
        void main(){
          gl_FragColor=vec4(.044,.075,.039,shadow);
          gl_FragColor.rgb=sRGBTransferEOTF(gl_FragColor).rgb;
          #include <colorspace_fragment>
        }
      `,
  });
}

function foliageDepth(texture: T.DataTexture) {
  const material = new T.MeshDepthMaterial({
    depthPacking: T.RGBADepthPacking,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.leaf = { value: texture };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute vec2 surfaceTone;
        attribute vec2 sprayUV;
        varying vec2 leafUV;
        varying float leafSurface;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        leafUV=sprayUV;
        leafSurface=surfaceTone.x;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform sampler2D leaf;
        varying vec2 leafUV;
        varying float leafSurface;`,
      )
      .replace(
        "#include <alphatest_fragment>",
        `#include <alphatest_fragment>
        if(leafSurface>1.5 && texture2D(leaf,leafUV).g<.40) discard;`,
      );
  };
  return material;
}

export function plantTrees(
  scene: T.Scene,
  world: Terrain,
  nearHouse: (x: number, y: number) => boolean,
  air: Atmosphere,
  mapped?: VegetationData,
  photos?: OrthoData,
) {
  const {
    quality,
    sunDir: { value: sunDir },
  } = air;
  const texture = leafTexture();
  const clumps = leafClusters();
  const types = Object.keys(crowns) as Species[];
  const materials = Object.fromEntries(
    types.map(
      (species) =>
        [species, crownMaterial(texture, clumps, species, air)] as const,
    ),
  );
  const depth = foliageDepth(texture);
  const geometry = Object.fromEntries(
    types.map(
      (species) =>
        [
          species,
          [false, true].map((detailed) => treeGeometry(species, detailed)),
        ] as const,
    ),
  );
  const extent = Object.fromEntries(
    types.map((species) => [species, crownExtent(geometry[species])]),
  );
  const { trees, cover } = collect(
    world,
    nearHouse,
    plantClearance(scene),
    extent,
    mapped,
    photos,
  );
  const clusters = new Map<string, Tree[]>();
  for (const tree of trees) {
    const i = Math.floor(tree.x / 220);
    const j = Math.floor(tree.y / 220);
    const key = `${i}:${j}:${tree.species}`;
    const group = clusters.get(key);
    if (group) group.push(tree);
    else clusters.set(key, [tree]);
  }
  const canopy = new T.Group();
  canopy.name = "Woodland, olive groves and vineyards";
  const dummy = new T.Object3D();
  const tint = new T.Color();
  const distant = new Map<
    Species,
    {
      mesh: T.InstancedMesh;
      bounds: Float32Array;
    }
  >();
  for (const species of types) {
    const count = trees.filter((tree) => tree.species === species).length;
    if (!count) continue;
    const quad = new T.PlaneGeometry(1.34, 1.34);
    const bounds = new Float32Array(count * 4);
    quad.setAttribute("batchBounds", new T.InstancedBufferAttribute(bounds, 4));
    const mesh = new T.InstancedMesh(
      quad,
      distantMaterial(species, air),
      count,
    );
    mesh.name = `Distant ${species} crowns`;
    mesh.renderOrder = 2;
    mesh.frustumCulled = false;
    mesh.count = 0;
    distant.set(species, { mesh, bounds });
    canopy.add(mesh);
  }
  const batches: {
    mesh: T.InstancedMesh;
    lod: T.BufferGeometry[];
    bounds: T.Sphere;
    group: Tree[];
    shade?: T.Mesh;
  }[] = [];
  for (const group of clusters.values()) {
    const species = group[0].species;
    const lod = geometry[species];
    const mesh = new T.InstancedMesh(lod[1], materials[species], group.length);
    mesh.customDepthMaterial = depth;
    const far = distant.get(species)!;
    const offset = far.mesh.count;
    for (const [i, tree] of group.entries()) {
      dummy.position.set(tree.x, tree.z, -tree.y);
      dummy.rotation.y = tree.angle;
      dummy.scale.set(tree.width, tree.height, tree.depth ?? tree.width);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      // Share a local hue between neighbours, with variation inside
      // each stand. The same tint follows the tree through every LOD.
      const stand = patch(tree.x, tree.y, 85) - 0.5;
      const variant =
        (tree.tint - 0.97) * 0.48 +
        stand * 0.25 +
        0.125 * (hash(tree.x, tree.y, 93) - 0.5);
      mesh.setColorAt(
        i,
        tint.setRGB(
          tree.tint + variant,
          tree.tint - 0.032 * stand,
          tree.tint - variant * 0.86,
        ),
      );
      far.mesh.setMatrixAt(far.mesh.count, dummy.matrix);
      far.mesh.setColorAt(far.mesh.count++, tint);
    }
    mesh.computeBoundingSphere();
    canopy.add(mesh);
    const bounds = mesh.boundingSphere!;
    const { x, y, z } = bounds.center;
    for (let i = offset; i < far.mesh.count; i++) {
      far.bounds.set([x, y, z, bounds.radius], i * 4);
    }
    batches.push({ mesh, lod, bounds, group });
  }
  const printedSun = sunDir.clone();
  const local = !!areaInfo(world.area.id)?.clouds;
  const shadow = shadowMaterial(air);
  let shadows = local
    ? undefined
    : groundShadows(world, trees, printedSun, shadow);
  if (shadows) canopy.add(shadows);
  scene.add(canopy);
  function update(camera: T.Camera) {
    // Rerasterize projected crown shade only once the light's movement is
    // visible at tree scale. Crown materials still track the light each frame.
    const changed = printedSun.distanceToSquared(sunDir) > 0.012;
    if (changed) {
      printedSun.copy(sunDir);
      if (shadows) {
        canopy.remove(shadows);
        shadows.geometry.dispose();
        shadows = groundShadows(world, trees, printedSun, shadow);
        canopy.add(shadows);
      }
    }
    for (const batch of batches) {
      const { mesh, lod, bounds } = batch;
      const range = camera.position.distanceTo(bounds.center);
      const distance = range - 0.34 * bounds.radius;
      if (local) {
        // Build just beyond the shader fade, accounting for the longest
        // projected crown. Retain one extra strip to avoid edge churn.
        const margin = range - bounds.radius - (630 + 207 * quality.value);
        if (batch.shade && (changed || margin > 300)) {
          canopy.remove(batch.shade);
          batch.shade.geometry.dispose();
          batch.shade = undefined;
        }
        if (!batch.shade && margin < 100) {
          batch.shade = groundShadows(world, batch.group, printedSun, shadow);
          canopy.add(batch.shade);
        }
      }
      const detailed = distance < 82 + 48 * quality.value;
      mesh.geometry = lod[detailed ? 1 : 0];
      mesh.visible = distance < 420 + 100 * quality.value;
      mesh.castShadow = quality.value >= 2 && detailed;
    }
  }
  return { update, floor: forestFloor(trees, world), survey: cover?.texture() };
}
