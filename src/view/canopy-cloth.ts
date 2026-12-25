import * as T from "three";
import type { Frame } from "../sim/session";

// The material follows the parametrisation of foil(). Keep sewn tabs on the
// same ribs as the suspension forks, also when a panel folds underneath.
export const cellCount = 32;
export const brakeStations = [0.21875, 0.4375, 0.65625] as const;
export const lineRows = [14 / 16, 10 / 16];
const panelWidth = 64;
const height = 512;

function canvasLayer() {
  const canvas = document.createElement("canvas");
  canvas.width = cellCount * panelWidth;
  canvas.height = height;
  const layer = canvas.getContext("2d")!;
  const map = new T.CanvasTexture(canvas);
  map.anisotropy = 4;
  return { layer, map };
}

export function canopyCloth() {
  const { layer: cloth, map } = canvasLayer();
  const { layer: folds, map: bumpMap } = canvasLayer();
  const { layer: throat, map: alphaMap } = canvasLayer();
  map.colorSpace = T.SRGBColorSpace;
  const width = cellCount * panelWidth;
  throat.fillStyle = "#fff";
  throat.fillRect(0, 0, width, height);
  throat.fillStyle = "#000";
  let seed = 169;
  const random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  // Dye on the upper skin, trailing hem and lower skin, in UV order.
  const dye = cloth.createLinearGradient(0, 0, 0, height);
  for (const [stop, colour] of [
    [0, "#f96412"],
    [0.15, "#fa5d0c"],
    [0.36, "#f87118"],
    [0.487, "#f36113"],
    [0.5, "#ba3915"],
    [0.513, "#e5500f"],
    [0.67, "#fa6410"],
    [0.85, "#fa7218"],
    [1, "#f96412"],
  ] as const)
    dye.addColorStop(stop, colour);
  cloth.fillStyle = dye;
  cloth.fillRect(0, 0, width, height);
  for (const [x, colour] of [
    [0.829, "#f9edd8"],
    [0.862, "#f26414"],
    [0.91, "#172a46"],
  ] as const) {
    cloth.fillStyle = colour;
    cloth.beginPath();
    cloth.moveTo(width, 0);
    for (let y = 0; y <= height; y++) {
      cloth.lineTo(
        width * (x + 0.038 * Math.cos((y * 2 * Math.PI) / height)),
        y,
      );
    }
    cloth.lineTo(width, height);
    cloth.fill();
  }
  const relief = folds.createLinearGradient(0, 0, panelWidth, 0);
  const shadow = cloth.createLinearGradient(0, 0, panelWidth, 0);
  for (const [t, h, colour] of [
    [0, 100, "#4e260e25"],
    [0.04, 113, "#743d1215"],
    [0.13, 135, "#fff0ce09"],
    [0.35, 155, "#ffdc960b"],
    [0.58, 158, "#ffffff06"],
    [0.81, 146, "#ffe5b709"],
    [0.94, 122, "#64251012"],
    [1, 100, "#4e260e25"],
  ] as const) {
    relief.addColorStop(t, `rgb(${h},${h},${h})`);
    shadow.addColorStop(t, colour);
  }
  for (let i = 0; i < cellCount; i++) {
    for (const ctx of [cloth, folds]) {
      ctx.save();
      ctx.translate(i * panelWidth, 0);
      ctx.fillStyle = ctx === folds ? relief : shadow;
      ctx.fillRect(0, 0, panelWidth, height);
      ctx.restore();
    }
    // Variations between rolls of cloth are slight and stay inside their bay.
    const tint = random() - 0.5;
    cloth.fillStyle = tint > 0 ? "#fff3d4" : "#7e2f11";
    cloth.globalAlpha = Math.abs(tint) * 0.14;
    cloth.fillRect(i * panelWidth, 0, panelWidth, height);
    cloth.globalAlpha = 1;
    // Short, tapered puckers where cloth is gathered into the reinforcing tape.
    for (let j = 0; j < 44; j++) {
      const side = random() < 0.5 ? 1 : -1;
      const edge = j < 31;
      const x = (i + (side > 0 ? 0 : 1)) * panelWidth;
      const y = edge ? height * 0.5 + (random() - 0.5) * 68 : random() * height;
      const dx = side * (3 + random() ** 2 * 33);
      const dy =
        (edge ? Math.sign(y - height * 0.5) : random() - 0.5) *
        (3 + random() * 32);
      for (const ctx of [cloth, folds]) {
        ctx.fillStyle = ctx === cloth ? "#4218001a" : "#20202031";
        ctx.beginPath();
        ctx.moveTo(x, y - 1.6);
        ctx.quadraticCurveTo(x + dx * 0.44, y + dy * 0.23, x + dx, y + dy);
        ctx.quadraticCurveTo(x + dx * 0.41, y + dy * 0.28, x, y + 1.6);
        ctx.fill();
        ctx.strokeStyle = ctx === cloth ? "#fff1c637" : "#fefefe44";
        ctx.lineWidth = 0.75;
        ctx.stroke();
      }
    }
    const rib = i * panelWidth;
    cloth.fillStyle = "#632d182f";
    cloth.fillRect(rib, 0, 1.2, height);
    cloth.fillStyle = "#fff3dd75";
    for (let y = 1; y < height; y += 5) cloth.fillRect(rib + 1.6, y, 0.9, 2.7);
    if (i % 2)
      for (const row of lineRows) {
        const y = row * height;
        cloth.fillStyle = "#551e1745";
        cloth.beginPath();
        cloth.moveTo(rib - 12, y - 11);
        cloth.lineTo(rib + 12, y - 11);
        cloth.lineTo(rib + 2, y + 5);
        cloth.lineTo(rib - 2, y + 5);
        cloth.fill();
        cloth.fillStyle = "#ffe8be88";
        cloth.fillRect(rib - 1.5, y - 10, 3, 14);
      }
    // More fabric between the vent and the rib at either tip.
    if (i < 2 || i >= cellCount - 2) continue;
    const binding = cloth.createLinearGradient(0, height - 39, 0, height - 6);
    binding.addColorStop(0, "#702b11ab");
    binding.addColorStop(0.16, "#ffe1a6a4");
    binding.addColorStop(0.48, "#641d0ca8");
    binding.addColorStop(0.86, "#5b1d0fac");
    binding.addColorStop(1, "#ffbd7890");
    cloth.fillStyle = binding;
    cloth.beginPath();
    cloth.roundRect(rib + 4, height - 38, 56, 32, [8, 8, 7, 7]);
    cloth.fill();
    cloth.strokeStyle = "#ffd0a075";
    cloth.lineWidth = 1.1;
    cloth.stroke();
    // Leave the throat open below the reinforced leading edge. The camera
    // sees the rib and the shaded reverse of the upper skin through it.
    throat.beginPath();
    throat.roundRect(rib + 7, height - 35, 50, 25, [7, 7, 5, 5]);
    throat.fill();
  }
  // The reinforced ripstop grid and the weave under it share the cloth UVs.
  // Low contrast and mipmapping keep the weave from shimmering at a distance.
  for (const [layer, ink] of [
    [cloth, "#fff1d010"],
    [folds, "#e8e8e819"],
  ] as const) {
    layer.fillStyle = ink;
    for (let x = 2; x < width; x += 8) layer.fillRect(x, 0, 0.75, height);
    for (let y = 3; y < height; y += 9) layer.fillRect(0, y, width, 0.75);
  }
  for (const y of [35, height / 2 - 4, height / 2 + 4, height - 45]) {
    cloth.fillStyle = "#6b2b173a";
    cloth.fillRect(0, y - 1, width, 2);
    cloth.fillStyle = "#fff2d06b";
    for (let x = 1; x < width; x += 6) cloth.fillRect(x, y, 3, 0.85);
  }
  const material = new T.MeshStandardMaterial({
    map,
    bumpMap,
    alphaMap,
    bumpScale: 0.007,
    alphaTest: 0.45,
    side: T.DoubleSide,
    roughness: 0.59,
  });
  const slack = new T.Uniform(new T.Vector2());
  const open = new T.Uniform(new T.Vector2(1, 1));
  material.onBeforeCompile = (shader) => {
    shader.uniforms.clothSlack = slack;
    shader.uniforms.intakeOpen = open;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <bumpmap_pars_fragment>",
        `#include <bumpmap_pars_fragment>
        uniform vec2 clothSlack;
        uniform vec2 intakeOpen;
        float pleatHeight(vec2 uv, float looseness) {
          float cell = uv.x * ${cellCount.toFixed(1)};
          float seam = fract(cell);
          float positionInCell = min(seam, 1.0 - seam) * 2.0;
          float pocket = sin(3.14159 * seam);
          float hem = 1.0 - smoothstep(0.0, 0.24, abs(uv.y - 0.5));
          float creaseAngle = uv.y * 103.0 + positionInCell * 7.0 + floor(cell) * 2.4;
          float gather = sin(creaseAngle) + 0.24 * sin(creaseAngle * 2.0 + 1.2);
          return 0.017 * pocket * gather * (0.21 + hem) * (0.08 + looseness);
        }`,
      )
      .replace(
        "#include <alphatest_fragment>",
        `float panelSide = smoothstep(0.46, 0.54, vMapUv.x);
        float panelSlack = mix(clothSlack.x, clothSlack.y, panelSide);
        diffuseColor.a = mix(1.0, diffuseColor.a, mix(intakeOpen.x, intakeOpen.y, panelSide));
        if (!gl_FrontFacing) diffuseColor.rgb *= 0.24;
        #include <alphatest_fragment>`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        float fold = pleatHeight(vMapUv, panelSlack);
        normal = perturbNormalArb(-vViewPosition, normal, vec2(dFdx(fold), dFdy(fold)), faceDirection);
        diffuseColor.rgb *= 1.0 - 8.0 * max(0.0, -fold);`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        // Backlight dyes the lower skin. The internal rib and its reinforcing
        // tapes block a little more light than the cloth between the ribs.
        float bay = abs(fract(vMapUv.x * ${cellCount.toFixed(1)}) - 0.5) * 2.0;
        float ribShadow = smoothstep(0.82, 1.0, bay);
        float lowerSkin = 1.0 - smoothstep(0.42, 0.51, vMapUv.y);
        vec3 transmitted = vec3(0.092);
        #if NUM_DIR_LIGHTS > 0
          vec3 fromSun = directionalLights[0].direction;
          float facingAway = max(0.0, -dot(nonPerturbedNormal, fromSun));
          transmitted += directionalLights[0].color * (0.22 * facingAway * lowerSkin);
        #endif
        if (gl_FrontFacing) totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.93, 0.82)
          * transmitted * (1.0 - 0.39 * ribShadow) * (1.0 - 0.3 * panelSlack);`,
      );
  };
  return {
    material,
    update(s: Frame) {
      const tension = T.MathUtils.clamp(s.tension / 0.85, 0, 1);
      const drape = s.launch?.drape ?? 0;
      const slackAt = (fill: number, brake: number) =>
        T.MathUtils.clamp(
          (1 - fill) * 0.72 + (1 - tension) * 0.38 + brake * 0.48 + drape * 0.4,
          0,
          1,
        );
      slack.value.set(
        slackAt(s.inflation.left, s.canopy.left),
        slackAt(s.inflation.right, s.canopy.right),
      );
      open.value.set(
        T.MathUtils.smoothstep(s.inflation.left * (1 - drape), 0.22, 0.6),
        T.MathUtils.smoothstep(s.inflation.right * (1 - drape), 0.22, 0.6),
      );
    },
  };
}
