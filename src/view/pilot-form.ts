import * as T from "three";

type Section = readonly [height: number, width: number, depth: number];
type Surface = (angle: number, length: number) => number;

// Horizontal elliptical sections describe the garment's silhouette. Small
// radial displacements form creases while leaving the attachment ends intact.
export function softForm(
  profile: readonly Section[],
  surface?: Surface,
  foldOffset?: (length: number) => number,
) {
  const around = 32;
  const along = 32;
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
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  // Both seam vertices occupy the same point but have separate UVs.
  const normals = geometry.getAttribute("normal");
  const smooth = new T.Vector3();
  const neighbor = new T.Vector3();
  for (let i = 0; i <= along; i++) {
    const begin = i * (around + 1);
    const end = begin + around;
    smooth
      .fromBufferAttribute(normals, begin)
      .add(neighbor.fromBufferAttribute(normals, end))
      .normalize();
    normals.setXYZ(begin, smooth.x, smooth.y, smooth.z);
    normals.setXYZ(end, smooth.x, smooth.y, smooth.z);
  }
  return geometry;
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
    crease: 0.011,
    gather: 0.74,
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
    crease: 0.011,
    gather: 0.77,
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
    crease: 0.008,
    gather: 0.76,
  },
  forearm: {
    profile: [
      [-0.5, 0.068, 0.07],
      [-0.28, 0.079, 0.082],
      [-0.03, 0.078, 0.075],
      [0.24, 0.074, 0.067],
      [0.38, 0.068, 0.064],
      [0.5, 0.062, 0.062],
    ],
    crease: 0.009,
    gather: 0.31,
  },
} satisfies Record<
  string,
  { profile: readonly Section[]; crease: number; gather: number }
>;

export function pilotLimb(kind: keyof typeof garment, side: number) {
  const { profile, crease, gather } = garment[kind];
  return softForm(profile, (angle, length) => {
    const envelope = Math.sin(Math.PI * length);
    const skew = 3.9 * Math.cos(angle + side * 0.8);
    const phase = length * 31 + skew + 0.93 * Math.sin(angle * 3 - length * 4);
    const folds = Math.sin(phase) - 0.32 * Math.cos(2 * phase);
    const pressure = 0.17 + 0.83 * Math.exp(-((length - gather) ** 2) / 0.037);
    // Let folds fade around the far side instead of ringing the whole sleeve.
    const foldLength = 0.59 + 0.41 * Math.cos(angle + side * 0.7);
    const line = Math.cos(2 * angle - side * 0.58 + length * 2);
    return (
      crease *
      envelope *
      (pressure * foldLength * folds +
        0.29 * line +
        0.25 * Math.cos(angle * 4 + 8 * length))
    );
  });
}

export function pilotCuff(side: number) {
  return softForm(
    [
      [-0.5, 0.057, 0.057],
      [-0.42, 0.065, 0.065],
      [-0.22, 0.065, 0.065],
      [0.07, 0.068, 0.066],
      [0.34, 0.07, 0.067],
      [0.5, 0.069, 0.066],
    ],
    (angle, length) =>
      0.003 *
      Math.sin(Math.PI * length) *
      Math.cos(8 * length + Math.cos(angle + side)),
  );
}

export function pilotKnee(side: number) {
  return softForm(
    [
      [-0.112, 0, 0],
      [-0.082, 0.076, 0.067],
      [-0.043, 0.102, 0.094],
      [0.017, 0.113, 0.117],
      [0.069, 0.09, 0.09],
      [0.103, 0.054, 0.053],
      [0.118, 0, 0],
    ],
    (angle, length) =>
      0.004 *
      Math.sin(Math.PI * length) *
      (Math.sin(length * 16 + 2 * Math.cos(angle + side)) +
        0.5 * Math.cos(angle * 4)),
    (length) => -0.009 * Math.sin(Math.PI * length),
  );
}
