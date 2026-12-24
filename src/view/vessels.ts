import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  center,
  contains,
  inside,
  waterThreshold,
  type Terrain,
} from "../sim/area";

type Route = {
  x: number;
  z: number;
  level: number;
  long: number;
  short: number;
  cosine: number;
  sine: number;
  phase: number;
  speed: number;
  size: number;
  motor: boolean;
};

const wakeAge = (motor: boolean) => (motor ? 14 : 8);
const wakeWidth = (distance: number) => 1.6 + distance * 0.32;
const wakeSegments = 24;

function vesselRoutes(world: Terrain) {
  const routes: Route[] = [];
  if (!world.area.water.length) return routes;
  const target = center(world.area.task.polygon);
  const limit = world.grids.at(-1)!;
  let seed = 3921;
  const random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;

  // The ellipse and all possible trailing foam must fit inside water cells.
  // A triangle with three wet vertices remains wet throughout.
  function navigable(route: Route) {
    const padding =
      (wakeWidth(route.speed * wakeAge(route.motor)) + 7) * route.size;
    const dx =
      Math.hypot(route.long * route.cosine, route.short * route.sine) + padding;
    const dz =
      Math.hypot(route.long * route.sine, route.short * route.cosine) + padding;
    const west = route.x - dx,
      east = route.x + dx;
    const south = -route.z - dz,
      north = -route.z + dz;
    if (!contains(limit, west, south) || !contains(limit, east, north))
      return false;
    for (const grid of world.grids) {
      const firstX = Math.max(0, Math.floor((west - grid.x) / grid.step));
      const lastX = Math.min(
        grid.nx - 1,
        Math.ceil((east - grid.x) / grid.step),
      );
      const firstY = Math.max(0, Math.floor((south - grid.y) / grid.step));
      const lastY = Math.min(
        grid.ny - 1,
        Math.ceil((north - grid.y) / grid.step),
      );
      for (let j = firstY; j <= lastY; j++) {
        const y = grid.y + j * grid.step;
        for (let i = firstX; i <= lastX; i++) {
          const x = grid.x + i * grid.step;
          const depth = route.level - grid.data[i + j * grid.nx] / 10;
          if (
            depth < waterThreshold ||
            !world.area.water.some(
              (pond) =>
                pond.level === route.level && inside(pond.polygon, x, y),
            )
          )
            return false;
          if (
            world.area.water.some(
              (pond) => pond.level > route.level && inside(pond.polygon, x, y),
            )
          )
            return false;
        }
      }
    }
    return true;
  }
  for (const [near, far, total] of [
    [85, 1000, 17],
    [1000, 3800, 31],
    [3800, 7900, 24],
  ]) {
    let count = 0;
    for (let attempt = 0; attempt < 1100 && count < total; attempt++) {
      const angle = random() * Math.PI * 2;
      const radius = near + random() * (far - near);
      const x = target.x + radius * Math.cos(angle);
      const y = target.y + radius * Math.sin(angle);
      if (!contains(limit, x, y)) continue;
      const sample = world.surface(x, y);
      if (!sample.water) continue;
      const pond = [...world.area.water]
        .filter((water) => inside(water.polygon, x, y))
        .sort((a, b) => b.level - a.level)[0];
      if (!pond) continue;
      const motor = count % 5 === 1;
      const long = motor
        ? 130 + random() * 89
        : 32 + random() * (near < 1000 ? 32 : 102);
      const bearing = 2 * Math.PI * random();
      const route: Route = {
        x,
        z: -y,
        level: pond.level,
        long,
        short: long * (0.48 + random() * 0.28),
        cosine: Math.cos(bearing),
        sine: Math.sin(bearing),
        phase: 2 * Math.PI * random(),
        speed: motor ? 10 + 3.9 * random() : 2.9 + 1.7 * random(),
        size: 0.83 + 0.4 * random(),
        motor,
      };
      if (
        routes.some(
          (boat) =>
            Math.hypot(x - boat.x, route.z - boat.z) <
            0.68 * (long + boat.long) + 28,
        )
      )
        continue;
      if (!navigable(route)) continue;
      routes.push(route);
      count++;
    }
  }
  return routes;
}

