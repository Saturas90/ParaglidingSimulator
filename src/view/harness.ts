import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { vec, seam, part, link, strap, paint, type fabrics } from "./gear";
import { softForm } from "./pilot-form";
import type { pilotControls } from "./pilot-controls";

type Fabrics = ReturnType<typeof fabrics>;
const up = vec(0, 1, 0);
const anchor = (side: number) => vec(side * 0.337, 0.746, -0.38);

// A strap curved over a shoulder or around the seat needs a continuous edge.
// Sweep a flat cross section along the curve, keeping its width perpendicular
// to the tangent even where the strap changes direction.
function binding(
  parent: T.Group,
  material: T.Material,
  points: T.Vector3[],
  across: T.Vector3,
  width: number,
) {
  const curve = new T.CatmullRomCurve3(points);
  const steps = points.length * 3;
  const vertices: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  const span = vec(0, 0, 0);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps,
      p = curve.getPoint(t),
      axis = curve.getTangent(t);
    span.copy(across).addScaledVector(axis, -axis.dot(across)).normalize();
    const depth = axis.clone().cross(span);
    for (const [x, y] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
      [-1, -1],
    ]) {
      const corner = p
        .clone()
        .addScaledVector(span, x * width * 0.5)
        .addScaledVector(depth, y * 0.005);
      vertices.push(...corner.toArray());
      uv.push((x + 1) * 0.5, t);
    }
    if (i === steps) break;
    for (let j = 0; j < 4; j++) {
      const n = i * 5 + j;
      indices.push(n, n + 1, n + 5, n + 5, n + 1, n + 6);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return part(parent, geo, material);
}

// Let a continuous tape edge follow one moving attachment. The other end
// keeps its original cross-section and stays on the fixed harness anchor.
function followBindingStart(mesh: T.Mesh) {
  const { geometry } = mesh;
  const positions = geometry.getAttribute("position");
  const rest = positions.clone();
  const uv = geometry.getAttribute("uv");
  const point = new T.Vector3(),
    moved = new T.Vector3();
  return (pose: T.Matrix4) => {
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(rest, i);
      moved.copy(point).applyMatrix4(pose).lerp(point, uv.getY(i));
      positions.setXYZ(i, moved.x, moved.y, moved.z);
    }
    positions.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
  };
}

