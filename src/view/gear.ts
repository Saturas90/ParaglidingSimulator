import * as T from "three";
import { harnessFabrics } from "./harness-materials";
import { pilotFabrics } from "./pilot-materials";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { Frame } from "../sim/session";
import type { Terrain } from "../sim/area";
import type { Navigation } from "./navigation";
import { navigationDisplay } from "./navigation-display";
import { drawThermal } from "./thermal-display";
import { drawDisplay, flightComputer } from "./flight-display";
import { closureTab, bentPadding, crease, softForm } from "./pilot-form";

export { closureTab, pilotCuff, pilotKnee, pilotLimb } from "./pilot-form";

export const vec = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
const sphere = new T.SphereGeometry(1, 24, 16);
const up = vec(0, 1, 0);

export function part(
  parent: T.Object3D,
  geometry: T.BufferGeometry,
  material: T.Material,
  x = 0,
  y = 0,
  z = 0,
) {
  const obj = new T.Mesh(geometry, material);
  obj.position.set(x, y, z);
  parent.add(obj);
  return obj;
}

export function pad(
  parent: T.Group,
  material: T.Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
) {
  const obj = part(parent, sphere, material, x, y, z);
  obj.scale.set(w, h, d);
  return obj;
}

export function paint(color: number, roughness = 0.72, metalness = 0) {
  return new T.MeshStandardMaterial({ color, roughness, metalness });
}

function texture(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return { ctx, map };
}

// A shared reflection of the bright sky, darker slopes and the narrow
// horizon gives the curved metal sleeves readable edges at cockpit scale.
function hardwareLight() {
  const w = 128,
    h = 64;
  const pixels = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const a = (2 * Math.PI * x) / w;
      const elevation =
        y / h - 0.48 - 0.048 * Math.sin(3 * a) - 0.023 * Math.cos(7 * a);
      const sky = T.MathUtils.smoothstep(elevation, 0.035, 0.075);
      const highlight = Math.exp(-((elevation - 0.12) ** 2) * 180);
      const tone =
        0.055 +
        0.42 * sky +
        highlight * 0.45 +
        0.043 * Math.cos(5 * a) +
        0.22 * Math.exp(-((elevation + 0.25) ** 2) * 180);
      const index = (y * w + x) * 4;
      pixels[index] = 255 * tone * (1 - 0.18 * sky);
      pixels[index + 1] = 255 * tone * (1 - 0.08 * sky);
      pixels[index + 2] = 255 * tone * (0.72 + 0.28 * sky);
      pixels[index + 3] = 255;
    }
  const map = new T.DataTexture(pixels, w, h);
  map.mapping = T.EquirectangularReflectionMapping;
  map.needsUpdate = true;
  return map;
}
export function fabrics() {
  const reflection = hardwareLight();
  return {
    ...pilotFabrics(reflection),
    ...harnessFabrics(reflection),
    rubber: paint(0x23252a, 0.9),
    vent: paint(0x232c32, 0.65),
  };
}

type Fabrics = ReturnType<typeof fabrics>;

export function seam(
  parent: T.Group,
  material: T.Material,
  points: T.Vector3[],
  radius: number,
  closed = false,
) {
  const path = new T.CatmullRomCurve3(points, closed);
  return part(
    parent,
    new T.TubeGeometry(path, points.length * 3, radius, 6, closed),
    material,
  );
}

export function strap(
  group: T.Group,
  material: T.Material,
  a: T.Vector3,
  b: T.Vector3,
  width: number,
  depth = 0.011,
) {
  const mesh = part(
    group,
    new RoundedBoxGeometry(width, a.distanceTo(b), depth, 1, depth * 0.28),
    material,
  );
  // Cut short keepers from the unreinforced tape between the bar tacks.
  // Stretching the whole riser pattern onto each loop would miniaturise the stitching.
  const length = Math.min(1, a.distanceTo(b) / (width * 13));
  if (length < 1) {
    const uv = mesh.geometry.getAttribute("uv");
    const start = length < 0.32 ? 0.28 - length / 2 : (1 - length) / 2;
    for (let i = 0; i < uv.count; i++) uv.setY(i, start + uv.getY(i) * length);
  }
  mesh.position.lerpVectors(a, b, 0.5);
  mesh.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize());
  return mesh;
}

