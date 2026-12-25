import { attitude, harness } from "./pose";
import * as T from "three";
import { foil, deform, scaleWing } from "../sim/canopy";
import type { Frame } from "../sim/session";
import type { Terrain } from "../sim/area";
import type { Navigation } from "./navigation";
import { xyz } from "./landscape";
import {
  canopyCloth,
  cellCount,
  lineRows,
  brakeStations,
} from "./canopy-cloth";
import { fittedHarness, loadStraps, risers } from "./harness";
import { wingSurface, type MaterialPoint } from "./wing-surface";
import { pilotControls } from "./pilot-controls";
import {
  boot,
  fabrics,
  glove,
  instrument,
  pad,
  part,
  pilotBody,
  pilotLimb,
  pilotKnee,
  pilotCuff,
  vec,
} from "./gear";
import { suspensionCords, webbing } from "./harness-materials";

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
export function glider(scene: T.Scene, world: Terrain) {
  const body = new T.Group(),
    canopy = new T.Group();
  scene.add(body, canopy);
  const inverse = new T.Quaternion();
  const local = new T.Vector3();
  const point: MaterialPoint = (node, s, lift = 0) => {
    const key = node.u < 0 ? "left" : "right";
    const p = deform(
      node,
      s.canopy[key],
      s.inflation[key],
      s.flow,
      s.launch?.drape,
    );
    local.set(p.x, p.y + lift, p.z);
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
  const cloth = canopyCloth();
  const updateWing = wingSurface(canopy, point, cloth.material);
  const display = instrument(body, fabric, world);
  const cords = suspensionCords();
  const head = new T.Group();
  body.add(head);
  pilotBody(body, head, fabric, belt);
  fittedHarness(body, head, fabric, belt);
  const limbs: ((s: Frame) => void)[] = [],
    lines: ((s: Frame) => void)[] = [];
  for (const side of [-1, 1]) {
    const leg = vec(0.129 * side, 0.59, 0),
      knee = vec(side * 0.228, 0.819 + side * 0.006, -0.51),
      ankle = vec(side * 0.148, 0.589 - side * 0.008, -0.97);
    const fitStraps = loadStraps(body, side, leg, fabric, belt);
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
    foot.rotation.y = side * -0.052;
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
      fitStraps(joint.position);
      thigh(leg, joint.position);
      shin(joint.position, heel);
      foot.position.copy(heel).add(vec(0, 0.02, -0.05));
      foot.rotation.x = (1 - walking) * 0.9 + walking * sweep * 0.35;
    });
    const rig = pilotControls(side);
    const { terminals, shoulder } = rig;
    risers(body, rig, side, fabric, belt);
    const hand = glove(body, side, fabric, belt, rig.knotInGlove);
    hand.scale.setScalar(rig.gloveScale);
    const upperArm = tube(
      body,
      fabric.jacketPanels,
      pilotLimb("upperArm", side),
    );
    const elbowJoint = pad(body, fabric.jacket, 0, 0, 0, 0.071, 0.068, 0.074);
    const forearm = tube(body, fabric.jacketPanels, pilotLimb("forearm", side));
    const cuff = tube(body, fabric.cuff, pilotCuff(side));
    const cuffBase = vec(0, 0, 0);
    const cuffEnd = vec(0, 0, 0);
    const control = tube(body, cords[1], 0.0038);
    tube(body, cords[1], 0.0032)(rig.guide, rig.brakeLead);
    const leader = tube(scene, cords[1], 0.0032, true);
    const brakeTabs = brakeStations.map((rib) => ({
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
        const bundle = ((i - 1) / 4 + row) % 3;
        const cord = cords[bundle];
        const stem = tube(scene, cord, 0.0043, true);
        const first = tube(scene, cord, 0.0033, true);
        const second = tube(scene, cord, 0.0033, true);
        const from = vec(0, 0, 0),
          a = from.clone(),
          b = from.clone(),
          fork = from.clone();
        lines.push((s) => {
          from.copy(terminals[bundle]).applyMatrix4(body.matrixWorld);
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
    cloth.update(s);
    const mesh = updateWing(s);
    display(s, nav);
    limbs.forEach((update) => update(s));
    body.updateWorldMatrix(true, false);
    canopy.updateWorldMatrix(true, false);
    lines.forEach((update) => update(s));
    return mesh;
  };
}
