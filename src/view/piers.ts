import * as T from "three";
import { center, contains, inside, type Terrain } from "../sim/area";
import { masonry, timberDeck } from "./village-materials";

export type Site = { x: number; y: number; nx: number; ny: number };

type Instance = { matrix: T.Matrix4; color: number };

function boatHull() {
  const shape = new T.Shape();
  shape.moveTo(-0.49, -0.36);
  shape.lineTo(-0.39, -0.48);
  shape.lineTo(0.13, -0.5);
  shape.quadraticCurveTo(0.37, -0.43, 0.53, 0);
  shape.quadraticCurveTo(0.37, 0.43, 0.13, 0.5);
  shape.lineTo(-0.39, 0.48);
  shape.lineTo(-0.49, 0.36);
  shape.closePath();
  const geometry = new T.ExtrudeGeometry(shape, {
    steps: 1,
    depth: 0.46,
    curveSegments: 3,
    bevelThickness: 0.17,
    bevelSize: -0.045,
    bevelSegments: 1,
  });
  // The bevel deepens the keel so that it stays immersed through water chop.
  return geometry.rotateX(-Math.PI / 2);
}

// The shoreline contour supplies the local frame. Ground access and all
// occupied water footprints are checked against the active terrain package.
export function piers(
  scene: T.Scene,
  world: Terrain,
  sites: Site[],
  nearHouse: (x: number, y: number) => boolean,
) {
  const marina = new T.Group();
  marina.name = "Harbours and moorings";
  marina.userData.lakeReflection = true;
  const built: Site[] = [];
  const plain = new T.MeshLambertMaterial();
  const box = new T.BoxGeometry();
  const cylinder = new T.CylinderGeometry(0.5, 0.57, 1, 7);
  const hull = boatHull();
  const board = timberDeck();
  const stone = masonry();
  const landing = new Map<T.Material, Instance[]>();
  const moored: Instance[] = [];
  const fittings: Instance[] = [];
  const tops: Instance[] = [];
  const ropeMaterial = new T.LineBasicMaterial({ color: 0x555044 });
  const limit = world.grids.at(-1)!;
  const target = center(world.area.task.polygon);
  const [startX, startY] = world.area.scenarios.flight.at;
  const dummy = new T.Object3D();
  const colour = new T.Color();
  function addBatch(
    group: T.Group,
    shape: T.BufferGeometry,
    mat: T.Material,
    items: Instance[],
    name: string,
  ) {
    if (!items.length) return;
    const mesh = new T.InstancedMesh(shape, mat, items.length);
    for (const [i, item] of items.entries()) {
      mesh.setMatrixAt(i, item.matrix);
      mesh.setColorAt(i, colour.setHex(item.color));
    }
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    group.add(mesh);
  }
  for (const site of sites) {
    const { x, y, nx, ny } = site;
    if (built.length >= 24) break;
    if (built.some((p) => Math.hypot(p.x - x, p.y - y) < 98)) continue;
    if (Math.hypot(startX - x, startY - y) < 160) continue;
    const distance = Math.hypot(target.x - x, target.y - y);
    if (
      distance < 250 ||
      ![14, 22, 32, 43, 50].some((d) => nearHouse(x + d * nx, y + d * ny))
    )
      continue;
    const east = (u: number, v: number) => x - nx * u + ny * v;
    const north = (u: number, v: number) => y - ny * u - nx * v;
    const surface = (u: number, v: number) =>
      world.surface(east(u, v), north(u, v));
    function valid(u: number, v: number, wet: boolean) {
      const a = east(u, v);
      const b = north(u, v);
      return (
        contains(limit, a, b) &&
        !inside(world.area.task.polygon, a, b) &&
        surface(u, v).water === wet
      );
    }
    if (
      ![-2.65, 0, 2.65].every(
        (v) =>
          valid(-3.2, v, false) &&
          valid(-7.4, v, false) &&
          !nearHouse(east(-7.4, v), north(-7.4, v)),
      )
    )
      continue;
    const lengthWanted = 20 + Math.abs(Math.round(x + y) % 17);
    let length = 2;
    while (
      length < lengthWanted &&
      [-4.6, 0, 4.6].every((v) => valid(length + 2, v, true))
    ) {
      length += 2;
    }
    if (
      length < 16 ||
      ![-1.2, 0, 1.2].every((v) => valid(2, v, true)) ||
      ![-3.9, 0, 3.9].every((v) => valid(length + 1.3, v, true))
    )
      continue;
    const level = surface(2, 0).height;
    const ground = surface(-6.5, 0).height;
    if (ground > level + 2.4 || surface(-3.2, 0).height > level + 1.85)
      continue;
    built.push(site);
    const bridge = Math.max(
      0.65,
      (surface(-3.2, 0).height + ground) / 2 - level + 0.16,
    );
    const angle = Math.atan2(-ny, -nx);
    const detail: Instance[] = [];
    const detailPosts: Instance[] = [];
    function place(
      into: Instance[],
      u: number,
      v: number,
      h: number,
      l: number,
      w: number,
      t: number,
      color: number,
      yaw = 0,
    ) {
      dummy.position.set(east(u, v), level + h, -north(u, v));
      dummy.rotation.y = angle + yaw;
      dummy.scale.set(l, t, w);
      dummy.updateMatrix();
      into.push({ matrix: dummy.matrix.clone(), color });
    }
    function slab(
      mat: T.Material,
      u: number,
      v: number,
      h: number,
      l: number,
      w: number,
      t: number,
      color: number,
    ) {
      let items = landing.get(mat);
      if (!items) landing.set(mat, (items = []));
      place(items, u, v, h, l, w, t, color);
    }
    const deck = 0.57;
    slab(
      stone,
      -3.1,
      0,
      (bridge + 0.09) / 2,
      8.3,
      5.2,
      bridge + 0.45,
      0xd7c6a9,
    );
    slab(plain, -3.1, 0, bridge + 0.25, 8.5, 5.3, 0.23, 0xd9cbb5);
    // A separate water-level deck is reached by short steps at the break.
    slab(
      board,
      (length + 0.8) * 0.5,
      0,
      deck,
      length - 0.4,
      2.42,
      0.3,
      0xbda993,
    );
    const wing = [-5.5, 5.5].every((v) =>
      [length - 1.3, length + 1.3].every((u) => valid(u, v, true)),
    )
      ? 5.5
      : 3.9;
    const stoneHead = Math.abs(Math.round(x)) % 3 === 0;
    slab(
      stoneHead ? stone : board,
      length,
      0,
      deck,
      2.6,
      2 * wing,
      stoneHead ? 0.68 : 0.31,
      0xb1a08a,
    );
    if (stoneHead) {
      slab(plain, length, 0, deck + 0.32, 2.61, 2 * wing, 0.15, 0xcbbda9);
      place(
        fittings,
        length + 0.53,
        wing - 0.54,
        1.43,
        0.64,
        0.64,
        1.74,
        0xafcfc1,
      );
      place(tops, length + 0.53, wing - 0.54, 2.35, 0.51, 0.51, 0.31, 0x537a69);
    }
    for (let i = 0; i < 3; i++)
      slab(
        stone,
        0.83 + 0.45 * i,
        0,
        deck + (bridge - deck) * (1 - i / 3),
        0.48,
        2.42,
        0.32,
        0xc3b39b,
      );
    const rope: number[] = [];
    function tie(u: number, v: number, a: number, b: number, h: number) {
      rope.push(east(u, v) - x, deck + 0.26, y - north(u, v));
      rope.push(east(a, b) - x, h, y - north(a, b));
    }
    for (const side of [-1, 1]) {
      for (let u = 2; u < length; u += 4.4) {
        place(fittings, u, side * 1.1, 0.15, 0.35, 0.35, 2.32, 0x726252);
        place(detailPosts, u, side * 1.1, 1.34, 0.37, 0.37, 0.11, 0xded1bb);
      }
      place(
        fittings,
        length,
        side * (wing - 0.2),
        0.15,
        0.42,
        0.42,
        2.47,
        0x6d6053,
      );
      for (let u = 6.2 + (side + 1) * 1.1; u < length - 4.4; u += 6.1) {
        const v = side * 2.57;
        if (
          ![u - 3.15, u, u + 3.15].every(
            (p) => valid(p, side * 3.95, true) && valid(p, side * 1.28, true),
          )
        )
          continue;
        const slot =
          Math.abs(Math.round(x * 13 + y * 7 + u * 11 + side * 3)) % 5;
        const yacht = slot <= 1;
        const length = yacht ? 5.65 : 4.28 + slot * 0.26;
        const width = yacht ? 1.83 : 1.47 + slot * 0.12;
        const paint = [0x366273, 0x91563b, 0xf1dfbc, 0x24414f, 0xba6b55][slot];
        const heading = side > 0 ? Math.PI : 0;
        place(
          moored,
          u,
          v,
          -0.17,
          length,
          width,
          yacht ? 1.05 : 0.98,
          paint,
          heading,
        );
        place(tops, u, v, 0.56, length * 0.74, width * 0.79, 0.08, 0xf4eee2);
        place(
          tops,
          u + side * 0.31,
          v,
          0.74,
          length * 0.32,
          width * 0.61,
          0.35,
          yacht ? 0xf3ebd7 : paint,
        );
        place(
          detail,
          u + side * 0.57,
          v,
          0.86,
          0.48,
          width * 0.64,
          0.19,
          0x466678,
        );
        place(
          detail,
          u - side * 1.12,
          v,
          0.64,
          0.24,
          width * 0.73,
          0.23,
          0xba9e80,
        );
        if (yacht) {
          place(
            fittings,
            u - side * 0.3,
            v,
            3.02,
            0.092,
            0.092,
            5.32,
            0xd9d8cb,
          );
          place(detail, u - side * 0.93, v, 1.55, 1.66, 0.12, 0.13, paint);
        }
        tie(
          u - 2.16,
          side * 1.15,
          u - length * 0.41,
          v - side * width * 0.37,
          0.55,
        );
        tie(
          u + 2.16,
          side * 1.15,
          u + length * 0.41,
          v - side * width * 0.37,
          0.55,
        );
      }
    }
    // Local geometry is hidden at flight altitude while the piers, hulls and
    // masts remain identifiable in the same harbour silhouette.
    const near = new T.Group();
    near.position.set(-x, -level, y);
    addBatch(near, box, plain, detail, "Cabin glazing and folded sails");
    addBatch(near, cylinder, plain, detailPosts, "Weathered pile caps");
    if (rope.length) {
      const lines = new T.BufferGeometry();
      lines.setAttribute("position", new T.Float32BufferAttribute(rope, 3));
      const ties = new T.LineSegments(lines, ropeMaterial);
      ties.name = "Mooring lines";
      ties.position.set(x, level, -y);
      near.add(ties);
    }
    const lod = new T.LOD();
    lod.position.set(x, level, -y);
    lod.addLevel(near, 0);
    lod.addLevel(new T.Group(), 390, 0.14);
    marina.add(lod);
  }
  if (!built.length) return;
  for (const [mat, items] of landing)
    addBatch(
      marina,
      box,
      mat,
      items,
      mat === board ? "Planked harbour decks" : "Quay abutments",
    );
  addBatch(marina, cylinder, plain, fittings, "Piles and bare masts");
  addBatch(marina, hull, plain, moored, "Moored hulls");
  addBatch(marina, box, plain, tops, "Cockpit decks and canvas covers");
  scene.add(marina);
}
