import * as T from "three";
import { foil, sections, slices } from "../sim/canopy";
import type { Frame } from "../sim/session";
import { cellCount, clothTension, lineRows } from "./canopy-cloth";
import type { Terrain } from "../sim/area";
import { launchFabric } from "./launch-fabric";
import { landingFabric } from "./landing-fabric";
import { wingMotion } from "./wing-motion";

export type MaterialPoint = (
  node: ReturnType<typeof foil>,
  s: Frame,
) => T.Vector3;
const skinSlices = slices * 2;
const stride = skinSlices + 1;
function innerRibs(parent: T.Group, skin: T.BufferAttribute) {
  const chords = skinSlices / 2 + 1;
  const pairs: [upper: number, lower: number][] = [];
  const indices = [];
  const colors = [];
  const lipLight = new T.Color(0x863a17);
  const innerShade = new T.Color(0x3a170d);
  const ribColor = new T.Color();
  for (let rib = 1; rib < cellCount; rib++) {
    const row = (rib * sections * (skinSlices + 1)) / cellCount;
    for (let chord = 0; chord < chords; chord++) {
      const start = pairs.length * 2;
      pairs.push([row + chord, row + skinSlices - chord]);
      ribColor
        .copy(lipLight)
        .lerp(innerShade, T.MathUtils.smoothstep(chord, 0, 6));
      colors.push(
        ribColor.r,
        ribColor.g,
        ribColor.b,
        ribColor.r,
        ribColor.g,
        ribColor.b,
      );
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
  geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  // The divider is visible only through the inlet, in the shadow of its lip.
  const fabric = new T.MeshBasicMaterial({
    vertexColors: true,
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

export function wingSurface(
  group: T.Group,
  point: MaterialPoint,
  material: T.Material,
  world?: Terrain,
) {
  const positions = [],
    cloth: { freeSkin: number; aft: number; fore: number; cellLift: number }[] =
      [],
    indices = [],
    uv = [],
    nodes: ReturnType<typeof foil>[] = [];
  for (let i = 0; i <= sections; i++) {
    const u = (2 * i) / sections - 1;
    for (let j = 0; j <= skinSlices; j++) {
      const t = (2 * Math.PI * j) / skinSlices,
        idx = positions.length / 3;
      const node = foil(u, t);
      positions.push(node.x, node.y, node.z);
      // Round off the deep valleys of the simulated skin between the nose
      // and the trailing hem. Fade the correction around suspension tabs.
      const chord = Math.sin(t);
      const span = (i * cellCount) / sections;
      const bay = Math.sin(Math.PI * span) ** 2;
      const tabSpan = Math.abs(span - (2 * Math.floor(span / 2) + 1));
      const tabChord = Math.min(
        ...lineRows.map((row) => Math.abs(j / skinSlices - row)),
      );
      const freeSkin = T.MathUtils.smoothstep(
        Math.hypot(tabSpan * 0.5, tabChord * 18),
        0,
        0.65,
      );
      cloth.push({
        freeSkin,
        aft: T.MathUtils.smoothstep(1 - node.nose, 0.38, 1),
        fore: T.MathUtils.smoothstep(node.nose, 0.38, 1),
        cellLift:
          (0.092 - 0.054 * bay) *
          chord *
          Math.abs(chord) *
          freeSkin *
          (1 - 0.48 * u ** 4),
      });
      nodes.push(node);
      uv.push(i / sections, 1 - j / skinSlices);
      if (i < sections && j < skinSlices)
        indices.push(
          idx,
          idx + 1,
          idx + stride,
          idx + 1,
          idx + stride + 1,
          idx + stride,
        );
    }
  }
  // Duplicate the outer ribs to give the sewn end panels their own normals.
  // Match each ear's cloth, away from the intake and trailing hem.
  for (const side of [-1, 1]) {
    const first = positions.length / 3;
    const edge = side === -1 ? 0 : sections * stride;
    for (let j = 0; j < skinSlices; j++) {
      const node = nodes[edge + j];
      positions.push(node.x, node.y, node.z);
      uv.push(
        side < 0 ? 0.01 + 0.012 * node.nose : 0.978 + 0.012 * node.nose,
        0.76 + 0.07 * Math.sin((2 * Math.PI * j) / skinSlices),
      );
    }
    // Sew across the local thickness. A fan from the nose would bridge
    // whole folds when an ear crumples and expose the inside of the cap.
    const sew = (a: number, b: number, c: number) => {
      if (side > 0) indices.push(first + a, first + b, first + c);
      else indices.push(first + a, first + c, first + b);
    };
    for (let j = 0; j < skinSlices / 2; j++) {
      const next = j + 1,
        lower = skinSlices - next;
      if (next !== lower) sew(j, next, lower);
      if (j) sew(j, lower, skinSlices - j);
    }
  }
  const geo = new T.BufferGeometry();
  const attr = new T.Float32BufferAttribute(positions, 3).setUsage(
    T.DynamicDrawUsage,
  );
  geo.setAttribute("position", attr);
  geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  const obj = new T.Mesh(geo, material);
  // In free flight, small flutter and brake folds must not drive the camera.
  // At ground level the footprint can be much wider than the collision skin.
  const fitGeometry = new T.BufferGeometry();
  const fitStride = slices + 1;
  const fitPoints = new T.BufferAttribute(
    new Float32Array(((sections + 1) * fitStride + 2 * slices) * 3),
    3,
  );
  fitGeometry.setAttribute("position", fitPoints);
  const fit = new T.Mesh(fitGeometry, material);
  fit.visible = false;
  group.add(obj, fit);
  const updateRibs = innerRibs(group, attr);
  const noseNormal = new T.Vector3(),
    otherSide = new T.Vector3();

  // Sewn tabs lie on the skin grid. Read the actual Float32 vertex the GPU draws.
  function anchor(u: number, turn: number, out: T.Vector3) {
    const span = T.MathUtils.clamp((u + 1) * 0.5, 0, 1) * sections;
    const chord = T.MathUtils.clamp(turn, 0, 1) * skinSlices;
    return out.fromBufferAttribute(
      attr,
      Math.round(span) * stride + Math.round(chord),
    );
  }

  const vertex = new T.Vector3(),
    flat = new T.Vector3(),
    inverse = new T.Quaternion(),
    level = new T.Quaternion();
  const up = new T.Vector3(0, 1, 0);
  let last = "";
  function update(s: Frame) {
    const tension = clothTension(s);
    const motion = wingMotion(s, tension);
    const { left, right } = s.canopy,
      pressure = (fill: number, brake: number) =>
        T.MathUtils.smoothstep(
          fill * (1 - (s.launch?.drape ?? 0)),
          0.45,
          0.98,
        ) *
        T.MathUtils.smoothstep(tension, 0.14, 0.65) *
        (1 - 0.45 * brake) *
        (1 - Math.max(s.flow.frontal, s.flow.separation)),
      leftPressure = pressure(s.inflation.left, left),
      rightPressure = pressure(s.inflation.right, right),
      key = [
        left,
        right,
        s.inflation.left,
        s.inflation.right,
        s.flow.frontal,
        s.flow.separation,
        s.flow.parachutal,
        s.flow.spin,
        leftPressure,
        rightPressure,
        s.launch?.drape,
        ...motion.key,
      ].join(" ");
    const fabric = s.launch
      ? launchFabric(s)
      : s.wingContact || s.travel.contact
        ? landingFabric(s)
        : null;
    if (!fabric && last === key) return fit;
    // Grounding depends on attitude, location and time since impact.
    last = fabric ? "" : key;
    const rest = T.MathUtils.smoothstep(s.wingContact?.age ?? 0, 0, 0.8);
    const laidOut = T.MathUtils.smoothstep(s.launch?.drape ?? 0, 0.84, 1);
    const over =
      1 - 2 * T.MathUtils.smoothstep(s.launch?.drape ?? 0, 0.47, 0.71);
    if (fabric) {
      inverse.copy(group.quaternion).invert();
      level.setFromAxisAngle(up, -s.heading - s.suspension.twist);
    }
    const softened = { ...s, canopy: { ...s.canopy } };
    for (let row = 0; row <= sections; row++) {
      const start = row * stride;
      const { u } = nodes[start];
      const { brakeAtCenter, curl, bend, twist, trailing, leading } =
        motion.row(row);
      const side = u < 0 ? "left" : "right";
      softened.canopy[side] = brakeAtCenter;
      const display = brakeAtCenter === s.canopy[side] ? s : softened;
      const pressure = T.MathUtils.lerp(
        leftPressure,
        rightPressure,
        T.MathUtils.smoothstep(u, -0.11, 0.11),
      );
      for (let j = 0; j <= skinSlices; j++) {
        const i = start + j;
        const node = nodes[i];
        const { aft, fore, freeSkin, cellLift } = cloth[i];
        const lift = cellLift * pressure;
        const framing = j % 2 === 0;
        if (j === skinSlices) {
          attr.setXYZ(i, attr.getX(start), attr.getY(start), attr.getZ(start));
          const first = row * fitStride;
          fitPoints.setXYZ(
            first + slices,
            fitPoints.getX(first),
            fitPoints.getY(first),
            fitPoints.getZ(first),
          );
          continue;
        }
        let p = point(node, framing && !fabric ? s : display);
        if (framing && !fabric) {
          fitPoints.setXYZ(row * fitStride + j / 2, p.x, p.y, p.z);
          if (display !== s) p = point(node, display);
        }
        const rise =
          bend +
          twist * (0.58 - node.nose) -
          curl * aft +
          (trailing * aft + leading * fore) * freeSkin;
        vertex.set(
          p.x,
          p.y + lift + rise,
          p.z - 0.44 * curl * aft + 0.09 * twist * (aft - fore),
        );
        if (fabric) {
          fabric(node, vertex);
          if (world) {
            // Let the settled shape follow the slope at each material point.
            // In particular, keep the folds as relief above the local surface.
            const relief = vertex.y;
            if (rest) flat.copy(vertex).applyQuaternion(level);
            vertex.applyQuaternion(group.quaternion);
            if (rest) {
              vertex.x = T.MathUtils.lerp(vertex.x, flat.x, rest);
              vertex.z = T.MathUtils.lerp(vertex.z, flat.z, rest);
            }
            vertex.add(group.position);
            const floor = world.surface(vertex.x, -vertex.z).height;
            // Do not flatten both halves of a cell onto one plane.
            const gap = Math.max(
              0,
              over * Math.sin((2 * Math.PI * j) / skinSlices),
            );
            const skinFloor = floor + 0.026 + 0.024 * gap;
            const onSlope = T.MathUtils.lerp(
              vertex.y,
              floor + 0.065 + relief,
              laidOut,
            );
            vertex.y = Math.max(
              skinFloor,
              T.MathUtils.lerp(onSlope, floor + relief, rest),
            );
            vertex.sub(group.position).applyQuaternion(inverse);
          }
          if (framing)
            fitPoints.setXYZ(
              row * fitStride + j / 2,
              vertex.x,
              vertex.y,
              vertex.z,
            );
        }
        attr.setXYZ(i, vertex.x, vertex.y, vertex.z);
      }
    }
    for (let tip = 0; tip < 2; tip++) {
      const row = tip * sections;
      for (let j = 0; j < skinSlices; j++) {
        const edge = row * stride + j;
        const i = (sections + 1) * stride + tip * skinSlices + j;
        attr.setXYZ(i, attr.getX(edge), attr.getY(edge), attr.getZ(edge));
        if (j % 2 === 0) {
          const sample = row * fitStride + j / 2;
          fitPoints.setXYZ(
            (sections + 1) * fitStride + tip * slices + j / 2,
            fitPoints.getX(sample),
            fitPoints.getY(sample),
            fitPoints.getZ(sample),
          );
        }
      }
    }
    attr.needsUpdate = true;
    geo.computeVertexNormals();
    // Both sides of the UV seam share one smooth nose normal.
    const normals = geo.getAttribute("normal");
    for (let i = 0; i <= sections; i++) {
      const first = i * stride;
      const last = first + skinSlices;
      noseNormal
        .fromBufferAttribute(normals, first)
        .add(otherSide.fromBufferAttribute(normals, last))
        .normalize();
      normals.setXYZ(first, noseNormal.x, noseNormal.y, noseNormal.z);
      normals.setXYZ(last, noseNormal.x, noseNormal.y, noseNormal.z);
    }
    geo.computeBoundingSphere();
    updateRibs();
    return fit;
  }
  return Object.assign(update, { anchor });
}