function boatGeometry(motor: boolean) {
  const pieces: T.BufferGeometry[] = [];
  function painted(geometry: T.BufferGeometry, hex: number) {
    const mesh = geometry.index ? geometry.toNonIndexed() : geometry;
    if (geometry.index) geometry.dispose();
    const rgb = new T.Color(hex).toArray();
    const colors = new Float32Array(mesh.getAttribute("position").count * 3);
    for (let i = 0; i < colors.length; i += 3) colors.set(rgb, i);
    mesh.setAttribute("color", new T.BufferAttribute(colors, 3));
    pieces.push(mesh);
  }
  const points: number[] = [];
  const stations = [
    [-0.49, 0.74, 0.41],
    [-0.33, 0.97, 0.44],
    [0.04, 1, 0.53],
    [0.34, 0.68, 0.69],
    [0.49, 0.06, 0.83],
  ];
  const section = [
    [-1, 1],
    [-0.91, 0.21],
    [-0.52, -0.65],
    [0.52, -0.65],
    [0.91, 0.21],
    [1, 1],
  ];
  const length = motor ? 11 : 8.6;
  function vertex(i: number, j: number) {
    const [z, beam, height] = stations[i];
    const [width, elevation] = section[j];
    points.push(
      width * beam * (motor ? 1.57 : 1.22),
      height * elevation,
      z * length,
    );
  }
  for (let i = 0; i < stations.length - 1; i++) {
    for (let j = 0; j < section.length; j++) {
      const k = (j + 1) % section.length;
      vertex(i, j);
      vertex(i + 1, k);
      vertex(i + 1, j);
      vertex(i, j);
      vertex(i, k);
      vertex(i + 1, k);
    }
  }
  // Close the nearly planar transom and the narrow stem.
  for (let j = 1; j < section.length - 1; j++) {
    vertex(0, 0);
    vertex(0, j + 1);
    vertex(0, j);
    vertex(stations.length - 1, 0);
    vertex(stations.length - 1, j);
    vertex(stations.length - 1, j + 1);
  }
  function faces(vertices: number[], hex: number) {
    const mesh = new T.BufferGeometry();
    mesh.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
    mesh.setAttribute(
      "uv",
      new T.BufferAttribute(new Float32Array((vertices.length / 3) * 2), 2),
    );
    mesh.computeVertexNormals();
    painted(mesh, hex);
  }
  faces(points, 0xfff6e5);
  function box(
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    hex: number,
  ) {
    painted(new T.BoxGeometry(width, height, depth).translate(x, y, z), hex);
  }
  if (motor) {
    box(2.31, 0.76, 3.59, 0, 0.85, 0.17, 0xefede2);
    box(2.12, 0.48, 1.64, 0, 1.26, 0.47, 0x25445d);
    box(2.22, 0.11, 1.71, 0, 1.53, 0.47, 0xf2eee3);
    box(1.38, 0.11, 1.67, 0, 0.94, -2.35, 0x8e7054);
  } else {
    painted(
      new T.CylinderGeometry(0.038, 0.074, 9.5, 6).translate(0, 5.18, 0.78),
      0x9ca5a3,
    );
    painted(
      new T.CylinderGeometry(0.033, 0.045, 3.21, 5)
        .rotateX(Math.PI / 2)
        .translate(0, 1.26, -0.8),
      0x9ca5a3,
    );
    faces(
      [
        0, 1.27, 0.7, 0.27, 4.7, -0.69, 0, 9.88, 0.75, 0.27, 4.7, -0.69, 0.16,
        1.13, -2.38, 0, 9.88, 0.75, 0.16, 1.13, -2.38, 0.27, 4.7, -0.69, 0,
        1.27, 0.7,
      ],
      0xfff8e9,
    );
    faces(
      [
        0, 7.61, 0.94, 0.36, 1.14, 1.28, 0, 1.01, 3.97, 0, 7.61, 0.94, 0, 1.01,
        3.97, 0.29, 3.4, 2.37,
      ],
      0xf5f3e8,
    );
  }
  const geometry = mergeGeometries(pieces);
  for (const piece of pieces) piece.dispose();
  return geometry;
}

