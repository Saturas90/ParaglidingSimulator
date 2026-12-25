import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { Frame } from "../sim/session";
import type { Terrain } from "../sim/area";
import type { Navigation } from "./navigation";
import { navigationDisplay } from "./navigation-display";
import { drawThermal } from "./thermal-display";
import { drawDisplay, flightComputer } from "./flight-display";
import { softForm } from "./pilot-form";
import type { pilotControls } from "./pilot-controls";

export { pilotCuff, pilotKnee, pilotLimb } from "./pilot-form";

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

function swatch(leather: boolean) {
  const size = 128;
  const { ctx, map } = texture(size, size);
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const warp = Math.sin((x + 2 * (y % 4)) * Math.PI * 0.25);
      const weft = Math.cos(y * Math.PI * 0.5);
      const grain =
        Math.sin(x * 1.53 + Math.cos(y * 1.28) * 1.4) *
        Math.sin(y * 2.08 + Math.cos(x * 1.16));
      const fleck =
        ((Math.imul(x + 97, 173) ^ Math.imul(y + 17, 353)) % 27) - 13;
      const shade = leather
        ? 220 + grain * 17 + fleck * 0.68
        : 234 + warp * 7 + weft * 4 + fleck * 0.32;
      const i = (y * size + x) * 4;
      image.data.set([shade, shade, shade, 255], i);
    }
  }
  ctx.putImageData(image, 0, 0);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.repeat.set(leather ? 2 : 3, 2);
  return map;
}

export function fabrics() {
  const woven = swatch(false);
  const hide = swatch(true);
  const textile = (color: number, roughness = 0.87, leather = false) =>
    new T.MeshStandardMaterial({
      color,
      map: leather ? hide : woven,
      bumpMap: leather ? hide : woven,
      bumpScale: leather ? 0.024 : 0.017,
      roughness,
    });
  return {
    jacket: textile(0x166c86, 0.65),
    jacketTrim: textile(0x235766, 0.82),
    pants: textile(0x54525a),
    knee: textile(0x57555d),
    harness: textile(0x2a2b2c),
    panel: textile(0x393733, 0.77),
    glove: textile(0x333333, 0.86),
    grip: textile(0x403931, 0.59, true),
    leather: textile(0x504939, 0.59, true),
    sole: textile(0x544d42, 0.83, true),
    lace: paint(0xbda280),
    rubber: paint(0x23252a, 0.9),
    steel: paint(0xb5c4cc, 0.28, 0.52),
    anodized: paint(0x626c72, 0.36, 0.64),
    thread: paint(0xe77b34, 0.75),
    shell: paint(0xe0ded3, 0.44),
    vent: paint(0x232c32, 0.65),
    stitch: paint(0x6a645b),
  };
}

type Fabrics = ReturnType<typeof fabrics>;

function seam(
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

export function webbing() {
  const { ctx, map } = texture(64, 256);
  ctx.fillStyle = "#272a2a";
  ctx.fillRect(0, 0, 64, 256);
  for (let y = 0; y < 256; y += 4) {
    ctx.fillStyle = y % 8 ? "#4b4d48" : "#40413e";
    ctx.fillRect(0, y, 64, 1);
  }
  for (const x of [3, 10, 52, 59]) {
    ctx.fillStyle = "#6b6860";
    ctx.fillRect(x, 0, 1, 256);
  }
  ctx.strokeStyle = "#b6794c";
  ctx.lineWidth = 2;
  ctx.strokeRect(12, 31, 40, 35);
  ctx.beginPath();
  ctx.moveTo(12, 31);
  ctx.lineTo(52, 66);
  ctx.moveTo(52, 31);
  ctx.lineTo(12, 66);
  ctx.stroke();
  return new T.MeshStandardMaterial({
    map,
    bumpMap: map,
    bumpScale: 0.12,
    roughness: 0.86,
  });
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
  mesh.position.lerpVectors(a, b, 0.5);
  mesh.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize());
  return mesh;
}