function helmet(head: T.Group, fabric: Fabrics, belt: T.Material) {
  const { ctx, map } = texture(512, 256);
  ctx.fillStyle = "#faf9f2";
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = "#41464a";
  ctx.fillRect(0, 236, 512, 20);
  ctx.fillStyle = "#c5c6bf";
  ctx.fillRect(0, 232, 512, 4);
  // The slot coordinates are shared by the shell recesses and vent shading.
  const slots = [
    [0, 152, 15, 29, 0],
    [21, 166, 11, 25, -0.5],
    [50, 201, 15, 21, -0.7],
    [71, 95, 14, 35, -0.54],
    [25, 77, 13, 30, -0.35],
    [114, 132, 11, 26, -0.52],
    [176, 113, 11, 33, -0.37],
    [227, 163, 17, 26, -0.28],
  ].flatMap(([x, y, w, h, angle]) => [
    [x, y, w, h, angle],
    [512 - x, y, w, h, -angle],
  ]);
  const allSlots = [...slots, [256, 83, 16, 39, 0]];
  const slotEdges = allSlots.map(([x, y, width, height, angle]) => {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return (u: number, v: number) => {
      const a = u - x;
      const b = v - y;
      return (
        ((a * c + b * s) / (width * 0.6)) ** 2 +
        ((b * c - a * s) / (height * 0.6)) ** 2
      );
    };
  });
  for (const [x, y, w, h, angle] of allSlots) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    const recess = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    recess.addColorStop(0, "#a9aba6");
    recess.addColorStop(0.19, "#444745");
    recess.addColorStop(0.38, "#1c2123");
    recess.addColorStop(0.8, "#252a2b");
    recess.addColorStop(1, "#939790");
    ctx.fillStyle = recess;
    ctx.beginPath();
    ctx.ellipse(0, 0, w * 0.5, h * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const shell = fabric.shell.clone();
  shell.map = map;
  pad(head, fabric.vent, 0, 1.268, 0.014, 0.132, 0.058, 0.143);
  part(
    head,
    softForm(
      [
        [1.254, 0.132, 0.128],
        [1.263, 0.143, 0.145],
        [1.302, 0.15, 0.157],
        [1.364, 0.149, 0.158],
        [1.417, 0.124, 0.137],
        [1.45, 0.092, 0.105],
        [1.469, 0.054, 0.064],
        [1.476, 0, 0],
      ],
      (angle, length) => {
        const x = (512 * angle) / (2 * Math.PI);
        const y = 256 * (1 - length);
        return (
          -0.008 * Math.max(...slotEdges.map((edge) => Math.exp(-edge(x, y)))) +
          0.003 * Math.sin(Math.PI * length) * Math.cos(4 * angle)
        );
      },
      (length) => -0.012 * Math.sin(Math.PI * length),
    ),
    shell,
    0,
    0,
    0.021,
  );
  pad(head, fabric.panel, 0, 1.245, -0.071, 0.091, 0.08, 0.079);
  const visor = softForm(
    [
      [-0.133, 0, 0],
      [-0.121, 0.025, 0.01],
      [-0.086, 0.035, 0.018],
      [-0.035, 0.032, 0.022],
      [0, 0.024, 0.022],
      [0.035, 0.032, 0.022],
      [0.086, 0.035, 0.018],
      [0.121, 0.025, 0.01],
      [0.133, 0, 0],
    ],
    undefined,
    (t) => 0.053 * Math.abs(2 * t - 1) ** 1.9,
  ).rotateZ(-Math.PI / 2);
  part(head, visor, fabric.vent, 0, 1.297, -0.146);
  const lens = part(head, visor, fabric.visor, 0, 1.298, -0.15);
  lens.scale.set(0.94, 0.77, 1);
  for (const side of [-1, 1]) {
    strap(
      head,
      belt,
      vec(side * 0.126, 1.266, -0.035),
      vec(side * 0.066, 1.199, -0.066),
      0.019,
    );
    pad(head, fabric.steel, side * 0.147, 1.285, -0.02, 0.005, 0.009, 0.009);
  }
}

export function pilotBody(
  body: T.Group,
  head: T.Group,
  torso: T.Group,
  pelvis: T.Group,
  fabric: Fabrics,
  belt: T.Material,
) {
  helmet(head, fabric, belt);
  // Hide the collar with the chest and helmet so leaning into a run clears the cockpit view.
  part(
    torso,
    softForm(
      [
        [0.76, 0.133, 0.11],
        [0.85, 0.175, 0.147],
        [0.99, 0.198, 0.151],
        [1.076, 0.21, 0.144],
        [1.132, 0.163, 0.131],
        [1.18, 0.08, 0.093],
      ],
      (angle, length) =>
        Math.sin(Math.PI * length) *
        (0.01 *
          Math.sin(19 * length + 2.5 * Math.cos(2 * angle)) *
          Math.sin(angle) ** 2 +
          0.004 * Math.cos(4 * angle + 6 * length) +
          0.003 * crease(angle - Math.PI, 0.08)),
      undefined,
      (angle, length) =>
        0.99 -
        0.62 * crease(angle - Math.PI, 0.065) +
        0.12 *
          crease(Math.abs(angle - Math.PI) - 0.14, 0.049) *
          (0.6 + 0.4 * Math.cos(length * 105)),
    ),
    fabric.jacketPanels,
  );
  part(
    torso,
    softForm(
      [
        [1.09, 0.074, 0.058],
        [1.112, 0.137, 0.093],
        [1.152, 0.143, 0.111],
        [1.195, 0.12, 0.105],
        [1.224, 0.085, 0.07],
        [1.234, 0.045, 0.038],
      ],
      (angle, t) =>
        Math.sin(Math.PI * t) *
        (0.01 * Math.sin(t * 15 + Math.cos(angle * 2)) +
          0.004 * Math.cos(5 * angle + 3 * t)),
      undefined,
      (angle, t) =>
        0.9 - 0.21 * crease(t - 0.6 - 0.07 * Math.cos(angle), 0.032),
    ),
    fabric.cuff,
    0,
    0,
    0.097,
  );
  // Filled back protector, tapered higher up under the shoulder straps.
  part(
    body,
    softForm(
      [
        [0.348, 0.02, 0.025],
        [0.389, 0.156, 0.128],
        [0.46, 0.214, 0.175],
        [0.59, 0.232, 0.198],
        [0.78, 0.225, 0.188],
        [0.93, 0.194, 0.153],
        [1.039, 0.139, 0.095],
        [1.076, 0.025, 0.033],
      ],
      (angle, t) =>
        Math.sin(Math.PI * t) *
        (0.008 * Math.cos(t * 49 + angle * 3) * Math.sin(angle) ** 2 +
          0.004 * Math.cos(angle * 5 + t * 9)),
      (t) => 0.095 + 0.072 * Math.sin(Math.PI * t),
    ),
    fabric.harness,
  );
  const cushion = part(
    pelvis,
    softForm(
      [
        [0.395, 0, 0],
        [0.439, 0.145, 0.082],
        [0.508, 0.222, 0.163],
        [0.591, 0.224, 0.179],
        [0.678, 0.208, 0.15],
        [0.733, 0.157, 0.09],
        [0.77, 0.044, 0.038],
      ],
      (angle, t) =>
        0.004 * Math.sin(Math.PI * t) * Math.cos(angle * 4 + t * 31),
      (t) => 0.052 - 0.13 * Math.sin(Math.PI * t),
    ),
    fabric.harness,
  );
  const packPanel = part(
    body,
    softForm(
      [
        [0.394, 0.017, 0.012],
        [0.433, 0.116, 0.085],
        [0.52, 0.163, 0.102],
        [0.66, 0.178, 0.105],
        [0.815, 0.17, 0.093],
        [0.951, 0.144, 0.073],
        [1.001, 0.107, 0.052],
        [1.027, 0.016, 0.01],
      ],
      (angle, t) =>
        0.006 *
        Math.sin(Math.PI * t) *
        Math.cos(38 * t + 2 * Math.cos(angle)) *
        Math.sin(angle * 2),
      (t) => 0.213 + 0.063 * Math.sin(Math.PI * t),
    ),
    fabric.pocket,
  );
  const outline = new T.CatmullRomCurve3(
    [
      vec(-0.109, 0.955, 0),
      vec(-0.003, 1.003, 0),
      vec(0.115, 0.93, 0),
      vec(0.148, 0.719, 0),
      vec(0.139, 0.536, 0),
      vec(0.105, 0.462, 0),
      vec(0, 0.427, 0),
      vec(-0.103, 0.454, 0),
      vec(-0.145, 0.542, 0),
      vec(-0.15, 0.733, 0),
    ],
    true,
  );
  // Fit the binding to the sewn panel, including its crown and side folds.
  const trace = new T.Raycaster(vec(0, 0, 1), vec(0, 0, -1));
  const tracePanel = (points: T.Vector3[]) =>
    points.flatMap(({ x, y }) => {
      trace.ray.origin.set(x, y, 1);
      const surface = trace.intersectObject(packPanel, false)[0];
      return surface ? [surface.point.add(vec(0, 0, 0.0035))] : [];
    });
  seam(
    body,
    fabric.thread,
    tracePanel(outline.getPoints(48).slice(0, -1)),
    0.0058,
    true,
  );
  const zipper = tracePanel([
    vec(-0.078, 0.9, 0),
    vec(-0.11, 0.83, 0),
    vec(-0.123, 0.73, 0),
    vec(-0.125, 0.62, 0),
    vec(-0.103, 0.539, 0),
  ]);
  seam(body, fabric.zip, zipper, 0.0061);
  seam(
    body,
    fabric.stitch,
    zipper.map((p) => p.clone().add(vec(0.003, 0, 0.005))),
    0.0014,
  );
  // Lay the contrasting piping and zipper on the curved pack surface.
  const cross = (y: number, rise: number) =>
    tracePanel(
      Array.from({ length: 17 }, (_, i) =>
        vec((i - 8) * 0.015, y + rise * Math.cos((i - 8) * 0.18), 0),
      ),
    );
  for (const y of [0.548, 0.853]) {
    seam(body, y > 0.8 ? fabric.zip : fabric.harness, cross(y, 0.034), 0.0032);
    seam(body, fabric.stitch, cross(y + 0.006, 0.034), 0.0011);
  }
  const crownZip = cross(0.865, 0.034);
  const tab = crownZip[12];
  if (tab) {
    part(
      body,
      new RoundedBoxGeometry(0.015, 0.026, 0.008, 2, 0.003),
      fabric.anodized,
      tab.x,
      tab.y - 0.008,
      tab.z + 0.005,
    ).rotation.z = -0.29;
    seam(
      body,
      fabric.thread,
      [
        tab.clone().add(vec(0, -0.013, 0.009)),
        tab.clone().add(vec(0.008, -0.041, 0.014)),
        tab.clone().add(vec(0.013, -0.012, 0.011)),
      ],
      0.0021,
    );
  }
  const pull = zipper[0];
  if (pull)
    part(
      body,
      new RoundedBoxGeometry(0.009, 0.023, 0.006, 1, 0.003),
      fabric.anodized,
      pull.x,
      pull.y - 0.01,
      pull.z + 0.009,
    ).rotation.z = -0.25;
  return cushion;
}

export function link(
  parent: T.Group,
  fabric: Fabrics,
  x: number,
  y: number,
  z: number,
  angle: number,
  scale: number,
) {
  const link = new T.Group();
  link.position.set(x, y, z);
  link.rotation.z = angle;
  link.scale.setScalar(scale);
  parent.add(link);
  const ring = seam(
    link,
    fabric.steel,
    [
      vec(-0.02, -0.035, 0),
      vec(-0.031, -0.014, 0),
      vec(-0.023, 0.03, 0),
      vec(0.001, 0.047, 0),
      vec(0.025, 0.035, 0),
      vec(0.029, 0.01, 0),
      vec(0.02, -0.024, 0),
      vec(0.006, -0.04, 0),
    ],
    0.006,
    true,
  );
  if (scale < 0.7) {
    ring.scale.y = 0.84;
    return;
  }
  ring.scale.x = 1.07;
  // A wide, brushed locking sleeve catches light separately from the gate.
  part(
    link,
    new T.CylinderGeometry(0.0103, 0.0103, 0.025, 14),
    fabric.steel,
    0.029,
    0.0004,
  ).rotation.z = -0.12;
  pad(link, fabric.anodized, 0.022, 0.035, 0.002, 0.006, 0.007, 0.006);
  const gate = part(
    link,
    new RoundedBoxGeometry(0.012, 0.036, 0.014, 2, 0.004),
    fabric.anodized,
    0.028,
    0.013,
  );
  gate.rotation.z = -0.13;
  const knurl = new T.CylinderGeometry(0.0105, 0.011, 0.0017, 12);
  for (const y of [-0.008, -0.003, 0.002, 0.007])
    part(gate, knurl, fabric.anodized, 0, y - 0.011);
}

// Repeat the hide on large panels, so its grain keeps the size of leather
// pores rather than stretching a single swatch around the whole hand.
function fineGrain(geometry: T.BufferGeometry, around: number, along: number) {
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, uv.getX(i) * around, uv.getY(i) * along);
  return geometry;
}

