import { attitude, harness } from "./pose";
import { bridle } from "./bridle";
import * as T from "three";
import { deform, scaleWing } from "../sim/canopy";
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
import { pilotMotion } from "./pilot-motion";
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
) {
  const geometry =
    typeof section === "number"
      ? new T.CylinderGeometry(section * 0.87, section, 1, 10, 1)
      : section;
  const obj = part(parent, geometry, material);
  const axis = new T.Vector3();
  return (a: T.Vector3, b: T.Vector3) => {
    obj.position.lerpVectors(a, b, 0.5);
    obj.scale.y = a.distanceTo(b);
    obj.quaternion.setFromUnitVectors(up, axis.subVectors(b, a).normalize());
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
  const torso = new T.Group(),
    pelvis = new T.Group(),
    head = new T.Group(),
    seat = new T.Group();
  body.add(torso, pelvis, seat);
  torso.add(head);
  const cushion = pilotBody(body, head, torso, pelvis, fabric, belt);
  const fitHarness = fittedHarness(body, torso, seat, fabric, belt);
  const motion = pilotMotion();
  let pose: ReturnType<typeof motion>;
  for (const group of [torso, head, pelvis, seat])
    group.matrixAutoUpdate = false;
  const limbs: ((s: Frame) => void)[] = [
      (s) => {
        pose = motion(s);
        body.position.y += pose.rise;
        // The soft bucket folds behind the thighs as the seat unloads.
        cushion.scale.z = 1 - 0.44 * pose.upright;
        cushion.position.z = 0.035 * pose.upright;
        for (const [group, matrix] of [
          [torso, pose.torso],
          [head, pose.head],
          [pelvis, pose.seat],
          [seat, pose.pan],
        ] as const) {
          group.matrix.copy(matrix);
          group.matrixWorldNeedsUpdate = true;
        }
        fitHarness(pose.torso, pose.pan, !torso.visible);
      },
    ],
    lines: ((s: Frame) => void)[] = [];
  for (const side of [-1, 1]) {
    const fitStraps = loadStraps(
      body,
      side,
      vec(0.129 * side, 0.59, 0),
      fabric,
      belt,
    );
    // The thighs rotate out of the padded bucket as the pilot stands.
    pad(pelvis, fabric.pants, side * 0.129, 0.59, 0, 0.117, 0.132, 0.115);
    const joint = part(body, pilotKnee(side), fabric.knee);
    const thigh = tube(body, fabric.pants, pilotLimb("thigh", side));
    const shin = tube(body, fabric.pants, pilotLimb("shin", side));
    const foot = boot(body, fabric);
    const restAxis = vec(side * 0.019, -side * 0.008, -0.97).normalize();
    const ankleAxis = vec(0, 0, 0);
    limbs.push(() => {
      const { hip, knee, ankle, footPitch, footYaw } =
        side < 0 ? pose.left : pose.right;
      fitStraps(knee, hip);
      joint.position.copy(knee);
      joint.quaternion.setFromUnitVectors(
        restAxis,
        ankleAxis.subVectors(ankle, hip).normalize(),
      );
      thigh(hip, knee);
      shin(knee, ankle);
      foot.rotation.set(footPitch, footYaw, 0, "YXZ");
      foot.position
        .set(0, -0.055, -0.019)
        .applyQuaternion(foot.quaternion)
        .add(ankle);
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
    const shoulderPoint = vec(0, 0, 0);
    const control = tube(body, cords[1], 0.0038);
    tube(body, cords[1], 0.0032)(rig.guide, rig.brakeLead);
    const suspend = (
      start: T.Vector3,
      cord: T.Material,
      tabs: number[],
      turn: number,
      ratio: number,
    ) => {
      const from = new T.Vector3();
      const update = bridle(scene, cord, tabs, turn, ratio, updateWing.anchor);
      lines.push((s) => {
        from.copy(start).applyMatrix4(body.matrixWorld);
        update(s, from, canopy.matrixWorld);
      });
    };
    suspend(
      rig.brakeLead,
      cords[1],
      brakeStations.map((rib) => side * rib),
      0.5,
      0.38,
    );
    limbs.push((s: Frame) => {
      const brake = side === 1 ? s.controls.right : s.controls.left;
      const pull = s.launch ? (s.controls.risers ?? 0) : 0;
      shoulderPoint.copy(shoulder).applyMatrix4(pose.torso);
      const arm = rig.pose(brake, pull, shoulderPoint);
      const { knot, hand: palm, grip, elbow, wrist } = arm;
      hand.position.copy(palm);
      hand.quaternion.copy(grip);
      upperArm(shoulderPoint, elbow);
      elbowJoint.position.copy(elbow);
      forearm(elbow, wrist);
      cuff(
        cuffBase.lerpVectors(elbow, wrist, 0.83),
        cuffEnd.lerpVectors(elbow, wrist, 1.025),
      );
      control(knot, rig.guide);
    });
    for (let i = 1; i < cellCount / 2; i += 4) {
      const tabs = [i, i + 2].map((rib) => (side * 2 * rib) / cellCount);
      for (const [row, turn] of lineRows.entries()) {
        const bundle = ((i - 1) / 4 + row) % 3;
        suspend(
          terminals[bundle],
          cords[bundle],
          tabs,
          turn,
          0.315 + 0.022 * row,
        );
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
    torso.visible = !first;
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
