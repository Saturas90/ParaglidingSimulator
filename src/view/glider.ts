import { attitude, harness } from "./pose";
import * as T from "three";
import { foil, deform, sections, slices, scaleWing } from "../sim/canopy";
import type { Frame } from "../sim/session";
import type { Terrain } from "../sim/area";
import type { Navigation } from "./navigation";
import { xyz } from "./landscape";
import { canopyCloth, cellCount, lineRows } from "./canopy-cloth";
import { pilotControls } from "./pilot-controls";
import {
  boot,
  fabrics,
  glove,
  instrument,
  pad,
  paint,
  part,
  pilotBody,
  pilotLimb,
  pilotKnee,
  pilotCuff,
  risers,
  vec,
  webbing,
} from "./gear";

const up = vec(0, 1, 0);
function tube(
  parent: T.Object3D,
  material: T.Material,
  section: number | T.BufferGeometry,
  flexible = false,
) {
  const geometry =
    typeof section === "number"
      ? new T.CylinderGeometry(section * 0.87, section, 1, 10, flexible ? 8 : 1)
      : section;
  const obj = part(parent, geometry, material);
  const points = geometry.getAttribute("position");
  const straight = flexible ? points.clone() : null;
  const axis = new T.Vector3(),
    down = new T.Vector3();
  const inverse = new T.Quaternion();
  let bent = false;
  return (a: T.Vector3, b: T.Vector3, sag = 0) => {
    obj.position.lerpVectors(a, b, 0.5);
    obj.scale.y = a.distanceTo(b);
    obj.quaternion.setFromUnitVectors(up, axis.subVectors(b, a).normalize());
    if (!straight || (!sag && !bent)) return;
    // Bend across the line in the direction of gravity. Keep both anchors fixed.
    down.set(0, -sag, 0).applyQuaternion(inverse.copy(obj.quaternion).invert());
    for (let i = 0; i < points.count; i++) {
      const arc = 1 - 4 * straight.getY(i) ** 2;
      points.setX(i, straight.getX(i) + arc * down.x);
      points.setZ(i, straight.getZ(i) + arc * down.z);
    }
    points.needsUpdate = true;
    geometry.computeBoundingSphere();
    bent = sag > 0;
  };
}
type MaterialPoint = (node: ReturnType<typeof foil>, s: Frame) => T.Vector3;
function innerRibs(parent: T.Group, skin: T.BufferAttribute) {
  const chords = slices / 2 + 1;
  const pairs: [upper: number, lower: number][] = [];
  const indices = [];
  for (let rib = 1; rib < cellCount; rib++) {
    const row = (rib * sections * (slices + 1)) / cellCount;
    for (let chord = 0; chord < chords; chord++) {
      const start = pairs.length * 2;
      pairs.push([row + chord, row + slices - chord]);
      if (chord < chords - 1)
        indices.push(
          start,
          start + 1,
          start + 2,
          start + 2,
          start + 1,
          start + 3,
        );
    }
  }
  const geometry = new T.BufferGeometry();
  const vertices = new T.BufferAttribute(
    new Float32Array(pairs.length * 6),
    3,
  ).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute("position", vertices);
  geometry.setIndex(indices);
  // The uncoated, unlit interior appears behind the orange intake binding.
  const fabric = new T.MeshBasicMaterial({
    color: 0x9c480d,
    side: T.DoubleSide,
  });
  const mesh = new T.Mesh(geometry, fabric);
  parent.add(mesh);
  const upper = new T.Vector3();
  const lower = new T.Vector3();
  return () => {
    pairs.forEach(([a, b], i) => {
      upper.fromBufferAttribute(skin, a);
      lower.fromBufferAttribute(skin, b);
      upper.lerp(lower, 0.015);
      lower.lerp(upper, 0.015);
      vertices.setXYZ(i * 2, upper.x, upper.y, upper.z);
      vertices.setXYZ(i * 2 + 1, lower.x, lower.y, lower.z);
    });
    vertices.needsUpdate = true;
    geometry.computeBoundingSphere();
  };
}