export function boot(body: T.Group, fabric: Fabrics) {
  const foot = new T.Group();
  body.add(foot);
  const soleProfile = [
    [-0.113, 0, 0],
    [-0.094, 0.055, 0.012],
    [-0.055, 0.064, 0.021],
    [0.015, 0.06, 0.019],
    [0.075, 0.08, 0.022],
    [0.134, 0.084, 0.023],
    [0.174, 0.053, 0.015],
    [0.191, 0, 0],
  ] as const;
  const outsole = softForm(soleProfile).rotateX(-Math.PI / 2);
  part(foot, outsole, fabric.rubber, 0, -0.055);
  const welt = part(foot, outsole, fabric.sole, 0, -0.038);
  welt.scale.set(0.98, 0.55, 0.99);
  const upper = softForm(
    [
      [-0.105, 0, 0],
      [-0.085, 0.05, 0.03],
      [-0.048, 0.061, 0.048],
      [0.006, 0.063, 0.056],
      [0.061, 0.073, 0.049],
      [0.108, 0.078, 0.04],
      [0.153, 0.071, 0.035],
      [0.177, 0.047, 0.025],
      [0.186, 0, 0],
    ],
    (angle, t) =>
      0.003 *
      Math.cos(angle) ** 2 *
      crease(t - 0.68, 0.22) *
      Math.sin(t * 43 + 3 * Math.cos(angle)),
    undefined,
    (angle, t) => {
      const toe = t - 0.78 - 0.09 * Math.cos(angle);
      const collar = t - 0.27 - 0.09 * Math.cos(angle);
      return (
        0.62 +
        0.38 * (1 - T.MathUtils.smoothstep(toe, -0.015, 0.02)) -
        0.24 * (1 - T.MathUtils.smoothstep(collar, -0.018, 0.018)) -
        0.28 * crease(toe, 0.02)
      );
    },
  ).rotateX(-Math.PI / 2);
  const vamp = part(foot, upper, fabric.leather, 0, -0.005);
  // Rubber rand wrapped up from the sole over the front of the toes.
  part(
    foot,
    softForm([
      [0.092, 0.079, 0.012],
      [0.12, 0.081, 0.026],
      [0.152, 0.075, 0.032],
      [0.178, 0.051, 0.027],
      [0.192, 0, 0],
    ]).rotateX(-Math.PI / 2),
    fabric.rubber,
    0,
    -0.017,
  );
  const collar = part(
    foot,
    softForm(
      [
        [-0.045, 0.049, 0.065],
        [-0.025, 0.062, 0.078],
        [0.024, 0.059, 0.072],
        [0.064, 0.058, 0.065],
        [0.087, 0.054, 0.059],
        [0.093, 0.048, 0.052],
      ],
      (angle, t) =>
        Math.sin(Math.PI * t) * 0.003 * Math.cos(t * 22 + Math.sin(angle) * 2),
    ),
    fabric.glove,
    0,
    0,
    0.019,
  );
  const tongue = pad(foot, fabric.sole, 0, 0.055, -0.034, 0.037, 0.015, 0.077);
  tongue.rotation.x = -0.5;
  pad(foot, fabric.rubber, 0, 0.08, 0.023, 0.049, 0.014, 0.05);
  const tread = new RoundedBoxGeometry(0.037, 0.012, 0.025, 1, 0.003);
  for (const [z, width] of [
    [0.065, 0.039],
    [0.033, 0.046],
    [-0.009, 0.043],
    [-0.05, 0.047],
    [-0.087, 0.058],
    [-0.123, 0.061],
    [-0.15, 0.044],
  ]) {
    for (const side of [-1, 1]) {
      part(
        foot,
        tread,
        fabric.rubber,
        side * width,
        -0.076 + 0.009 * (2 * z) ** 2,
        z,
      ).rotation.y = side * (z > 0 ? 0.42 : -0.3);
    }
  }
  const rows = [
    [-0.1, 0.028],
    [-0.08, 0.032],
    [-0.058, 0.034],
    [-0.035, 0.035],
    [-0.013, 0.037],
    [0.009, 0.038],
  ];
  foot.updateMatrixWorld();
  const trace = new T.Raycaster(vec(0, 1, 0), vec(0, -1, 0));
  const atTop = (x: number, z: number, skin: T.Mesh[]) => {
    trace.ray.origin.set(x, 1, z);
    return trace.intersectObjects(skin, false)[0]?.point;
  };
  const eyelet = new T.TorusGeometry(0.0049, 0.0018, 6, 12);
  const lacePoints = rows.flatMap(([z, x]) => {
    const points = [-1, 1].flatMap((side) => {
      const surface = atTop(side * x, z, [vamp, collar, tongue]);
      if (!surface) return [];
      const mount = part(
        foot,
        eyelet,
        fabric.anodized,
        side * x,
        surface.y + 0.002,
        z,
      );
      mount.rotation.set(-1.17, 0, -side * 0.3);
      return mount.position.clone().add(vec(0, 0.0025, 0));
    });
    return points.length === 2 ? [points] : [];
  });
  for (let i = 1; i < lacePoints.length; i++)
    for (const side of [0, 1]) {
      const a = lacePoints[i - 1][side];
      const b = lacePoints[i][1 - side];
      const middle = a.clone().lerp(b, 0.53);
      const peak = atTop(middle.x, middle.z, [vamp, collar, tongue]);
      middle.y = Math.max(middle.y, peak?.y ?? 0) + 0.004 + side * 0.004;
      seam(foot, fabric.lace, [a, middle, b], 0.0031);
    }
  const knot = vec(
    0.005,
    (atTop(0.005, 0.012, [vamp, collar, tongue])?.y ?? 0.084) + 0.008,
    0.012,
  );
  for (const side of [-1, 1])
    seam(
      foot,
      fabric.lace,
      [
        knot,
        knot.clone().add(vec(side * 0.02, 0.005, 0.011)),
        knot.clone().add(vec(side * 0.032, 0.003, 0.009)),
        knot.clone().add(vec(side * 0.022, -0.001, -0.008)),
        knot,
        knot.clone().add(vec(side * 0.016, -0.008, -0.025)),
      ],
      0.0028,
    );
  for (const side of [-1, 1]) {
    const stitchedToe = [
      [0.071, -0.106],
      [0.055, -0.122],
      [0.024, -0.135],
      [0, -0.139],
    ].flatMap(([x, z]) => {
      const surface = atTop(side * x, z, [vamp]);
      return surface ? [surface.add(vec(0, 0.0015, 0))] : [];
    });
    if (stitchedToe.length >= 2)
      seam(foot, fabric.stitch, stitchedToe, 0.00165);
  }
  return foot;
}

