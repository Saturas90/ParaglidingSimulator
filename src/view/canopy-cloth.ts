import * as T from "three";
import type { Frame } from "../sim/session";

// The material follows the parametrisation of foil(). Keep sewn tabs on the
// same ribs as the suspension forks, also when a panel folds underneath.
export const cellCount = 32;
export const lineRows = [14 / 16, 10 / 16];
const panelWidth = 64;
const height = 512;

function canvasLayer(scale = 1) {
  const canvas = document.createElement("canvas");
  canvas.width = cellCount * panelWidth * scale;
  canvas.height = height * scale;
  const layer = canvas.getContext("2d")!;
  const map = new T.CanvasTexture(canvas);
  map.anisotropy = 4;
  return { layer, map };
}

export function canopyCloth() {
  const { layer: cloth, map } = canvasLayer();
  const { layer: folds, map: bumpMap } = canvasLayer();
  const { layer: throat, map: alphaMap } = canvasLayer(0.5);
  map.colorSpace = T.SRGBColorSpace;
  const width = cellCount * panelWidth;
  throat.scale(0.5, 0.5);
  throat.fillStyle = "#fff";
  throat.fillRect(0, 0, width, height);
  throat.fillStyle = "#000";
  let seed = 169;
  const random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  // Broad, cut panels of coloured ripstop. The diagonal sweeps continuously
  // over the nose and around to the lower skin.
  const dye = cloth.createLinearGradient(0, 0, 0, height);
  for (const [stop, colour] of [
    [0, "#ff6a0a"],
    [0.12, "#fa5208"],
    [0.32, "#fb5906"],
    [0.49, "#f84802"],
    [0.5, "#ac2409"],
    [0.51, "#dc340a"],
    [0.68, "#f94d08"],
    [0.86, "#ff5b0c"],
    [1, "#ff6a0a"],
  ] as const)
    dye.addColorStop(stop, colour);
  cloth.fillStyle = dye;
  cloth.fillRect(0, 0, width, height);
  for (const [x, colour] of [
    [0.865, "#fff3d8"],
    [0.923, "#192e50"],
  ] as const) {
    cloth.fillStyle = colour;
    cloth.beginPath();
    cloth.moveTo(width, 0);
    for (let y = 0; y <= height; y++) {
      cloth.lineTo(
        width * (x - 0.033 * Math.cos((y * 2 * Math.PI) / height)),
        y,
      );
    }
    cloth.lineTo(width, height);
    cloth.fill();
  }
  cloth.fillStyle = "#182b4b";
  cloth.fillRect(0, 0, 10, height);
  folds.fillStyle = "#909090";
  folds.fillRect(0, 0, width, height);
  const relief = folds.createLinearGradient(0, 0, panelWidth, 0);
  const shadow = cloth.createLinearGradient(0, 0, panelWidth, 0);
  for (const [t, h, colour] of [
    [0, 20, "#3d110f88"],
    [0.033, 74, "#6b120d51"],
    [0.095, 128, "#6f160c27"],
    [0.25, 169, "#6f160c0c"],
    [0.56, 198, "#ffdb8804"],
    [0.79, 174, "#ffe18916"],
    [0.93, 126, "#ffe3910a"],
    [0.985, 57, "#6d16113a"],
    [1, 20, "#3d110f88"],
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
    // Tension creases: short tapering folds from the rib, longer gathers
    // converging on the trailing hem and around the loading tabs.
    for (let j = 0; j < 68; j++) {
      const side = random() < 0.5 ? 1 : -1;
      const edge = j < 28;
      const x = (i + (side > 0 ? 0 : 1)) * panelWidth;
      const y = edge ? height * 0.5 + (random() - 0.5) * 68 : random() * height;
      const dx = side * (4 + random() ** 2 * 43);
      const dy =
        (edge ? Math.sign(y - height * 0.5) : random() - 0.5) *
        (3 + random() * 32);
      for (const ctx of [cloth, folds]) {
        ctx.fillStyle = ctx === cloth ? "#42180013" : "#20202068";
        ctx.beginPath();
        ctx.moveTo(x, y - 1.6);
        ctx.quadraticCurveTo(x + dx * 0.44, y + dy * 0.23, x + dx, y + dy);
        ctx.quadraticCurveTo(x + dx * 0.41, y + dy * 0.28, x, y + 1.6);
        ctx.fill();
        ctx.strokeStyle = ctx === cloth ? "#fff1c621" : "#fefefe59";
        ctx.lineWidth = 0.85;
        ctx.stroke();
      }
    }
    const rib = i * panelWidth;
    cloth.fillStyle = "#631f1429";
    cloth.fillRect(rib, 0, 1.8, height);
    cloth.fillStyle = "#fff1cd54";
    for (let y = 1; y < height; y += 6) cloth.fillRect(rib + 1, y, 1, 3);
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
    if (i === 0 || i === cellCount - 1) continue;
    const lip = cloth.createLinearGradient(0, height - 25, 0, height - 4);
    lip.addColorStop(0, "#27171bea");
    lip.addColorStop(0.7, "#682211ec");
    lip.addColorStop(1, "#301317ec");
    cloth.fillStyle = lip;
    cloth.beginPath();
    cloth.roundRect(rib + 5, height - 24, 54, 18, [9, 9, 3, 3]);
    cloth.fill();
    cloth.strokeStyle = "#ffe0a49c";
    cloth.lineWidth = 1.5;
    cloth.stroke();
    // Leave the throat open below the reinforced leading edge. The camera
    // sees the rib and the shaded reverse of the upper skin through it.
    throat.beginPath();
    throat.roundRect(rib + 8, height - 23, 48, 12, [7, 7, 3, 3]);
    throat.fill();
  }
  for (const y of [2, 42, height / 2, height - 31]) {
    cloth.fillStyle = "#54100832";
    cloth.fillRect(0, y - 1.5, width, 3);
    cloth.fillStyle = "#fff4c35c";
    cloth.fillRect(0, y + 1, width, 0.9);
  }
  const material = new T.MeshStandardMaterial({
    map,
    bumpMap,
    alphaMap,
    bumpScale: 0.018,
    alphaTest: 0.45,
    side: T.DoubleSide,
    roughness: 0.67,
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
          return 0.021 * pocket * gather * (0.32 + hem) * (0.08 + looseness);
        }`,
      )
      .replace(
        "#include <alphatest_fragment>",
        `float panelSide = smoothstep(0.46, 0.54, vMapUv.x);
        float panelSlack = mix(clothSlack.x, clothSlack.y, panelSide);
        diffuseColor.a = mix(1.0, diffuseColor.a, mix(intakeOpen.x, intakeOpen.y, panelSide));
        if (!gl_FrontFacing) diffuseColor.rgb *= 0.37;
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
        float ribShadow = smoothstep(0.66, 1.0, bay);
        vec3 transmitted = vec3(0.12);
        #if NUM_DIR_LIGHTS > 0
          vec3 fromSun = directionalLights[0].direction;
          float facingAway = max(0.0, -dot(nonPerturbedNormal, fromSun));
          transmitted += directionalLights[0].color * (0.18 * facingAway);
        #endif
        if (gl_FrontFacing) totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.84, 0.7)
          * transmitted * (1.0 - 0.56 * ribShadow) * (1.0 - 0.3 * panelSlack);`,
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