function wing(group: T.Group, point: MaterialPoint) {
  const positions = [],
    indices = [],
    uv = [],
    nodes: ReturnType<typeof foil>[] = [];
  for (let i = 0; i <= sections; i++) {
    const u = (2 * i) / sections - 1;
    for (let j = 0; j <= slices; j++) {
      const t = (2 * Math.PI * j) / slices,
        idx = positions.length / 3;
      const node = foil(u, t);
      positions.push(node.x, node.y, node.z);
      nodes.push(node);
      uv.push(i / sections, 1 - j / slices);
      if (i < sections && j < slices)
        indices.push(
          idx,
          idx + 1,
          idx + slices + 1,
          idx + 1,
          idx + slices + 2,
          idx + slices + 1,
        );
    }
  }
  // Duplicate the outer ribs to give the sewn end panels their own normals.
  // Choose UVs in the dark tip fabric, away from the intake and trailing hem.
  for (const side of [-1, 1]) {
    const first = nodes.length;
    const edge = side === -1 ? 0 : sections * (slices + 1);
    for (let j = 0; j < slices; j++) {
      const node = nodes[edge + j];
      nodes.push(node);
      positions.push(node.x, node.y, node.z);
      uv.push(
        0.983 + 0.012 * node.nose,
        0.76 + 0.07 * Math.sin((2 * Math.PI * j) / slices),
      );
    }
    for (let j = 1; j < slices - 1; j++) {
      if (side < 0) indices.push(first, first + j, first + j + 1);
      else indices.push(first, first + j + 1, first + j);
    }
  }
  const geo = new T.BufferGeometry();
  const attr = new T.Float32BufferAttribute(positions, 3).setUsage(
    T.DynamicDrawUsage,
  );
  geo.setAttribute("position", attr);
  geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const cloth = canopyCloth();
  const obj = new T.Mesh(geo, cloth.material);
  group.add(obj);
  const updateRibs = innerRibs(group, attr);
  let last = "";
  return (s: Frame) => {
    cloth.update(s);
    const { left, right } = s.canopy,
      key = [
        left,
        right,
        s.inflation.left,
        s.inflation.right,
        s.flow.frontal,
        s.flow.separation,
        s.flow.parachutal,
        s.flow.spin,
        s.launch?.drape,
      ].join(" ");
    if (last === key && !s.launch) return obj;
    last = key;
    nodes.forEach((node, i) => {
      const p = point(node, s);
      attr.setXYZ(i, p.x, p.y, p.z);
    });
    attr.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    updateRibs();
    return obj;
  };
}
export function glider(scene: T.Scene, world: Terrain) {
  const body = new T.Group(),
    canopy = new T.Group();
  scene.add(body, canopy);
  const inverse = new T.Quaternion();
  const local = new T.Vector3();
  const point: MaterialPoint = (node, s) => {
    const key = node.u < 0 ? "left" : "right";
    const p = deform(
      node,
      s.canopy[key],
      s.inflation[key],
      s.flow,
      s.launch?.drape,
    );
    local.set(p.x, p.y, p.z);
    // Loose fabric and its line attachments lie on the slope. The solver
    // checks the unconstrained skin for clearance before allowing liftoff.
    if (s.launch) {
      local.applyQuaternion(canopy.quaternion).add(canopy.position);
      local.y = Math.max(
        local.y,
        world.surface(local.x, -local.z).height + 0.026,
      );
      local.sub(canopy.position).applyQuaternion(inverse);
    }
    return local;
  };
  const fabric = fabrics(),
    belt = webbing();
  const updateWing = wing(canopy, point);
  const display = instrument(body, fabric, world);
  const cords = [paint(0xeac74c), paint(0xf04429), paint(0x46a6cb)];
  const head = new T.Group();
  body.add(head);
  pilotBody(body, head, fabric, belt);
  const limbs: ((s: Frame) => void)[] = [],
    lines: ((s: Frame) => void)[] = [];
  for (const side of [-1, 1]) {
    const leg = vec(0.129 * side, 0.59, 0),
      knee = vec(side * (side > 0 ? 0.27 : 0.231), 0.738, -0.53),
      ankle = vec(
        side * (side > 0 ? 0.314 : 0.276),
        side > 0 ? 0.524 : 0.568,
        -1.027,
      );
    const joint = part(
      body,
      pilotKnee(side),
      fabric.knee,
      knee.x,
      knee.y,
      knee.z,
    );
    const thigh = tube(body, fabric.pants, pilotLimb("thigh", side));
    const shin = tube(body, fabric.pants, pilotLimb("shin", side));
    const foot = boot(body, fabric);
    foot.rotation.y = side * -0.09;
    limbs.push((s) => {
      const walking = s.launch
        ? 1
        : s.takeoffTick
          ? Math.max(0, 1 - (s.tick - s.takeoffTick) / 100)
          : 0;
      const phase = s.runDistance * 3.8;
      const stride = Math.min(1, s.ground / 2.5);
      const sweep = side * Math.sin(phase) * stride;
      const lift = Math.max(0, side * Math.cos(phase)) * stride;
      joint.position
        .copy(knee)
        .lerp(
          vec(side * 0.145, 0.37 + lift * 0.12, -0.1 - sweep * 0.16),
          walking,
        );
      const heel = ankle
        .clone()
        .lerp(
          vec(side * 0.14, 0.11 + 0.16 * lift - 0.1 * sweep, -0.29 * sweep),
          walking,
        );
      thigh(leg, joint.position);
      shin(joint.position, heel);
      foot.position.copy(heel).add(vec(0, 0.02, -0.05));
      foot.rotation.x = (1 - walking) * 0.34 + walking * sweep * 0.35;
    });
    const rig = pilotControls(side);
    const { ring, shoulder } = rig;
    risers(body, rig, side, fabric, belt);
    const hand = glove(body, side, fabric, belt, rig.knotInGlove);
    hand.scale.setScalar(rig.gloveScale);
    const upperArm = tube(body, fabric.jacket, pilotLimb("upperArm", side));
    const elbowJoint = pad(body, fabric.jacket, 0, 0, 0, 0.071, 0.068, 0.074);
    const forearm = tube(body, fabric.jacket, pilotLimb("forearm", side));
    const cuff = tube(body, fabric.jacketTrim, pilotCuff(side));
    const cuffBase = vec(0, 0, 0);
    const cuffEnd = vec(0, 0, 0);
    const control = tube(body, cords[1], 0.0038);
    tube(body, cords[1], 0.0032)(rig.guide, rig.brakeLead);
    const leader = tube(scene, cords[1], 0.0032, true);
    const brakeTabs = [0.21875, 0.4375, 0.65625].map((rib) => ({
      node: foil(side * rib, Math.PI),
      anchor: vec(0, 0, 0),
      branch: tube(scene, cords[1], 0.0025, true),
    }));
    const brakeFrom = vec(0, 0, 0);
    const brakeFork = vec(0, 0, 0);
    lines.push((s) => {
      brakeFrom.copy(rig.brakeLead).applyMatrix4(body.matrixWorld);
      brakeFork.set(0, 0, 0);
      for (const { node, anchor } of brakeTabs) {
        anchor.copy(point(node, s)).applyMatrix4(canopy.matrixWorld);
        brakeFork.add(anchor);
      }
      brakeFork.multiplyScalar(1 / brakeTabs.length).lerp(brakeFrom, 0.38);
      const slack = Math.max(0, 1 - s.tension / 0.32);
      brakeFork.y -= 0.32 * slack;
      leader(brakeFrom, brakeFork, 0.24 * slack);
      for (const { anchor, branch } of brakeTabs)
        branch(brakeFork, anchor, 0.09 * slack);
    });
    limbs.push((s: Frame) => {
      const brake = side === 1 ? s.controls.right : s.controls.left;
      const pull = s.launch ? (s.controls.risers ?? 0) : 0;
      const { knot, hand: palm, grip, elbow, wrist } = rig.pose(brake, pull);
      hand.position.copy(palm);
      hand.quaternion.copy(grip);
      upperArm(shoulder, elbow);
      elbowJoint.position.copy(elbow);
      forearm(elbow, wrist);
      cuff(
        cuffBase.lerpVectors(elbow, wrist, 0.83),
        cuffEnd.lerpVectors(elbow, wrist, 1.025),
      );
      control(knot, rig.guide);
    });
    // Two neighbouring rib tabs share a lower suspension line. Compute the
    // fork in world space so the loaded and folded sides can move separately.
    for (let i = 1; i < cellCount / 2; i += 4) {
      for (const [row, turn] of lineRows.entries()) {
        const tabs = [i, i + 2].map((rib) =>
          foil((side * 2 * rib) / cellCount, turn * 2 * Math.PI),
        );
        const cord = cords[((i - 1) / 4 + row) % 3];
        const stem = tube(scene, cord, 0.0043, true);
        const first = tube(scene, cord, 0.0033, true);
        const second = tube(scene, cord, 0.0033, true);
        const from = vec(0, 0, 0),
          a = from.clone(),
          b = from.clone(),
          fork = from.clone();
        lines.push((s) => {
          from.copy(ring).applyMatrix4(body.matrixWorld);
          a.copy(point(tabs[0], s)).applyMatrix4(canopy.matrixWorld);
          b.copy(point(tabs[1], s)).applyMatrix4(canopy.matrixWorld);
          const slack = Math.max(0, 1 - s.tension / 0.32);
          fork.lerpVectors(a, b, 0.5).lerp(from, 0.315 + 0.022 * row);
          fork.y -= 0.32 * slack;
          stem(from, fork, 0.24 * slack);
          first(fork, a, 0.09 * slack);
          second(fork, b, 0.09 * slack);
        });
      }
    }
  }
  // Only solid parts of the harness and wing take part in the local shadow map.
  for (const root of [body, canopy]) {
    root.traverse((part) => {
      if (part instanceof T.Mesh && !part.material.transparent) {
        part.castShadow = true;
        part.receiveShadow = true;
      }
    });
  }
  return (s: Frame, first: boolean, nav?: Navigation) => {
    body.position.copy(xyz(s.p));
    body.quaternion.copy(harness(s));
    canopy.position.copy(xyz(s.wing));
    canopy.quaternion.copy(attitude(s));
    if (s.launch) inverse.copy(canopy.quaternion).invert();
    const scale = scaleWing(s.fill);
    canopy.scale.set(scale.x, scale.y, scale.z);
    head.visible = !first;
    const mesh = updateWing(s);
    display(s, nav);
    limbs.forEach((update) => update(s));
    body.updateWorldMatrix(true, false);
    canopy.updateWorldMatrix(true, false);
    lines.forEach((update) => update(s));
    return mesh;
  };
}