export function fittedHarness(
  body: T.Group,
  torso: T.Group,
  seat: T.Group,
  fabric: Fabrics,
  belt: T.Material,
) {
  const seatBindings: ReturnType<typeof followBindingStart>[] = [];
  const shoulderBindings: ((pose: T.Matrix4, first: boolean) => void)[] = [];
  // Rounded front container with a stitched lip underneath the flight deck.
  part(
    body,
    softForm(
      [
        [0.63, 0, 0],
        [0.66, 0.102, 0.06],
        [0.72, 0.153, 0.094],
        [0.795, 0.158, 0.09],
        [0.841, 0.147, 0.072],
        [0.865, 0.101, 0.063],
        [0.873, 0.042, 0.044],
        [0.88, 0, 0],
      ],
      (a, t) => 0.003 * Math.sin(a * 7 + t * 23) * Math.sin(t * Math.PI),
    ),
    fabric.harness,
    0,
    0,
    -0.565,
  );
  const rim = [
    vec(-0.354, 0.801, -0.412),
    vec(-0.306, 0.884, -0.387),
    vec(-0.228, 0.928, -0.404),
    vec(-0.164, 0.932, -0.436),
    vec(-0.1, 0.895, -0.509),
    vec(0, 0.866, -0.51),
    vec(0.1, 0.895, -0.509),
    vec(0.164, 0.932, -0.436),
    vec(0.228, 0.941, -0.404),
    vec(0.306, 0.884, -0.387),
    vec(0.354, 0.801, -0.412),
  ];
  binding(body, fabric.panel, rim, vec(0, 1, 0), 0.043);
  seam(
    body,
    fabric.thread,
    rim.map((p) => p.clone().add(vec(0, 0.007, 0.008))),
    0.005,
  );
  seam(
    body,
    fabric.stitch,
    rim.map((p) => p.clone().add(vec(0, -0.011, 0.008))),
    0.0014,
  );
  // A contoured seat pan, with two load paths up each side to the karabiner.
  const pan = part(
    seat,
    new RoundedBoxGeometry(0.49, 0.094, 0.36, 5, 0.045),
    fabric.harness,
    0,
    0.49,
    -0.072,
  );
  pan.rotation.x = 0.1;
  for (const side of [-1, 1]) {
    const hip = anchor(side);
    const out = (x: number, y: number, z: number) => vec(x * side, y, z);
    const lower = [
      out(0.078, 0.452, 0.064),
      out(0.219, 0.467, 0.031),
      out(0.256, 0.534, -0.013),
      out(0.31, 0.67, -0.234),
      hip,
    ];
    seatBindings.push(
      followBindingStart(binding(body, belt, lower, vec(0, 0, 1), 0.069)),
    );
    const upper = [
      out(0.159, 0.904, 0.21),
      out(0.201, 0.864, 0.124),
      out(0.235, 0.801, -0.033),
      out(0.286, 0.78, -0.225),
      hip,
    ];
    binding(body, fabric.harness, upper, vec(0, 1, 0), 0.124);
    seam(
      body,
      fabric.thread,
      upper.map((p) => p.clone().add(out(0.006, 0.043, 0))),
      0.0042,
    );
    seatBindings.push(
      followBindingStart(
        binding(
          body,
          belt,
          [
            out(0.141, 0.496, -0.196),
            out(0.244, 0.52, -0.193),
            out(0.304, 0.626, -0.292),
            hip,
          ],
          vec(0, 0, 1),
          0.052,
        ),
      ),
    );
    const halfRim = side < 0 ? rim.slice(0, 5) : rim.slice(6).reverse();
    binding(
      body,
      belt,
      [hip, ...halfRim, out(0.105, 0.834, -0.54)],
      vec(0, 0, 1),
      0.033,
    );
    // Keep the shoulder pads with the torso. In cockpit view these would
    // otherwise cut through the eye when the pilot looks down or sideways.
    const shoulder = [
      out(0.139, 0.866, 0.225),
      out(0.164, 1.036, 0.14),
      out(0.162, 1.139, 0.049),
      out(0.147, 1.151, -0.055),
      out(0.138, 1.088, -0.13),
      out(0.144, 0.962, -0.146),
      out(0.2, 0.8, -0.165),
    ];
    binding(torso, fabric.harness, shoulder, vec(1, 0, 0), 0.081);
    binding(
      torso,
      belt,
      shoulder.map((p) => p.clone().add(vec(0, 0.006, -0.008))),
      vec(1, 0, 0),
      0.046,
    );
    const shoulderLoad = binding(
      body,
      belt,
      [
        out(0.143, 0.97, -0.146),
        out(0.213, 0.875, -0.227),
        out(0.286, 0.805, -0.321),
        hip,
      ],
      vec(1, 0, 0),
      0.044,
    );
    const fitShoulder = followBindingStart(shoulderLoad);
    shoulderBindings.push((pose, first) => {
      shoulderLoad.visible = !first;
      fitShoulder(pose);
    });
    strap(body, belt, hip, out(0.117, 0.798, -0.598), 0.044);
    const adjust = part(
      torso,
      new RoundedBoxGeometry(0.067, 0.041, 0.016, 2, 0.005),
      fabric.anodized,
      side * 0.144,
      0.974,
      -0.158,
    );
    part(
      adjust,
      new T.BoxGeometry(0.046, 0.026, 0.004),
      fabric.rubber,
      0,
      0,
      -0.009,
    );
    part(
      adjust,
      new T.BoxGeometry(0.054, 0.008, 0.006),
      fabric.steel,
      0,
      0,
      -0.012,
    );
  }
  binding(
    torso,
    belt,
    [
      vec(-0.145, 0.933, -0.146),
      vec(0, 0.914, -0.175),
      vec(0.145, 0.933, -0.146),
    ],
    up,
    0.04,
  );
  part(
    torso,
    new RoundedBoxGeometry(0.08, 0.048, 0.022, 2, 0.006),
    fabric.rubber,
    0,
    0.914,
    -0.179,
  );
  part(
    torso,
    new T.BoxGeometry(0.028, 0.021, 0.01),
    fabric.thread,
    0,
    0.914,
    -0.19,
  );
  return (torsoPose: T.Matrix4, seatPose: T.Matrix4, first: boolean) => {
    for (const update of seatBindings) update(seatPose);
    for (const update of shoulderBindings) update(torsoPose, first);
  };
}

