import * as T from "three";
import { expect, it, vi } from "vitest";
import { atmosphere } from "../src/view/atmosphere";
import { distantShadows } from "../src/view/distant-shadows";

it("reuses the sunlight view across frames and restores the active target even after an interrupted redraw", () => {
  const air = atmosphere();
  const scene = new T.Scene();
  const town = new T.Group();
  town.name = "Mapped buildings";
  const house = new T.InstancedMesh(
    new T.BoxGeometry(8, 10, 9),
    new T.MeshLambertMaterial(),
    1,
  );
  house.castShadow = true;
  const site = new T.Vector3(-514, 73, 1258);
  house.setMatrixAt(0, new T.Matrix4().makeTranslation(site));
  town.add(house);
  scene.add(town);
  const draw = distantShadows(scene, air)!;
  const previous = new T.WebGLRenderTarget();
  let active = previous;
  const render = vi.fn((casters: T.Scene, camera: T.Camera) => {
    expect(casters.children.length).toBeGreaterThan(0);
    expect(active.depthTexture).toBeTruthy();
    expect(site.clone().project(camera).length()).toBeLessThan(1);
  });
  const renderer = {
    capabilities: { maxTextureSize: 3840 },
    getRenderTarget: () => active,
    setRenderTarget: (target: T.WebGLRenderTarget) => {
      active = target;
    },
    render,
  } as unknown as T.WebGLRenderer;
  air.quality.value = 1;
  draw(renderer);
  expect(render).not.toHaveBeenCalled();
  expect(air.distantTexel.value).toBe(0);
  air.quality.value = 2;
  draw(renderer);
  const projection = air.distantMatrix.value.clone();
  expect(air.distantTexel.value).toBe(1 / 3072);
  expect(air.distantMap.value).toBeTruthy();
  draw(renderer);
  expect(render).toHaveBeenCalledTimes(1);
  expect(active).toBe(previous);

  air.quality.value = 3;
  draw(renderer);
  expect(air.distantTexel.value).toBe(1 / 3840);
  draw(renderer);
  expect(render).toHaveBeenCalledTimes(2);

  air.sunDir.value.set(0.9, 0.4, 0.15).normalize();
  render.mockImplementationOnce(() => {
    throw Error("interrupted");
  });
  expect(() => draw(renderer)).toThrow("interrupted");
  expect(active).toBe(previous);
  draw(renderer);
  expect(render).toHaveBeenCalledTimes(4);
  expect(air.distantMatrix.value.equals(projection)).toBe(false);
  air.quality.value = 0;
  draw(renderer);
  expect(air.distantTexel.value).toBe(0);
});