function helmet(head: T.Group, fabric: Fabrics, belt: T.Material) {
  const { ctx, map } = texture(512, 256);
  ctx.fillStyle = "#fffdf6";
  ctx.fillRect(0, 0, 512, 256);
  // Vents share the shell's curve and sit in its molded recesses.
  for (const [x, y, w, h, angle] of [
    [35, 101, 12, 21, -0.36],
    [477, 101, 12, 21, 0.36],
    [56, 154, 9, 15, -0.45],
    [456, 154, 9, 15, 0.45],
    [37, 47, 13, 16, -0.24],
    [475, 47, 13, 16, 0.24],
    [112, 115, 10, 22, -0.4],
    [400, 115, 10, 22, 0.4],
    [211, 76, 11, 23, -0.35],
    [301, 76, 11, 23, 0.35],
  ]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    const recess = ctx.createLinearGradient(0, -h, 0, h);
    recess.addColorStop(0, "#827f74");
    recess.addColorStop(0.55, "#282728");
    recess.addColorStop(0.82, "#292a29");
    recess.addColorStop(1, "#bdb8a8");
    ctx.fillStyle = recess;
    ctx.beginPath();
    ctx.ellipse(0, 0, w * 0.5, h * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const shell = fabric.shell.clone();
  shell.map = map;
  shell.bumpMap = map;
  shell.bumpScale = 0.032;
  pad(head, fabric.vent, 0, 1.267, 0.014, 0.136, 0.068, 0.142);
  part(
    head,
    softForm([
      [1.255, 0.138, 0.124],
      [1.278, 0.147, 0.151],
      [1.327, 0.15, 0.158],
      [1.392, 0.14, 0.148],
      [1.445, 0.102, 0.108],
      [1.467, 0.062, 0.064],
      [1.478, 0, 0],
    ]),
    shell,
    0,
    0,
    0.021,
  );
  pad(head, fabric.panel, 0, 1.245, -0.071, 0.091, 0.08, 0.079);
  const goggles = pad(head, fabric.vent, 0, 1.296, -0.107, 0.137, 0.041, 0.053);
  goggles.rotation.x = 0.1;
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
  fabric: Fabrics,
  belt: T.Material,
) {
  helmet(head, fabric, belt);
  // The front torso sits inside the near plane. Rear collar stays on the body.
  part(
    head,
    softForm([
      [0.76, 0.133, 0.11],
      [0.85, 0.175, 0.147],
      [0.99, 0.198, 0.151],
      [1.076, 0.21, 0.144],
      [1.132, 0.163, 0.131],
      [1.18, 0.08, 0.093],
    ]),
    fabric.jacket,
  );
  part(
    body,
    softForm(
      [
        [1.09, 0.074, 0.058],
        [1.112, 0.132, 0.096],
        [1.159, 0.137, 0.106],
        [1.201, 0.108, 0.085],
        [1.225, 0.081, 0.069],
      ],
      (angle, t) => Math.sin(t * 11 + 1.3 * Math.cos(angle * 2)) * 0.006,
    ),
    fabric.jacketTrim,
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
  part(
    body,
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
    fabric.panel,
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
    0.0042,
    true,
  );
  const zipper = tracePanel([
    vec(-0.078, 0.9, 0),
    vec(-0.11, 0.83, 0),
    vec(-0.123, 0.73, 0),
    vec(-0.125, 0.62, 0),
    vec(-0.103, 0.539, 0),
  ]);
  seam(body, fabric.harness, zipper, 0.0061);
  seam(
    body,
    fabric.stitch,
    zipper.map((p) => p.clone().add(vec(0.003, 0, 0.005))),
    0.0014,
  );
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
  const hip = part(
    body,
    new RoundedBoxGeometry(0.656, 0.171, 0.341, 3, 0.082),
    fabric.harness,
    0,
    0.698,
    -0.512,
  );
  hip.rotation.x = -0.12;
  cockpitPad(body, fabric, belt);
  for (const side of [-1, 1]) {
    strap(
      body,
      belt,
      vec(side * 0.179, 0.813, -0.125),
      vec(side * 0.121, 1.139, -0.088),
      0.061,
    );
  }
}

function link(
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
  const gate = part(
    link,
    new RoundedBoxGeometry(0.012, 0.036, 0.014, 2, 0.004),
    fabric.anodized,
    0.028,
    0.013,
  );
  gate.rotation.z = -0.13;
  const knurl = new T.CylinderGeometry(0.008, 0.0085, 0.0017, 8);
  for (const y of [-0.008, -0.003, 0.002, 0.007])
    part(gate, knurl, fabric.steel, 0, y);
}

function buckle(body: T.Group, fabric: Fabrics, a: T.Vector3, b: T.Vector3) {
  const clip = part(
    body,
    new RoundedBoxGeometry(0.064, 0.046, 0.016, 2, 0.007),
    fabric.anodized,
  );
  clip.position.lerpVectors(a, b, 0.34);
  clip.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize());
  const latch = new RoundedBoxGeometry(0.012, 0.023, 0.01, 2, 0.003);
  for (const x of [-0.026, 0.026]) part(clip, latch, fabric.steel, x, 0, 0.006);
  part(
    clip,
    new RoundedBoxGeometry(0.04, 0.023, 0.007, 1, 0.003),
    fabric.rubber,
    0,
    0.002,
    0.009,
  );
}

export function risers(
  body: T.Group,
  rig: ReturnType<typeof pilotControls>,
  side: number,
  fabric: Fabrics,
  belt: T.Material,
) {
  const { hip, ring, brakeLead, guideMount, guide, direction } = rig;
  const base = vec(side * 0.289, 0.681, -0.387);
  const upper = ring.clone().addScaledVector(direction, -0.105);
  strap(body, belt, base, hip, 0.055);
  strap(body, fabric.thread, base.clone().lerp(hip, 0.34), hip, 0.032, 0.016);
  buckle(body, fabric, base, hip);
  link(body, fabric, hip.x, hip.y, hip.z, -side * 0.37, 1.02);
  strap(body, belt, hip, upper, 0.041);
  const binding = vec(side * 0.011, 0, -0.012);
  strap(
    body,
    belt,
    hip.clone().lerp(upper, 0.43).add(binding),
    upper.clone().add(binding),
    0.024,
  );
  strap(
    body,
    fabric.thread,
    guideMount
      .clone()
      .addScaledVector(direction, -0.05)
      .add(vec(0, 0, 0.007)),
    guideMount.clone().add(vec(0, 0, 0.007)),
    0.019,
    0.006,
  );
  link(body, fabric, upper.x, upper.y + 0.034, upper.z, -side * 0.23, 0.8);
  strap(
    body,
    belt,
    guideMount,
    guide.clone().add(vec(-side * 0.015, 0, 0)),
    0.024,
  );
  const keeper = part(
    body,
    new T.TorusGeometry(0.012, 0.0045, 6, 12),
    fabric.steel,
    guide.x,
    guide.y,
    guide.z,
  );
  keeper.quaternion.setFromUnitVectors(vec(0, 0, 1), direction);
  const fairlead = part(
    body,
    new T.TorusGeometry(0.007, 0.0025, 6, 12),
    fabric.anodized,
    brakeLead.x,
    brakeLead.y,
    brakeLead.z,
  );
  fairlead.quaternion.copy(keeper.quaternion);
  for (const [offset, terminal] of [
    [-0.015, fabric.thread],
    [0.002, fabric.steel],
    [0.018, fabric.jacketTrim],
  ] as const) {
    const lug = vec(offset * side, 0.004 - Math.abs(offset) * 0.6, 0.015);
    strap(
      body,
      terminal,
      upper.clone().lerp(ring, 0.52).add(lug),
      ring.clone().add(lug),
      0.011,
      0.017,
    );
  }
}

export function boot(body: T.Group, fabric: Fabrics) {
  const foot = new T.Group();
  body.add(foot);
  const outsole = softForm([
    [-0.113, 0, 0],
    [-0.089, 0.063, 0.021],
    [-0.051, 0.078, 0.03],
    [0.016, 0.069, 0.029],
    [0.084, 0.086, 0.031],
    [0.143, 0.084, 0.033],
    [0.177, 0.048, 0.027],
    [0.191, 0, 0],
  ]).rotateX(-Math.PI / 2);
  part(foot, outsole, fabric.sole, 0, -0.046);
  const upper = softForm([
    [-0.105, 0, 0],
    [-0.083, 0.057, 0.031],
    [-0.043, 0.073, 0.065],
    [0.009, 0.069, 0.073],
    [0.08, 0.081, 0.054],
    [0.135, 0.078, 0.041],
    [0.17, 0.045, 0.026],
    [0.184, 0, 0],
  ]).rotateX(-Math.PI / 2);
  part(foot, upper, fabric.leather, 0, -0.012);
  pad(foot, fabric.rubber, 0, -0.013, -0.146, 0.074, 0.045, 0.04);
  pad(foot, fabric.rubber, 0, 0.041, 0.003, 0.055, 0.035, 0.091);
  const tread = new RoundedBoxGeometry(0.034, 0.012, 0.026, 1, 0.004);
  for (let i = 0; i < 6; i++)
    for (const side of [-1, 1]) {
      part(
        foot,
        tread,
        fabric.rubber,
        side * (0.036 + (i % 2) * 0.009),
        -0.073,
        0.057 - i * 0.04,
      ).rotation.y = side * 0.21;
    }
  const points = [
    vec(-0.035, 0.065, -0.06),
    vec(0.031, 0.069, -0.048),
    vec(-0.037, 0.074, -0.031),
    vec(0.036, 0.075, -0.014),
    vec(-0.039, 0.073, 0.002),
    vec(0.037, 0.073, 0.018),
  ];
  const eyelet = new T.TorusGeometry(0.0043, 0.0016, 5, 9);
  for (const p of points)
    part(foot, eyelet, fabric.anodized, p.x, p.y - 0.001, p.z).rotation.x =
      Math.PI / 2;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    strap(foot, fabric.lace, a, b, 0.006, 0.004);
  }
  for (const side of [-1, 1]) {
    seam(
      foot,
      fabric.stitch,
      [
        vec(side * 0.046, 0.026, -0.145),
        vec(side * 0.072, 0.02, -0.111),
        vec(side * 0.069, 0.035, -0.06),
        vec(side * 0.058, 0.046, -0.025),
        vec(side * 0.061, 0.034, 0.044),
      ],
      0.0022,
    );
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
  part(
    hand,
    softForm([
      [-0.105, 0.038, 0.049],
      [-0.082, 0.044, 0.057],
      [-0.05, 0.055, 0.057],
      [-0.015, 0.056, 0.055],
      [0.026, 0.05, 0.048],
      [0.061, 0.036, 0.034],
      [0.078, 0, 0],
    ]),
    fabric.grip,
  );
  const thumb = part(
    hand,
    softForm([
      [-0.056, 0, 0],
      [-0.041, 0.023, 0.019],
      [-0.018, 0.026, 0.026],
      [0.014, 0.023, 0.024],
      [0.037, 0.013, 0.02],
      [0.047, 0, 0],
    ]),
    fabric.grip,
    -side * 0.033,
    0.035,
    0.031,
  );
  thumb.rotation.set(-0.31, 0, side * -0.54);
  for (let i = 0; i < 4; i++) {
    const x = side * (-0.038 + i * 0.023);
    const y = 0.087 - (i === 0 ? 0.004 : 0.005 * (i - 1));
    const reach = 0.022 + i * 0.002;
    seam(
      hand,
      i === 3 ? fabric.glove : fabric.grip,
      [
        vec(x * 0.74, y - 0.056, reach - 0.038),
        vec(x, y - 0.026, reach - 0.059),
        vec(x, y, reach - 0.044),
        vec(x - side * 0.003, y + 0.003, reach - 0.018),
        vec(x - side * 0.006, y - 0.021, reach),
        vec(x * 0.7 - side * 0.004, y - 0.049, reach - 0.013),
      ],
      0.012 - i * 0.0007,
    );
  }
  seam(
    hand,
    fabric.stitch,
    [
      vec(-side * 0.022, -0.064, 0.052),
      vec(side * 0.005, -0.059, 0.058),
      vec(side * 0.036, -0.043, 0.043),
      vec(side * 0.047, -0.012, 0.031),
      vec(side * 0.027, 0.031, 0.041),
    ],
    0.0016,
  );
  const closure = part(
    hand,
    new RoundedBoxGeometry(0.083, 0.026, 0.016, 2, 0.007),
    belt,
    side * 0.011,
    -0.082,
    0.046,
  );
  closure.rotation.z = side * 0.15;
  const p = [
    knot.clone(),
    vec(-side * 0.058, -0.018, 0.017),
    vec(-side * 0.106, -0.089, 0.02),
    vec(-side * 0.088, -0.132, 0.027),
    vec(-side * 0.053, -0.114, 0.041),
    vec(-side * 0.03, -0.047, 0.036),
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
  seam(hand, fabric.thread, edges[1], 0.0028, true);
  seam(hand, fabric.harness, edges[0], 0.0026, true);
  link(hand, fabric, knot.x, knot.y, knot.z, 0, 0.35);
  return hand;
}

function cockpitPad(parent: T.Group, fabric: Fabrics, belt: T.Material) {
  const around = [
    vec(-0.318, 0.743, -0.51),
    vec(-0.252, 0.776, -0.541),
    vec(-0.135, 0.789, -0.528),
    vec(0, 0.8, -0.52),
    vec(0.135, 0.789, -0.528),
    vec(0.252, 0.776, -0.541),
    vec(0.318, 0.743, -0.51),
  ];
  seam(parent, fabric.thread, around, 0.0048);
  for (const side of [-1, 1]) {
    strap(
      parent,
      belt,
      vec(side * 0.29, 0.674, -0.376),
      vec(side * 0.195, 0.794, -0.527),
      0.042,
    );
    strap(
      parent,
      belt,
      vec(side * 0.216, 0.746, -0.414),
      vec(side * 0.131, 0.821, -0.556),
      0.036,
    );
  }
}

export function instrument(parent: T.Group, fabric: Fabrics, world: Terrain) {
  const { ctx, map } = texture(768, 450);
  const read = flightComputer(world.area.task.polygon);
  let chart: ReturnType<typeof navigationDisplay> | undefined;
  let track: Navigation["track"] | undefined;
  const panel = new T.Group();
  panel.position.set(0, 0.894, -0.558);
  panel.rotation.x = -0.64;
  parent.add(panel);
  // Lift the screen clear of the knees on a padded harness mount.
  part(
    panel,
    new RoundedBoxGeometry(0.328, 0.205, 0.124, 3, 0.033),
    fabric.harness,
    0,
    -0.021,
    -0.08,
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