// Keep the leg loops on the upper thighs during the running-to-seated
// transition. The lower strap end moves with the loop while the upper end stays fixed.
export function loadStraps(
  body: T.Group,
  side: number,
  leg: T.Vector3,
  fabric: Pick<Fabrics, "harness" | "stitch">,
  belt: T.Material,
) {
  const loop = new T.Group();
  body.add(loop);
  part(
    loop,
    new T.CylinderGeometry(0.121, 0.122, 0.077, 32, 1, true),
    fabric.harness,
  );
  const band = new T.CylinderGeometry(0.124, 0.124, 0.044, 32, 1, true);
  const uv = band.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i));
  part(loop, band, belt);
  for (const y of [-0.035, 0.035]) {
    part(
      loop,
      new T.TorusGeometry(0.121, 0.0027, 5, 32),
      fabric.stitch,
      0,
      y,
      0,
    ).rotation.x = Math.PI / 2;
  }
  const end = anchor(side);
  const axis = new T.Vector3(),
    start = new T.Vector3();
  const tie = strap(body, belt, leg, end, 0.042);
  const rest = leg.distanceTo(end);
  return (knee: T.Vector3, currentHip = leg) => {
    loop.position.lerpVectors(currentHip, knee, 0.48);
    loop.quaternion.setFromUnitVectors(
      up,
      axis.subVectors(knee, currentHip).normalize(),
    );
    // Face the carabiner even when the thigh swings through vertical.
    start
      .subVectors(end, loop.position)
      .projectOnPlane(axis)
      .setLength(0.119)
      .add(loop.position);
    tie.position.lerpVectors(start, end, 0.5);
    tie.scale.y = start.distanceTo(end) / rest;
    tie.quaternion.setFromUnitVectors(
      up,
      axis.subVectors(end, start).normalize(),
    );
  };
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
  const { hip, ring, terminals, guideMount, guide, brakeLead, direction } = rig;
  const base = anchor(side);
  const along = (origin: T.Vector3, step: number) =>
    origin.clone().addScaledVector(direction, step);
  const lower = along(hip, -0.042),
    upper = along(hip, 0.044);
  strap(body, belt, base, lower, 0.056);
  strap(
    body,
    fabric.thread,
    base.clone().lerp(lower, 0.22),
    lower,
    0.034,
    0.016,
  );
  buckle(body, fabric, base, lower);
  link(body, fabric, hip.x, hip.y, hip.z, -side * 0.22, 1.08);

  const top = along(ring, -0.086);
  strap(body, belt, upper, top, 0.041);
  const front = vec(0, 0, 0.009);
  for (const [p, step] of [
    [upper, 0.071],
    [top, -0.077],
  ] as const)
    strap(
      body,
      belt,
      p.clone().add(front),
      along(p, step).add(front),
      0.039,
      0.008,
    );
  strap(
    body,
    belt,
    upper
      .clone()
      .lerp(top, 0.54)
      .add(vec(0, 0, -0.009)),
    top.clone().add(vec(side * 0.022, 0, -0.016)),
    0.027,
  );

  // The brake line runs through the outside guide. A textile keeper wraps
  // the bearing and the riser, leaving the central opening unobstructed.
  const tail = guide.clone().add(vec(-side * 0.015, 0, 0));
  const tag = strap(body, belt, guideMount, tail, 0.026);
  tag.scale.z = 1.2;
  strap(
    body,
    fabric.harness,
    along(guideMount, -0.022),
    along(guideMount, 0.022),
    0.05,
    0.021,
  );
  for (const [radius, thickness, mat] of [
    [0.013, 0.0047, fabric.steel],
    [0.009, 0.002, fabric.rubber],
  ] as const) {
    const keeper = part(
      body,
      new T.TorusGeometry(radius, thickness, 7, 24),
      mat,
      guide.x,
      guide.y,
      guide.z,
    );
    keeper.quaternion.setFromUnitVectors(vec(0, 0, 1), direction);
  }
  strap(body, belt, ring.clone().add(vec(0, -0.027, 0)), brakeLead, 0.013);
  const fairlead = part(
    body,
    new T.TorusGeometry(0.007, 0.0025, 6, 16),
    fabric.anodized,
    brakeLead.x,
    brakeLead.y,
    brakeLead.z,
  );
  fairlead.quaternion.setFromUnitVectors(vec(0, 0, 1), direction);
  const lock = along(top, 0.03);
  link(body, fabric, lock.x, lock.y, lock.z, -side * 0.25, 0.79);
  const sleeves = [paint(0xdb9d1c), paint(0xcf2d17), paint(0x247e99)];
  terminals.forEach((point, i) => {
    const start = along(point, -0.04);
    strap(body, sleeves[i], start, point, 0.011, 0.014);
    strap(
      body,
      fabric.stitch,
      along(point, -0.011),
      along(point, -0.008),
      0.012,
      0.015,
    );
    const loop = part(
      body,
      new T.TorusGeometry(0.006, 0.003, 6, 14),
      sleeves[i],
      start.x,
      start.y,
      start.z,
    );
    loop.rotation.y = Math.PI * 0.5;
  });
}
