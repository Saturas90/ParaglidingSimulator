import type { Layers } from "./scenery";
import type { Navigation } from "./navigation";
import * as T from "three";
import { type Terrain } from "../sim/area";
import { type Frame } from "../sim/session";
import { clamp, dot, forward, rad, sub, v, type Vec } from "../sim/math";
import { profile } from "../sim/canopy";
import { xyz, landscape } from "./landscape";
import { atmosphere, sunlight, type Daytime, type Quality } from "./atmosphere";
import { finishImage } from "./postprocess";
import { warmUp } from "./warmup";
import type { Detail } from "./pace";
import { glider } from "./glider";
import { eyes, harness, straight } from "./pose";
// A cloud over a thermal. Its size follows the activity below.
export type Cloud = Vec & { activity: number; band?: Vec };
export function createScene(
  canvas: HTMLCanvasElement,
  world: Terrain,
  layers: Layers = {},
  detail?: Detail,
) {
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    powerPreference: "high-performance",
  });
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(54, 1, 0.055, 40000);
  scene.fog = new T.FogExp2(0x6b92c5, 0.000108);
  const air = atmosphere(),
    light = sunlight(scene, renderer, air);
  const lens = finishImage(renderer, air);
  light.configure(detail?.quality ?? "high", "noon");
  const ground = landscape(scene, world, air, layers, (material) => {
    const sample = new T.Mesh(new T.PlaneGeometry(), material);
    sample.receiveShadow = true;
    lens.compile(sample, camera, scene);
  });
  const update = glider(scene, world);
  const head = straight();
  const toEye = new T.Matrix4(),
    point = new T.Vector3();
  let chaseFov = 51;
  function fitWing(mesh: T.Mesh, seconds: number) {
    camera.updateMatrixWorld();
    mesh.updateWorldMatrix(true, false);
    toEye.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld);
    const vertices = mesh.geometry.getAttribute("position");
    let extent = 0;
    for (let i = 0; i < vertices.count; i++) {
      point.fromBufferAttribute(vertices, i).applyMatrix4(toEye);
      extent = Math.max(
        extent,
        Math.max(Math.abs(point.y), Math.abs(point.x) / camera.aspect) /
          -point.z,
      );
    }
    const required = (2 * Math.atan(extent / 0.89)) / rad;
    // Open immediately for a bank. Ease back to the trim framing.
    chaseFov = Math.max(
      51,
      required,
      reset ? 51 : 51 + (chaseFov - 51) * Math.exp(-seconds * 3),
    );
    return chaseFov;
  }
  let first = false,
    reading = false,
    yaw = 0,
    reset = true;
  let quality: Quality = "high",
    fine: Detail | undefined;
  function resize() {
    const width = Math.max(1, innerWidth),
      height = Math.max(1, innerHeight);
    const scale =
      fine?.ratio ?? { low: 0.75, medium: 1, high: 1.45, ultra: 2 }[quality];
    // Bound the size of the multisampled target on large and HiDPI screens.
    const maxPixels =
      fine?.pixels ??
      {
        low: 1400000,
        medium: 2200000,
        high: 3600000,
        ultra: 8300000,
      }[quality];
    const ratio = Math.min(
      window.devicePixelRatio,
      scale,
      Math.sqrt(maxPixels / (width * height)),
      renderer.capabilities.maxTextureSize / Math.max(width, height),
    );
    renderer.setDrawingBufferSize(width, height, ratio);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  function configure(q: Quality, period: Daytime, detail?: Detail) {
    fine = detail;
    light.configure(q, period);
    lens.configure(q);
    quality = q;
    resize();
  }
  configure(detail?.quality ?? "high", "noon", detail);
  window.addEventListener("resize", resize);
  function recenter() {
    reading = false;
    Object.assign(head, straight());
  }
  let warming = false;
  const view = {
    camera,
    configure,
    head,
    recenter,
    get first() {
      return first || reading;
    },
    instrument() {
      reading = !reading;
      reset = true;
    },
    toggle() {
      first = !this.first;
      recenter();
      reset = true;
    },
    reset() {
      reset = true;
      recenter();
    },
    draw(
      s: Frame,
      seconds: number,
      menu: boolean,
      nav?: Navigation,
      clouds: readonly Cloud[] = [],
    ) {
      if (innerWidth === 0 || innerHeight === 0) return;
      const onboard = this.first && !menu;
      air.plumes.value.forEach((value, i) => {
        const cloud = clouds[i];
        if (cloud) value.set(cloud.x, -cloud.y, cloud.activity);
        else value.z = -1;
        air.bands.value[i].set(cloud?.band?.x ?? 0, -(cloud?.band?.y ?? 0));
      });
      air.cloudLevel.value = clouds[0]?.z ?? 0;
      const mesh = update(s, onboard, onboard ? nav : undefined);
      camera.setViewOffset(
        innerWidth,
        innerHeight,
        menu && innerWidth > 720 ? -innerWidth * 0.18 : 0,
        0,
        innerWidth,
        innerHeight,
      );
      if (onboard) {
        const pose = eyes(s, head);
        camera.position.copy(xyz(pose.p));
        if (reading) {
          // Look at the mounted screen even during a reverse inflation.
          // Allow room for the entire housing in portrait windows.
          camera.quaternion.copy(harness(s));
          camera.rotateX(-0.7);
          camera.fov = Math.max(
            26,
            (2 * Math.atan(0.265 / camera.aspect)) / rad,
          );
        } else {
          camera.quaternion.copy(pose.rotation);
          camera.rotateX(-0.157);
          camera.fov = 77;
        }
      } else {
        // See both bodies when their separation is mostly along the flight path.
        const surge =
          Math.abs(dot(sub(s.wing, s.p), forward(s.heading))) / profile.line;
        const angle =
          s.heading +
          head.yaw +
          (menu
            ? 0.67
            : s.launch
              ? 0.46 + 0.86 * clamp(s.launch.aft * 1.65)
              : 0.8 * s.flow.transfer * surge);
        yaw = reset
          ? angle
          : yaw + (angle - yaw) * (1 - Math.exp(-seconds * 6));
        const size = Math.max(1, 1.37 / camera.aspect);
        const distance =
          (menu ? 14 : 11.85 + (s.launch?.drape ?? 0) * 2) * size;
        const focus = xyz(s.p).lerp(xyz(s.wing), 0.475);
        const pitch = clamp(
          (menu ? 0.14 : 0.17 + (s.launch?.drape ?? 0) * 0.42) + head.pitch,
          -0.8,
          1.18,
        );
        const dest = focus
          .clone()
          .addScaledVector(xyz(forward(yaw)), -distance * Math.cos(pitch));
        dest.y += distance * Math.sin(pitch);
        dest.y = Math.max(dest.y, world.surface(dest.x, -dest.z).height + 1.6);
        camera.position.copy(dest);

        camera.lookAt(focus);
        camera.fov = menu ? 54 : fitWing(mesh, seconds);
      }
      reset = false;
      camera.updateProjectionMatrix();
      ground(camera, s, renderer, warming);
      light.follow(camera.position);
      lens.draw(scene, camera);
    },
    mark(p: ReturnType<typeof v>) {
      const screen = xyz(p).project(camera);
      return {
        x: ((screen.x + 1) * innerWidth) / 2,
        y: ((1 - screen.y) * innerHeight) / 2,
        visible:
          screen.z < 1 &&
          screen.z > 0 &&
          Math.abs(screen.x) < 0.96 &&
          Math.abs(screen.y) < 0.85,
      };
    },
    look(dx: number, dy: number) {
      reading = false;
      head.yaw += dx * 0.005;
      head.pitch = clamp(
        head.pitch + (first ? -dy : dy) * 0.005,
        -1.15,
        105 * rad,
      );
    },
    // Build all programs before the first picture without blocking the page.
    async prepare(s: Frame) {
      warming = true;
      try {
        await warmUp(renderer, () => view.draw(s, 0, true));
      } finally {
        warming = false;
        reset = true;
      }
    },
  };
  return view;
}