export function glove(
  body: T.Group,
  side: number,
  fabric: Fabrics,
  belt: T.Material,
  knot: T.Vector3,
) {
  const hand = new T.Group();
  body.add(hand);
  const point = (x: number, y: number, z: number) => vec(side * x, y, z);
  // The fist holds the toggle upright. The back of the hand faces outboard,
  // the fingers wrap around the far side and close toward the pilot's middle.
  const palm = part(
    hand,
    fineGrain(
      softForm(
        [
          [-0.116, 0.041, 0.041],
          [-0.092, 0.042, 0.041],
          [-0.062, 0.046, 0.04],
          [-0.025, 0.051, 0.041],
          [0.012, 0.051, 0.041],
          [0.042, 0.044, 0.035],
          [0.06, 0.03, 0.025],
          [0.068, 0, 0],
        ],
        (angle, t) => {
          // Slack cloth gathers above the wrist band and at the thumb.
          const lie = t + 0.05 * Math.cos(angle - side * 0.9);
          return (
            0.0058 * crease(lie - 0.29, 0.035) -
            0.0044 * crease(lie - 0.225, 0.026) +
            0.0038 * crease(lie - 0.16, 0.024) -
            0.0028 * crease(lie - 0.46, 0.03) +
            0.002 * Math.sin(Math.PI * t) * Math.cos(3 * angle + 9 * t)
          );
        },
        undefined,
        (angle, t) => {
          const lie = t + 0.05 * Math.cos(angle - side * 0.9);
          return (
            0.95 -
            0.24 * crease(lie - 0.225, 0.028) -
            0.16 * crease(lie - 0.46, 0.03) -
            0.13 * crease(lie - 0.345, 0.024)
          );
        },
      ),
      2,
      2,
    ),
    fabric.gloveShell,
  );
  // Elastic wrist band with a rolled edge on both sides.
  part(
    hand,
    fineGrain(
      softForm([
        [-0.152, 0.044, 0.043],
        [-0.148, 0.049, 0.048],
        [-0.142, 0.047, 0.046],
        [-0.112, 0.046, 0.045],
        [-0.105, 0.048, 0.047],
        [-0.1, 0.047, 0.046],
        [-0.097, 0.04, 0.039],
      ]),
      5,
      1,
    ),
    fabric.glove,
  );
  const jointFolds = (t: number, turn: number, joints: readonly number[]) =>
    joints.reduce((sum, joint) => {
      const lie = t - joint - 0.02 * turn;
      return (
        sum +
        crease(lie, 0.016) -
        0.72 * crease(lie - 0.034, 0.018) -
        0.72 * crease(lie + 0.034, 0.018)
      );
    }, 0);
  // Take the end of a padded path for a cap with the same bend and taper.
  const capped = (
    path: T.Vector3[],
    radius: number,
    begin: number,
    lateral: T.Vector3,
  ) => {
    const curve = new T.CatmullRomCurve3(path);
    const end = Array.from({ length: 6 }, (_, i) =>
      curve.getPoint(begin + ((1 - begin) * i) / 5),
    );
    part(
      hand,
      bentPadding(
        end,
        [
          [0, radius * 0.93, radius * 0.93],
          [0.05, radius * 1.04, radius * 1.03],
          [0.32, radius * 1.05, radius * 1.02],
          [0.62, radius, radius * 0.96],
          [0.85, radius * 0.77, radius * 0.72],
          [0.96, radius * 0.4, radius * 0.38],
          [1, 0, 0],
        ],
        (_, t) => 1.02 - 0.45 * crease(t - 0.045, 0.03),
        undefined,
        lateral,
      ),
      fabric.grip,
    );
  };
  const up = vec(0, 1, 0);
  for (const [i, [y, radius, reach]] of [
    [0.047, 0.0135, 0.002],
    [0.021, 0.0137, 0.007],
    [-0.005, 0.013, 0.004],
    [-0.029, 0.0117, -0.004],
  ].entries()) {
    const lift = i ? 0 : 0.012;
    const path = [
      point(0.034, y - 0.012 - lift, 0.008),
      point(0.045, y - 0.002, -0.018),
      point(0.026, y + 0.004 + lift, -0.043),
      point(-0.01, y + 0.005 + lift, -0.053),
      point(-0.047 - reach, y + 0.003 + lift, -0.044),
      point(-0.066 - reach, y - lift * 0.3, -0.016),
      point(-0.054 - reach, y - 0.004 - lift * 0.5, 0.01),
    ];
    part(
      hand,
      bentPadding(
        path,
        [
          [0, radius * 0.6, radius * 0.7],
          [0.13, radius * 1.02, radius * 1.1],
          [0.24, radius * 1.1, radius * 1.13],
          [0.4, radius * 0.96, radius],
          [0.55, radius * 1.03, radius * 1.05],
          [0.74, radius * 0.94, radius * 0.96],
          [0.82, radius * 0.62, radius * 0.62],
          [0.9, radius * 0.3, radius * 0.3],
          [1, 0, 0],
        ],
        (angle, t) =>
          0.96 +
          0.13 * Math.min(0, jointFolds(t, Math.cos(angle), [0.27, 0.54])),
        (angle, t) =>
          0.0011 *
          jointFolds(t, Math.cos(angle), [0.27, 0.54]) *
          Math.sin(Math.PI * t),
        up,
      ),
      fabric.gloveShell,
    );
    capped(path, radius, 0.7, up);
  }
  // A long pebbled gusset covers the ball of the thumb up to its last joint.
  const thumbPath = [
    point(-0.004, -0.092, 0.026),
    point(-0.014, -0.062, 0.035),
    point(-0.026, -0.024, 0.041),
    point(-0.039, 0.016, 0.042),
    point(-0.053, 0.044, 0.034),
    point(-0.068, 0.062, 0.02),
  ];
  const across = vec(1, 0, 0);
  const thumb = part(
    hand,
    fineGrain(
      bentPadding(
        thumbPath,
        [
          [0, 0, 0],
          [0.06, 0.014, 0.009],
          [0.24, 0.026, 0.02],
          [0.42, 0.027, 0.0215],
          [0.62, 0.0205, 0.0185],
          [0.79, 0.0165, 0.0155],
          [0.86, 0.011, 0.0105],
          [0.94, 0.005, 0.005],
          [1, 0, 0],
        ],
        (angle, t) =>
          0.96 -
          0.28 * Math.max(0, -Math.cos(angle)) +
          0.1 * Math.min(0, jointFolds(t, Math.cos(angle), [0.61])),
        (angle, t) =>
          0.0012 * jointFolds(t, Math.cos(angle), [0.61]) +
          0.0009 * Math.sin(Math.PI * t) * Math.cos(2 * angle + 11 * t),
        across,
      ),
      3,
      3.4,
    ),
    fabric.pebble,
  );
  capped(thumbPath, 0.0176, 0.76, across);
  thumb.updateMatrixWorld();
  palm.updateMatrixWorld();
  const trace = new T.Raycaster(vec(0, 0, 1), vec(0, 0, -1));
  // Lay a sewn line on the face that looks back toward the pilot.
  const stitch = (points: T.Vector3[], skin: T.Mesh, material: T.Material) => {
    const line = points.flatMap(({ x, y }) => {
      trace.ray.origin.set(x, y, 1);
      const hit = trace.intersectObject(skin, false)[0];
      return hit ? [hit.point] : [];
    });
    if (line.length > 3) seam(hand, material, line, 0.001);
  };
  const thumbCurve = new T.CatmullRomCurve3(thumbPath);
  stitch(
    Array.from({ length: 15 }, (_, i) => {
      const t = 0.08 + (0.62 * i) / 14;
      const centre = thumbCurve.getPoint(t);
      const width = 0.0245 * Math.sin(Math.PI * Math.min(0.62, 0.1 + t));
      return centre.add(vec(side * width * 0.86, 0, 0));
    }),
    thumb,
    fabric.glove,
  );
  for (const line of [
    [point(-0.012, 0.047, 0), point(0.01, 0.034, 0), point(0.044, 0.024, 0)],
    [point(0.018, 0.031, 0), point(0.03, -0.012, 0), point(0.032, -0.07, 0)],
  ])
    stitch(new T.CatmullRomCurve3(line).getPoints(16), palm, fabric.glove);
  part(
    hand,
    closureTab(0.0475, side * 0.42, 0.5, -0.139, -0.113, side * 0.002),
    fabric.panel,
  );
  const p = [
    knot.clone(),
    point(-0.036, 0.035, -0.004),
    point(-0.034, -0.024, -0.006),
    point(-0.074, -0.066, -0.002),
    point(-0.108, -0.104, 0.006),
    point(-0.105, -0.134, 0.017),
    point(-0.079, -0.127, 0.024),
    point(-0.054, -0.07, 0.012),
    point(-0.03, -0.02, 0.004),
    point(-0.034, 0.035, 0.002),
  ];
  const web = belt.clone();
  web.side = T.DoubleSide;
  const center = new T.CatmullRomCurve3(p, true);
  const ribbon = new T.PlaneGeometry(1, 1, 1, 30);
  const vertices = ribbon.getAttribute("position");
  const edges: T.Vector3[][] = [[], []];
  for (let i = 0; i <= 30; i++) {
    const t = i / 30;
    const point = center.getPoint(t);
    const tangent = center.getTangent(t);
    const width = vec(tangent.y * 0.64, -tangent.x * 0.64, 0.77);
    for (let j = 0; j < 2; j++) {
      const edge = point.clone().addScaledVector(width, (j - 0.5) * 0.022);
      vertices.setXYZ(i * 2 + j, edge.x, edge.y, edge.z);
      if (i < 30) edges[j].push(edge);
    }
  }
  ribbon.computeVertexNormals();
  part(hand, ribbon, web);
  const piping = fabric.thread.clone();
  piping.color.set(0xd8431c);
  seam(hand, piping, edges[1], 0.0028, true);
  seam(hand, fabric.harness, edges[0], 0.0026, true);
  // A moulded eye joins the control line to the webbing.
  const eye = part(
    hand,
    new T.TorusGeometry(0.0115, 0.0032, 10, 24),
    fabric.rubber,
    knot.x,
    knot.y,
    knot.z,
  );
  eye.scale.y = 1.25;
  return hand;
}

