import * as T from "three";

type Section = readonly [height: number, width: number, depth: number];
type Surface = (angle: number, length: number) => number;
const segments = (shade?: Surface) => (shade ? 48 : 32);

// Horizontal elliptical sections describe the garment's silhouette. Small
// radial displacements form creases while leaving the attachment ends intact.
export function softForm(
  profile: readonly Section[],
  surface?: Surface,
  foldOffset?: (length: number) => number,
  shade?: Surface,
) {
  const around = segments(shade);
  const along = around;
  const curve = new T.CatmullRomCurve3(
    profile.map(
      ([height, width, depth]) => new T.Vector3(width, height, depth),
    ),
    false,
    "catmullrom",
    0.42,
  );
  const shape = new T.Vector3();
  const vertices = [];
  const uv = [];
  const indices = [];
  const colors = [];
  for (let i = 0; i <= along; i++) {
    const length = i / along;
    curve.getPoint(length, shape);
    for (let j = 0; j <= around; j++) {
      const angle = (2 * Math.PI * j) / around;
      const fold = surface?.(angle, length) ?? 0;
      vertices.push(
        (shape.x + fold) * Math.sin(angle),
        shape.y,
        (shape.z + fold) * Math.cos(angle) + (foldOffset?.(length) ?? 0),
      );
      uv.push(j / around, length);
      if (shade) {
        const tint = shade(angle, length);
        colors.push(tint, tint, tint);
      }
      if (i < along && j < around) {
        const index = i * (around + 1) + j;
        const next = index + around + 1;
        indices.push(index, index + 1, next, next, index + 1, next + 1);
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  if (shade)
    geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  smoothSeam(geometry, around);
  return geometry;
}

function smoothSeam(geometry: T.BufferGeometry, around: number) {
  geometry.computeVertexNormals();
  // Both seam vertices occupy the same point but have separate UVs.
  const normals = geometry.getAttribute("normal");
  const smooth = new T.Vector3();
  const neighbor = new T.Vector3();
  for (let begin = 0; begin < normals.count; begin += around + 1) {
    const end = begin + around;
    smooth
      .fromBufferAttribute(normals, begin)
      .add(neighbor.fromBufferAttribute(normals, end))
      .normalize();
    normals.setXYZ(begin, smooth.x, smooth.y, smooth.z);
    normals.setXYZ(end, smooth.x, smooth.y, smooth.z);
  }
}

const garment = {
  thigh: {
    profile: [
      [-0.5, 0.113, 0.101],
      [-0.34, 0.116, 0.112],
      [-0.12, 0.11, 0.109],
      [0.18, 0.11, 0.11],
      [0.39, 0.107, 0.102],
      [0.5, 0.092, 0.092],
    ],
    folds: [
      [0.23, 0.007, 0.11, 0.08],
      [0.64, 0.009, 0.09, -0.1],
      [0.84, 0.012, 0.073, 0.08],
    ],
  },
  shin: {
    profile: [
      [-0.5, 0.095, 0.095],
      [-0.3, 0.097, 0.091],
      [-0.07, 0.088, 0.09],
      [0.23, 0.075, 0.08],
      [0.39, 0.073, 0.069],
      [0.5, 0.063, 0.064],
    ],
    folds: [
      [0.18, 0.009, 0.075, 0.13],
      [0.55, 0.006, 0.12, -0.1],
      [0.84, 0.014, 0.066, 0.09],
      [0.94, 0.008, 0.042, -0.05],
    ],
  },
  upperArm: {
    profile: [
      [-0.56, 0, 0],
      [-0.5, 0.065, 0.067],
      [-0.32, 0.096, 0.092],
      [-0.06, 0.088, 0.083],
      [0.15, 0.08, 0.079],
      [0.39, 0.075, 0.075],
      [0.5, 0.064, 0.068],
    ],
    folds: [
      [0.35, 0.012, 0.095, 0.13],
      [0.66, 0.01, 0.11, -0.12],
      [0.84, 0.014, 0.065, 0.06],
    ],
  },
  forearm: {
    profile: [
      [-0.5, 0.068, 0.07],
      [-0.28, 0.079, 0.082],
      [-0.03, 0.078, 0.075],
      [0.2, 0.071, 0.068],
      [0.29, 0.065, 0.062],
      [0.38, 0.052, 0.051],
      [0.5, 0.044, 0.045],
    ],
    folds: [
      [0.19, 0.011, 0.075, 0.1],
      [0.36, 0.012, 0.084, -0.12],
      [0.58, 0.007, 0.12, -0.1],
      [0.67, 0.011, 0.055, 0.052],
      [0.77, 0.007, 0.042, -0.036],
    ],
  },
} satisfies Record<
  string,
  {
    profile: readonly Section[];
    folds: readonly (readonly [
      center: number,
      depth: number,
      width: number,
      skew: number,
    ])[];
  }
>;

export function crease(distance: number, width: number) {
  return Math.exp(-((distance / width) ** 2));
}

export function bentPadding(
  path: T.Vector3[],
  profile: readonly Section[],
  shade?: Surface,
  surface?: Surface,
  lateral = new T.Vector3(1, 0, 0),
) {
  const curve = new T.CatmullRomCurve3(path);
  const geometry = softForm(profile, surface, undefined, shade);
  const point = new T.Vector3();
  const tangent = new T.Vector3();
  const across = new T.Vector3();
  const normal = new T.Vector3();
  const vertex = new T.Vector3();
  const positions = geometry.getAttribute("position");
  const around = segments(shade);
  for (let row = 0; row < positions.count; row += around + 1) {
    const t = T.MathUtils.clamp(positions.getY(row), 0, 1);
    curve.getPoint(t, point);
    curve.getTangent(t, tangent);
    normal.crossVectors(lateral, tangent).normalize();
    across.crossVectors(tangent, normal);
    for (let i = row; i <= row + around; i++) {
      vertex
        .copy(point)
        .addScaledVector(across, positions.getX(i))
        .addScaledVector(normal, positions.getZ(i));
      positions.setXYZ(i, vertex.x, vertex.y, vertex.z);
    }
  }
  smoothSeam(geometry, around);
  return geometry;
}

export function pilotLimb(kind: keyof typeof garment, side: number) {
  const { profile, folds } = garment[kind];
  const seam = (angle: number, length: number) =>
    Math.sin(angle - side * (0.73 + 0.37 * Math.sin(2.8 * length)));
  const pocket = (angle: number, length: number) => {
    if (kind !== "thigh") return 0;
    const opening = Math.max(0, 1 - ((length - 0.39) / 0.24) ** 8);
    return (
      opening *
      crease(1 - Math.cos(angle - side * (0.55 + 0.35 * length)), 0.007)
    );
  };
  return softForm(
    profile,
    (angle, length) => {
      let displacement = 0.003 * Math.cos(3 * angle + side * length * 2);
      for (const [center, depth, width, skew] of folds) {
        const turn = angle + side * (center * 3 - 1.15);
        const distance =
          length - center - skew * Math.sin(turn) - 0.035 * Math.sin(2 * turn);
        // A broad roll of loose fabric with a tight crease immediately below.
        displacement +=
          depth *
          (0.57 + 0.43 * Math.cos(turn)) *
          (crease(distance, width) -
            0.82 * crease(distance + width * 0.91, width * 0.54));
      }
      return (
        Math.sin(Math.PI * length) *
          (displacement + 0.0026 * crease(seam(angle, length), 0.063)) +
        0.0024 * pocket(angle, length)
      );
    },
    undefined,
    (angle, length) => {
      const line = seam(angle, length);
      const stitches = 0.5 + 0.5 * Math.cos(length * 117);
      return (
        0.97 -
        0.15 * crease(line, 0.057) +
        0.13 * stitches * crease(Math.abs(line) - 0.093, 0.04) -
        0.04 * Math.cos(angle * 2 - 3 * length) -
        (0.52 - 0.16 * stitches) * pocket(angle, length)
      );
    },
  );
}

export function pilotCuff(side: number) {
  return softForm(
    [
      [-0.5, 0.065, 0.063],
      [-0.37, 0.066, 0.064],
      [-0.09, 0.064, 0.062],
      [0.18, 0.06, 0.06],
      [0.35, 0.058, 0.057],
      [0.47, 0.057, 0.056],
      [0.5, 0.047, 0.046],
    ],
    (angle, length) =>
      0.002 * Math.cos(8 * length + 2 * Math.cos(angle + side)) +
      0.0027 * crease(length - 0.82, 0.046),
    undefined,
    (angle, length) =>
      0.99 -
      0.19 * crease(length - 0.82, 0.035) +
      0.07 * crease(length - 0.77, 0.032) +
      0.02 * Math.cos(angle),
  );
}

// A hook-and-loop tab bent around a sleeve or wrist. Its rim dips below the
// cloth, which leaves a crisp outline instead of a tint between vertices.
export function closureTab(
  radius: number,
  middle: number,
  halfAngle: number,
  low: number,
  high: number,
  slant = 0,
) {
  const across = 20,
    along = 8;
  const vertices = [],
    uv = [],
    indices = [];
  for (let i = 0; i <= along; i++)
    for (let j = 0; j <= across; j++) {
      const u = j / across,
        v = i / along;
      const angle = middle + (2 * u - 1) * halfAngle;
      const rim = i === 0 || j === 0 || i === along || j === across;
      const r = radius + (rim ? -0.004 : 0.0035);
      vertices.push(
        r * Math.sin(angle),
        low + (high - low) * v + slant * (2 * u - 1),
        r * Math.cos(angle),
      );
      uv.push(u, v * 0.4);
      if (i < along && j < across) {
        const k = i * (across + 1) + j,
          next = k + across + 1;
        indices.push(k, k + 1, next, next, k + 1, next + 1);
      }
    }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function pilotKnee(side: number) {
  return softForm(
    [
      [-0.112, 0, 0],
      [-0.082, 0.073, 0.067],
      [-0.043, 0.098, 0.094],
      [0.017, 0.108, 0.108],
      [0.069, 0.093, 0.089],
      [0.103, 0.054, 0.053],
      [0.118, 0, 0],
    ],
    (angle, length) =>
      0.009 *
      Math.sin(Math.PI * length) *
      (0.47 * Math.sin(length * 15 + 2 * Math.cos(angle + side)) +
        0.36 * Math.cos(angle * 3 - side * length * 5) +
        0.37 * crease(length - 0.57 - 0.15 * Math.cos(angle), 0.05)),
    (length) => -0.009 * Math.sin(Math.PI * length),
    (angle, length) =>
      0.94 - 0.18 * crease(length - 0.57 - 0.15 * Math.cos(angle), 0.036),
  );
}