function wakes(scene: T.Scene, routes: Route[]) {
  const positions = new Float32Array(
    routes.length * (wakeSegments + 1) * 2 * 3,
  );
  const trail: number[] = [],
    strength: number[] = [],
    triangles: number[] = [];
  for (const route of routes) {
    for (let i = 0; i <= wakeSegments; i++) {
      const j = strength.length;
      trail.push(-1, i / wakeSegments, 1, i / wakeSegments);
      strength.push(...(route.motor ? [1, 1] : [0.29, 0.29]));
      if (i < wakeSegments)
        triangles.push(j, j + 1, j + 2, j + 1, j + 3, j + 2);
    }
  }
  const geometry = new T.BufferGeometry();
  const surface = new T.BufferAttribute(positions, 3).setUsage(
    T.DynamicDrawUsage,
  );
  geometry.setAttribute("position", surface);
  geometry.setAttribute("uv", new T.Float32BufferAttribute(trail, 2));
  geometry.setAttribute("strength", new T.Float32BufferAttribute(strength, 1));
  geometry.setIndex(triangles);
  const clock = new T.Uniform(0);
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    uniforms: { clock },
    vertexShader: `
      attribute float strength;
      varying vec2 trail;
      varying float force;
      varying vec3 point;
      void main() {
        trail = uv;
        force = strength;
        point = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform float clock;
      varying vec2 trail;
      varying float force;
      varying vec3 point;
      void main() {
        float age = trail.y;
        float side = abs(trail.x);
        float feather = .044 + .47 * fwidth(side);
        float wedge = 1. - smoothstep(.015 + feather, .047 + feather, abs(side - .91));
        float secondary = 1. - smoothstep(.008 + feather, .034 + feather, abs(side - .68));
        float churn = exp(-side * side * (19. + 48. * age));
        float broken = .53 + .47 * sin(dot(point.xz, vec2(3.79, 1.91)) + 1.1 * clock);
        float detail = mix(broken, .72, clamp(fwidth(point.x) * .44, 0., 1.));
        float fade = 1. - smoothstep(.11, .99, age);
        float visible = 1. - smoothstep(4100., 7000., length(cameraPosition - point));
        float foam = force * fade * visible * (.65 * churn * detail + .38 * wedge + .12 * secondary);
        gl_FragColor = vec4(.68, .84, .89, foam);
        gl_FragColor.rgb = sRGBTransferEOTF(gl_FragColor).rgb;
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = "Vessel wakes";
  mesh.frustumCulled = false;
  scene.add(mesh);

  // The strip follows the vessel's past track, including its turns. Sampling
  // from absolute simulation time also preserves the shape when seeking.
  const trailPoint = new T.Vector3(),
    tangent = new T.Vector3();
  return (time: number) => {
    clock.value = time;
    let j = 0;
    for (const route of routes) {
      const lifetime = wakeAge(route.motor);
      for (let i = 0; i <= wakeSegments; i++) {
        const age = (lifetime * i) / wakeSegments;
        course(route, time - age, trailPoint, tangent);
        trailPoint.addScaledVector(tangent, -4 * route.size);
        // Prevent the inner branch from folding over on a tight turn.
        const turnRadius = (route.short * route.short) / route.long;
        const spread = Math.min(
          0.78 * turnRadius,
          wakeWidth(age * route.speed) * route.size,
        );
        for (const side of [-1, 1]) {
          positions[j++] = trailPoint.x - tangent.z * side * spread;
          positions[j++] = route.level + 0.028;
          positions[j++] = trailPoint.z + tangent.x * side * spread;
        }
      }
    }
    surface.needsUpdate = true;
  };
}

function course(
  route: Route,
  time: number,
  place: T.Vector3,
  tangent: T.Vector3,
) {
  const phase = route.phase + (time * route.speed) / route.long;
  const x = route.long * Math.cos(phase);
  const z = route.short * Math.sin(phase);
  const dx = -route.long * Math.sin(phase);
  const dz = route.short * Math.cos(phase);
  place.set(
    route.x + x * route.cosine - z * route.sine,
    route.level,
    route.z + x * route.sine + z * route.cosine,
  );
  tangent
    .set(
      dx * route.cosine - dz * route.sine,
      0,
      dx * route.sine + dz * route.cosine,
    )
    .normalize();
}

export function vessels(
  scene: T.Scene,
  world: Terrain,
): (time: number) => void {
  const routes = vesselRoutes(world);
  if (!routes.length) return () => {};
  const boats = new T.Group();
  boats.name = "Sails and motorboats";
  boats.userData.lakeReflection = true;
  scene.add(boats);
  const material = new T.MeshLambertMaterial({
    vertexColors: true,
    side: T.DoubleSide,
  });
  const palette = [0xffffff, 0xfffcf4, 0xe9f3ff, 0xfdf4e5];
  const fleets = [false, true].flatMap((motor) => {
    const paths = routes.filter((route) => route.motor === motor);
    if (!paths.length) return [];
    const ship = new T.InstancedMesh(
      boatGeometry(motor),
      material,
      paths.length,
    );
    ship.instanceMatrix.setUsage(T.DynamicDrawUsage);
    ship.frustumCulled = false;
    for (let i = 0; i < paths.length; i++)
      ship.setColorAt(i, new T.Color(palette[i % palette.length]));
    boats.add(ship);
    return [{ ship, paths }];
  });
  const updateWakes = wakes(scene, routes);
  const place = new T.Object3D();
  const tangent = new T.Vector3();
  function update(time: number) {
    for (const { ship, paths } of fleets) {
      for (const [i, route] of paths.entries()) {
        course(route, time, place.position, tangent);
        const bob = Math.sin(time * 1.81 + route.phase);
        place.position.y += 0.035 + 0.072 * bob;
        place.rotation.set(
          0.023 * bob,
          Math.atan2(tangent.x, tangent.z),
          route.motor
            ? 0.025 * bob
            : 0.17 + 0.057 * Math.sin(time + route.phase),
          "YXZ",
        );
        place.scale.setScalar(route.size);
        place.updateMatrix();
        ship.setMatrixAt(i, place.matrix);
      }
      ship.instanceMatrix.needsUpdate = true;
    }
    updateWakes(time);
  }
  update(0);
  return update;
}