export function instrument(parent: T.Group, fabric: Fabrics, world: Terrain) {
  const { ctx, map } = texture(768, 450);
  const read = flightComputer(world.area.task.polygon);
  let chart: ReturnType<typeof navigationDisplay> | undefined;
  let track: Navigation["track"] | undefined;
  const panel = new T.Group();
  panel.position.set(0, 0.885, -0.475);
  panel.scale.setScalar(0.56);
  panel.rotation.x = -0.7;
  parent.add(panel);
  // The cradle sits between the knees and is pitched toward the eye.
  // Leave the entire LCD visible in the close instrument view.
  part(
    panel,
    new RoundedBoxGeometry(0.322, 0.191, 0.142, 3, 0.046),
    fabric.harness,
    0,
    -0.025,
    -0.078,
  );
  part(
    panel,
    new RoundedBoxGeometry(0.368, 0.239, 0.055, 3, 0.022),
    fabric.rubber,
  );
  part(
    panel,
    new RoundedBoxGeometry(0.356, 0.225, 0.03, 3, 0.012),
    fabric.vent,
    0,
    0.003,
    0.019,
  );
  part(
    panel,
    new RoundedBoxGeometry(0.325, 0.193, 0.005, 2, 0.002),
    fabric.rubber,
    0,
    0.009,
    0.034,
  );
  part(
    panel,
    new T.PlaneGeometry(0.32, 0.1875),
    new T.MeshBasicMaterial({ map }),
    0,
    0.009,
    0.037,
  );
  for (const x of [-0.032, 0, 0.032]) {
    part(
      panel,
      new RoundedBoxGeometry(x ? 0.02 : 0.031, 0.013, 0.011, 2, 0.004),
      x ? fabric.rubber : fabric.thread,
      x,
      -0.098,
      0.032,
    );
  }
  pad(panel, fabric.steel, 0, -0.097, 0.038, 0.002, 0.002, 0.001);
  for (const x of [-0.168, 0.168])
    for (const y of [-0.091, 0.093]) {
      pad(panel, fabric.rubber, x, y, 0.033, 0.006, 0.006, 0.002);
      pad(panel, fabric.steel, x, y, 0.035, 0.0038, 0.0038, 0.001);
      part(
        panel,
        new T.BoxGeometry(0.0048, 0.001, 0.001),
        fabric.vent,
        x,
        y,
        0.036,
      ).rotation.z = Math.sign(x * y) * 0.7;
    }
  let last = "";
  return (s: Frame, nav?: Navigation) => {
    const readings = read(s, nav?.course?.target);
    if (nav?.course && !nav.course.chart && !nav.assistant) nav = undefined;
    // Chart refresh is tied to simulation time (10 Hz at normal speed).
    // A new flight starts with a new track even if it has the same tick.
    const key = nav
      ? `${nav.assistant?.title ?? "map"}/${Math.floor(s.tick / 12)}/${nav.near}/${nav.thermals}/${s.airborne}`
      : Object.values(readings).join("|");
    if (last === key && track === nav?.track) return;
    last = key;
    track = nav?.track;
    if (nav?.assistant) {
      drawThermal(ctx, s, nav.track, nav.assistant, readings.vario);
    } else if (nav) {
      chart ??= navigationDisplay(ctx, world);
      chart(s, nav, readings);
    } else drawDisplay(ctx, readings);
    map.needsUpdate = true;
  };
}
