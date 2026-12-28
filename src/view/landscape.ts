import type { Layers } from "./scenery";
import * as T from "three";
import { areaInfo } from "../areas";
import { atmosphere, type Atmosphere } from "./atmosphere";
import { fieldMaterial, summerSky, terrainMaterial } from "./daylight";
import { piers, type Site } from "./piers";
import { buildRoads } from "./roads";
import { buildVillages } from "./villages";
import { shore, shelf } from "./shore";
import { vessels } from "./vessels";
import { plantTrees } from "./vegetation";
import { mountainReflection } from "./reflection";
import { distantShadows } from "./distant-shadows";
import { reliefLight } from "./relief";
import { OrthoTiles } from "./ortho-tiles";
import { center, contains, inside, type Terrain } from "../sim/area";
import { type Vec } from "../sim/math";
import { hz } from "../sim/input";
import type { Frame } from "../sim/session";
export const xyz = (p: Vec) => new T.Vector3(p.x, p.z, -p.y);
export function landscape(
  scene: T.Scene,
  world: Terrain,
  air = atmosphere(),
  layers: Layers = {},
  // Lets the renderer build the slowest program while the scenery is made.
  compile?: (material: T.Material) => void,
) {
  air.alpineBase.value = areaInfo(world.area.id)?.clouds ?? 0;
  const sky = summerSky(air);
  sky.renderOrder = 8;
  scene.add(sky);
  const tiles = layers.ortho?.tiles && new OrthoTiles(layers.ortho.tiles);
  const mat = terrainMaterial(air, layers, tiles, world.area.water.length > 0);
  compile?.(mat);
  const sites: Site[] = [];
  const levels = new Set(world.area.water.map((pond) => pond.level));
  const reflection =
    levels.size === 1
      ? mountainReflection(
          world.area.water[0].level,
          summerSky(air, world.area.water[0].level),
          mat,
          scene,
        )
      : undefined;
  const sun = air.sunDir.value.clone();
  const illumination = reliefLight(world.grids, sun).map(
    (values) => new T.BufferAttribute(values, 1),
  );
  for (const [index, g] of world.grids.entries()) {
    const coords = [],
      water = [],
      triangles = [];
    for (let j = 0; j < g.ny; j++)
      for (let i = 0; i < g.nx; i++) {
        const x = g.x + i * g.step,
          y = g.y + j * g.step,
          k = i + j * g.nx;
        const s = world.surface(x, y);
        coords.push(x, s.height, -y);
        water.push(s.depth);
        if (
          i === g.nx - 1 ||
          j === g.ny - 1 ||
          (index &&
            contains(world.grids[index - 1], x + g.step / 2, y + g.step / 2))
        )
          continue;
        triangles.push(k, k + 1, k + g.nx, k + 1, k + g.nx + 1, k + g.nx);
      }
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(coords, 3));
    geo.setAttribute("water", new T.Float32BufferAttribute(water, 1));
    geo.setAttribute("illumination", illumination[index]);
    geo.setIndex(triangles);
    const distances = shore(scene, world, geo, g.step, sites);
    geo.setAttribute("bankDistance", shelf(distances, water, g.nx, g.step));
    geo.computeVertexNormals();
    reflection?.add(geo);
    const terrain = new T.Mesh(geo, mat);
    terrain.receiveShadow = true;
    scene.add(terrain);
  }
  const polygon = world.area.task.polygon;
  // Keep the landing paint below the boot tread. A depth bias separates
  // the thin layers at a distance without raising them above the ankles.
  const points = polygon.map(
    ([x, y]) => new T.Vector3(x, world.surface(x, y).height + 0.008, -y),
  );
  const grass = new T.BufferGeometry().setFromPoints(points);
  grass.setIndex(
    T.ShapeUtils.triangulateShape(
      points.map((p) => new T.Vector2(p.x, p.z)),
      [],
    ).flat(),
  );
  const field = new T.Mesh(grass, fieldMaterial(air, mat.uniforms.pilot));
  field.receiveShadow = true;
  // Drawn after the ground and before its border and marks, which then only
  // have to stand clear of the ground.
  field.renderOrder = 1;
  scene.add(field);
  const edges = new T.LineLoop(
    new T.BufferGeometry().setFromPoints(points),
    new T.LineBasicMaterial({ color: 0xfffcd3 }),
  );
  edges.position.y = 0.067;
  edges.renderOrder = 2;
  scene.add(edges);
  const c = center(polygon),
    target = xyz(c);
  target.y = world.surface(c.x, c.y).height + 0.016;
  for (const [r, color] of [
    [4, 0xffffff],
    [2.65, 0xe27532],
    [1.3, 0xffffff],
  ]) {
    const ring = new T.Mesh(
      new T.RingGeometry(r - 0.85, r, 40),
      new T.MeshBasicMaterial({
        color,
        polygonOffset: true,
        polygonOffsetUnits: -12,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(target);
    ring.renderOrder = 2;
    scene.add(ring);
  }
  for (const p of points) {
    const stick = new T.Mesh(
      new T.CylinderGeometry(0.055, 0.055, 2.4),
      new T.MeshLambertMaterial({ color: 0xffffff }),
    );
    stick.position.copy(p);
    stick.position.y += 1.2;
    scene.add(stick);
    const flag = new T.Mesh(
      new T.PlaneGeometry(1.15, 0.62),
      new T.MeshBasicMaterial({ color: 0xff6623, side: T.DoubleSide }),
    );
    flag.position.copy(p);
    flag.position.y += 2.05;
    flag.position.x += 0.56;
    scene.add(flag);
  }
  const vegetation = details(scene, world, sites, air, layers);
  mat.uniforms.plantCover.value = vegetation.floor.map;
  mat.uniforms.plantRegion.value = vegetation.floor.origin;
  mat.uniforms.surveyCover.value = vegetation.survey ?? null;
  const ships = vessels(scene, world);
  reflection?.collect();
  const drawShadows = distantShadows(scene, air);
  return (
    camera: T.Camera,
    s: Frame,
    renderer?: T.WebGLRenderer,
    warming = false,
  ) => {
    if (!sun.equals(air.sunDir.value)) {
      sun.copy(air.sunDir.value);
      const light = reliefLight(world.grids, sun);
      illumination.forEach((attribute, i) => {
        attribute.array.set(light[i]);
        attribute.needsUpdate = true;
      });
    }
    sky.position.copy(camera.position);
    air.breeze.value.set(s.wind.x, -s.wind.y);
    air.time.value = s.tick / hz;
    tiles?.update(camera.position.x, -camera.position.z);
    vegetation.update(camera);
    ships(air.time.value);
    if (renderer) {
      drawShadows?.(renderer, warming);
      reflection?.draw(camera, renderer);
    }
    mat.uniforms.pilot.value.copy(xyz(s.p));
    mat.uniforms.wing.value.copy(xyz(s.wing));
    mat.uniforms.span.value.set(Math.cos(s.heading), Math.sin(s.heading));
  };
}
// Decorative objects only. All positions are derived from the active package.
function details(
  scene: T.Scene,
  w: Terrain,
  sites: Site[],
  air: Atmosphere,
  layers: Layers = {},
) {
  let seed = 127;
  const rand = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const routes =
    layers.roads && buildRoads(scene, w, layers.roads, air, layers);
  const nearHouse = buildVillages(scene, w, air, layers);
  const occupied = (x: number, y: number) =>
    nearHouse(x, y) || !!routes?.near(x, y);
  const blades = launchGrass(scene, w, rand, occupied);
  if (sites.length) piers(scene, w, sites, occupied);
  const trees = plantTrees(
    scene,
    w,
    occupied,
    air,
    layers.vegetation,
    layers.ortho,
  );
  const normal = xyz(w.surface(...w.area.scenarios.flight.at).normal);
  function update(camera: T.Camera) {
    blades.material.color.setScalar(
      0.115 +
        0.885 * T.MathUtils.smoothstep(normal.dot(air.sunDir.value), 0, 0.77),
    );
    trees.update(camera);
  }
  return { update, floor: trees.floor, survey: trees.survey };
}

function launchGrass(
  scene: T.Scene,
  w: Terrain,
  rand: () => number,
  occupied: (x: number, y: number) => boolean,
) {
  const blades = new T.BufferGeometry();
  const points = [],
    colors = [];
  for (let i = 0; i < 7; i++) {
    const a = 2.4 * i;
    const x = Math.sin(a),
      z = Math.cos(a);
    points.push(
      0.2 * x - 0.085 * z,
      -0.14,
      0.2 * z + 0.085 * x,
      0.2 * x + 0.085 * z,
      -0.14,
      0.2 * z - 0.085 * x,
      0.66 * x,
      0.45 + 0.54 * rand(),
      0.66 * z,
    );
    colors.push(0.23, 0.28, 0.09, 0.23, 0.28, 0.09, 1, 0.97, 0.56);
  }
  blades.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  blades.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  const grass = new T.InstancedMesh(
    blades,
    new T.MeshBasicMaterial({ side: T.DoubleSide, vertexColors: true }),
    11500,
  );
  const [x, y] = w.area.scenarios.flight.at;
  const tuft = new T.Object3D();
  grass.count = 0;
  for (let i = 0; i < grass.instanceMatrix.count; i++) {
    // Keep the laid-out wing and its motion over the launch clear of blades.
    const a = rand() * Math.PI * 2,
      r = 9 + 53 * rand();
    const east = x + r * Math.sin(a),
      north = y + r * Math.cos(a);
    if (
      !contains(w.grids.at(-1)!, east, north) ||
      inside(w.area.task.polygon, east, north) ||
      occupied(east, north)
    )
      continue;
    const s = w.surface(east, north);
    if (s.water || s.normal.z < 0.74) continue;
    const size = (0.07 + rand() * 0.16) * Math.min(1, (r - 9) / 6);
    tuft.position.set(east, s.height, -north);
    tuft.scale.set(size, size, size);
    tuft.rotation.y = a;
    tuft.updateMatrix();
    grass.setMatrixAt(grass.count, tuft.matrix);
    grass.setColorAt(
      grass.count++,
      new T.Color([0x99a746, 0xf6df8e, 0xb7b951, 0x77852b][i % 4]),
    );
  }
  scene.add(grass);
  return grass;
}
