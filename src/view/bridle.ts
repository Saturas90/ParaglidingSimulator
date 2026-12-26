import * as T from "three";
import type { Terrain } from "../sim/area";
import type { Frame } from "../sim/session";
import { clothTension } from "./canopy-cloth";
import { profile } from "../sim/canopy";

type Anchor = (u: number, turn: number, out: T.Vector3) => T.Vector3;
const up = new T.Vector3(0, 1, 0);

// The real line ends at an attachment on the moving, rendered skin. Use
// the same world-space junction for all branches, including the brake fan.
export function bridle(
  scene: T.Scene,
  material: T.Material,
  stations: number[],
  turn: number,
  forkRatio: number,
  anchor: Anchor,
  world?: Terrain,
) {
  const brake = turn === 0.5;
  const stem = cord(scene, material, brake ? 0.0032 : 0.0043);
  const tabs = stations.map((u) => ({
    u,
    end: new T.Vector3(),
    branch: cord(scene, material, brake ? 0.0025 : 0.0033),
  }));
  const fork = new T.Vector3();
  const bow = new T.Vector3();
  const side = stations[0] < 0 ? "left" : "right";
  const outer = Math.max(...stations.map(Math.abs));
  const split = 1 - forkRatio;
  return (s: Frame, from: T.Vector3, canopy: T.Matrix4) => {
    fork.set(0, 0, 0);
    for (const { u, end } of tabs) {
      anchor(u, turn, end).applyMatrix4(canopy);
      fork.add(end);
    }
    fork.multiplyScalar(1 / tabs.length).lerp(from, forkRatio);

    // Loss of support starts outboard. Only the unloaded half relaxes
    // while the other fan can still carry the pilot. A released brake
    // regains slack as its trailing edge rises.
    const filled = s.inflation[side] * s.fill;
    const fold = (1 - filled) * T.MathUtils.smoothstep(outer, 0.15, 0.9);
    const release = brake
      ? 0.24 * Math.max(0, s.canopy[side] - s.controls[side])
      : 0;
    // The front rows come under tension first as the nose rises.
    const inflation = s.launch ? filled * (1 - s.launch.drape) : 0;
    const support = Math.max(
      T.MathUtils.smoothstep(clothTension(s), 0.04, 0.58),
      T.MathUtils.smoothstep(inflation, 0.06, 0.85) *
        (brake ? 0.38 : turn * 0.89),
    );
    const loose = 1 - support * (1 - fold) * (1 - release);
    const air = T.MathUtils.clamp(s.speed / profile.trim, 0, 1.4);
    const drag = 0.32 * loose * air * (1 - (s.launch?.drape ?? 0));
    const settled = T.MathUtils.smoothstep(s.wingContact?.age ?? 0, 0, 0.57);
    bow.set(
      -Math.sin(s.heading) * drag,
      -(0.5 + 0.39 * settled) * loose,
      Math.cos(s.heading) * drag,
    );

    // Subdivide one parabolic bow at the fork. The remaining excursion
    // on each subinterval scales with its squared fraction of the line.
    fork.addScaledVector(bow, 4 * split * forkRatio);
    const ground =
      s.launch || s.wingContact || s.travel.contact ? world : undefined;
    if (ground)
      fork.y = Math.max(fork.y, ground.surface(fork.x, -fork.z).height + 0.027);
    stem(from, fork, bow, split * split, ground);
    for (const { end, branch } of tabs)
      branch(fork, end, bow, forkRatio * forkRatio, ground);
  };
}

function cord(scene: T.Scene, material: T.Material, radius: number) {
  const geometry = new T.CylinderGeometry(radius * 0.87, radius, 1, 10, 8);
  const line = new T.Mesh(geometry, material);
  scene.add(line);
  const points = geometry.getAttribute("position") as T.BufferAttribute;
  points.setUsage(T.DynamicDrawUsage);
  const straight = points.clone();
  const axis = new T.Vector3();
  const bend = new T.Vector3();
  const inverse = new T.Quaternion();
  const centre = new T.Vector3(),
    localUp = new T.Vector3(),
    lateral = new T.Vector3();
  let bent = false;
  return (
    a: T.Vector3,
    b: T.Vector3,
    bow: T.Vector3,
    scale: number,
    ground?: Terrain,
  ) => {
    line.position.lerpVectors(a, b, 0.5);
    line.scale.y = a.distanceTo(b);
    line.quaternion.setFromUnitVectors(up, axis.subVectors(b, a).normalize());
    if (!bent && !bow.lengthSq() && !ground) return;
    bend.copy(bow).applyQuaternion(inverse.copy(line.quaternion).invert());
    // The cylinder is stretched along its local y axis. Convert any
    // terrain correction back through that scale, once per cross-section.
    if (ground) {
      localUp.copy(up).applyQuaternion(inverse);
      localUp.y /= Math.max(line.scale.y, 1e-6);
      lateral.copy(bow).addScaledVector(axis, -axis.dot(bow));
    }
    let previous = NaN,
      lift = 0;
    // Drop the axial component so a nearly vertical line cannot double back.
    for (let i = 0; i < points.count; i++) {
      const y = straight.getY(i);
      const arc = scale * (1 - 4 * y ** 2);
      if (ground && y !== previous) {
        previous = y;
        centre.lerpVectors(a, b, y + 0.5).addScaledVector(lateral, arc);
        lift = arc
          ? Math.max(
              0,
              ground.surface(centre.x, -centre.z).height + 0.027 - centre.y,
            )
          : 0;
      }
      points.setXYZ(
        i,
        straight.getX(i) + arc * bend.x + lift * localUp.x,
        y + lift * localUp.y,
        straight.getZ(i) + arc * bend.z + lift * localUp.z,
      );
    }
    points.needsUpdate = true;
    geometry.computeBoundingSphere();
    bent = !!ground || bow.lengthSq() > 0;
  };
}
