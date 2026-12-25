import * as T from "three";
import type { Frame } from "../sim/session";

// The material follows the parametrisation of foil(). Keep sewn tabs on the
// same ribs as the suspension forks, also when a panel folds underneath.
export const cellCount = 32;
export const brakeStations = [0.21875, 0.4375, 0.65625] as const;
export const lineRows = [14 / 16, 10 / 16];
const panelWidth = 64;
const height = 512;
const width = cellCount * panelWidth;

// Portion of the original profile thickness left by deform() at a
// partially folded rib, before any further loss of pressure at the ground.
export function foldedThickness(u: number, fill: number) {
  const hinge = 0.18 + 0.52 * fill;
  const outer = Math.max(0, (Math.abs(u) - hinge) / (1 - hinge));
  const crease = (1 - fill) * outer * (2 - outer);
  return 1 - 0.76 * crease;
}

// Ground contact can briefly unload and then shock-load the lines in a
// single tick. The air in a cell takes longer to escape. Let the remaining
// pressure carry the fabric through that impulse, without a render clock.
export function clothTension(s: Frame) {
  if (!s.travel.contact && !s.wingContact) return s.tension;
  const age = Math.max(s.travel.contact?.age ?? 0, s.wingContact?.age ?? 0);
  const retained = s.fill * (s.inflation.left + s.inflation.right) * 0.5;
  return T.MathUtils.lerp(
    retained,
    Math.min(1, s.tension),
    T.MathUtils.smoothstep(age, 0.09, 0.4),
  );
}

function canvasLayer() {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const layer = canvas.getContext("2d")!;
  const map = new T.CanvasTexture(canvas);
  map.anisotropy = 4;
  return { layer, map };
}

function randomSequence(seed: number) {
  return () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}

function ripstop() {
  const size = 64;
  const yarns = randomSequence(821);
  const warp = Array.from({ length: size }, () => yarns() - 0.5);
  const weft = Array.from({ length: size }, () => yarns() - 0.5);
  const pixels = new Uint8Array(size ** 2 * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const index = (x + y * size) * 4;
      // The heavier ripstop yarns lie over a finer alternating plain weave.
      const rib = Math.max(0, 1 - (x % 16) / 2, 1 - (y % 16) / 2);
      const crossing = ((Math.floor(x / 2) + Math.floor(y / 2)) % 2) * 2 - 1;
      const yarn = warp[x] * 0.8 + weft[y] * 0.7;
      pixels[index] = 128 + crossing * (30 + yarn * 14) + yarn * 43 - rib * 47;
      pixels[index + 1] = 128 + rib * 80 + yarn * 31 + crossing * 25;
      pixels[index + 3] = 255;
    }
  const map = new T.DataTexture(pixels, size, size);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

function clothRelief(
  cloth: CanvasRenderingContext2D,
  bumps: CanvasRenderingContext2D,
) {
  const dye = cloth.getImageData(0, 0, width, height);
  const normalHeight = bumps.createImageData(width, height);
  const random = randomSequence(169);
  for (let cell = 0; cell < cellCount; cell++) {
    const puckers = new Float32Array(panelWidth * height);
    // Cloth drawn into the trailing hem and rib seams forms broad valleys
    // with an adjacent raised shoulder. Taper both into the free skin.
    for (let i = 0; i < 16; i++) {
      const atHem = i < 11;
      const left = random() < 0.5;
      const origin = atHem
        ? height * 0.5 + (random() - 0.5) * 32
        : 35 + random() * (height - 72);
      const reach = 7 + random() * (atHem ? 31 : 25);
      const bend = atHem
        ? Math.sign(origin - height * 0.5) * (4 + random() * 32)
        : (random() - 0.5) * 56;
      const radius = 1.7 + random() * 3.2;
      const depth = 17 + random() * 38;
      for (let along = 0; along < reach; along++) {
        const t = along / reach;
        const x = left ? along : panelWidth - 1 - along;
        const middle = origin + bend * (0.25 * t + 0.75 * t * t);
        const amplitude = depth * Math.sin(Math.PI * t) * (1 - 0.55 * t);
        const breadth = radius * (1 - 0.34 * t);
        for (
          let y = Math.max(0, Math.floor(middle - breadth * 3));
          y < Math.min(height, middle + breadth * 3);
          y++
        ) {
          const offset = (y - middle) / breadth;
          puckers[x + y * panelWidth] +=
            amplitude *
            (0.65 * Math.exp(-1.5 * (offset - 1) ** 2) -
              Math.exp(-offset * offset));
        }
      }
    }

    const roll = 0.97 + random() * 0.046;
    const phase = random() * Math.PI * 2;
    const strength = 21 + random() * 12;
    for (let y = 0; y < height; y++) {
      const bias = Math.sin(y * 0.069 + phase);
      const light = Math.cos(y * 0.037 + phase);
      for (let x = 0; x < panelWidth; x++) {
        const index = (cell * panelWidth + x + y * width) * 4;
        const bay = Math.sin((Math.PI * (x + 0.5)) / panelWidth);
        const pucker = puckers[x + y * panelWidth];
        const coating =
          light * Math.cos(x * 0.09 + bias) +
          0.26 * Math.sin(x * 0.31 + y * 0.18 + phase);
        const shade =
          roll * (0.89 + 0.11 * Math.sqrt(bay)) +
          0.02 * coating +
          Math.max(0, pucker) * 0.0014 +
          Math.min(0, pucker) * 0.0032;
        for (let channel = 0; channel < 3; channel++)
          dye.data[index + channel] *= shade;
        const depth = 103 + bay * (strength + bias * 7) + pucker + 3 * coating;
        normalHeight.data[index] =
          normalHeight.data[index + 1] =
          normalHeight.data[index + 2] =
            depth;
        normalHeight.data[index + 3] = 255;
      }
    }
  }
  cloth.putImageData(dye, 0, 0);
  bumps.putImageData(normalHeight, 0, 0);
}

function stitchSkin(
  cloth: CanvasRenderingContext2D,
  throat: CanvasRenderingContext2D,
) {
  throat.fillStyle = "#fff";
  throat.fillRect(0, 0, width, height);
  throat.fillStyle = "#000";
  const seam = cloth.createLinearGradient(-3.6, 0, 3.6, 0);
  seam.addColorStop(0, "#2a140b00");
  seam.addColorStop(0.35, "#2a140b32");
  seam.addColorStop(0.49, "#2a140b44");
  seam.addColorStop(0.64, "#ad886a30");
  seam.addColorStop(1, "#ad886a00");
  const binding = cloth.createLinearGradient(0, height - 39, 0, height - 6);
  binding.addColorStop(0, "#3720166a");
  binding.addColorStop(0.14, "#b8835564");
  binding.addColorStop(0.42, "#55241087");
  binding.addColorStop(0.88, "#51261699");
  binding.addColorStop(1, "#d4824655");
  for (let i = 0; i < cellCount; i++) {
    const rib = i * panelWidth;
    cloth.save();
    cloth.translate(rib, 0);
    cloth.fillStyle = seam;
    cloth.fillRect(-3.6, 0, 7.2, height);
    cloth.fillStyle = "#cfab8f32";
    for (let y = 2; y < height; y += 3.8) cloth.fillRect(1.65, y, 0.84, 1.7);
    cloth.restore();
    if (i % 2)
      for (const row of lineRows) {
        const y = row * height;
        cloth.fillStyle = "#41221948";
        cloth.beginPath();
        cloth.moveTo(rib - 9.5, y - 10);
        cloth.quadraticCurveTo(rib, y - 13, rib + 9.5, y - 10);
        cloth.quadraticCurveTo(rib + 4, y + 1, rib + 2.2, y + 5.5);
        cloth.lineTo(rib - 2.2, y + 5.5);
        cloth.quadraticCurveTo(rib - 4, y + 1, rib - 9.5, y - 10);
        cloth.fill();
        cloth.strokeStyle = "#311b143f";
        cloth.lineWidth = 0.75;
        cloth.stroke();
        cloth.fillStyle = "#b886535e";
        cloth.fillRect(rib - 1.35, y - 8, 2.7, 13);
      }

    if (i < 2 || i >= cellCount - 2) continue;
    cloth.fillStyle = binding;
    cloth.beginPath();
    cloth.roundRect(rib + 4, height - 38, 56, 32, [8, 8, 7, 7]);
    cloth.fill();
    cloth.strokeStyle = "#9e63484d";
    cloth.lineWidth = 1;
    cloth.stroke();
    // Leave the throat open below the reinforced leading edge. The camera
    // sees the rib and the shaded reverse of the upper skin through it.
    throat.beginPath();
    throat.roundRect(rib + 7, height - 35, 50, 25, [7, 7, 5, 5]);
    throat.fill();
  }
  for (const y of [35, height / 2 - 4, height / 2 + 4, height - 45]) {
    cloth.fillStyle = "#43231339";
    cloth.fillRect(0, y - 0.9, width, 1.8);
    cloth.fillStyle = "#d5a77d4d";
    for (let x = 1; x < width; x += 5) cloth.fillRect(x, y, 2.3, 0.7);
  }
}

export function canopyCloth() {
  const { layer: cloth, map } = canvasLayer();
  const { layer: bumps, map: bumpMap } = canvasLayer();
  const { layer: throat, map: alphaMap } = canvasLayer();
  map.colorSpace = T.SRGBColorSpace;
  // Dye on the upper skin, trailing hem and lower skin, in UV order.
  const dye = cloth.createLinearGradient(0, 0, 0, height);
  for (const [stop, colour] of [
    [0, "#ed5b0d"],
    [0.15, "#f05508"],
    [0.36, "#f36b14"],
    [0.487, "#ed5a0e"],
    [0.5, "#b3320e"],
    [0.513, "#df4909"],
    [0.67, "#f3610d"],
    [0.85, "#f66d12"],
    [1, "#ed5b0d"],
  ] as const)
    dye.addColorStop(stop, colour);
  cloth.fillStyle = dye;
  cloth.fillRect(0, 0, width, height);
  // Each edge runs outward from the leading edge to the trailing hem and
  // on in the same direction across the lower skin. From behind the stripe
  // reads as one diagonal; the two skins only part at the inlet seam.
  for (const [leading, trailing, inlet, colour] of [
    [0.675, 0.8, 0.885, "#f9edd8"],
    [0.725, 0.85, 0.925, "#f26414"],
    [0.862, 0.885, 0.935, "#172a46"],
  ] as const) {
    cloth.fillStyle = colour;
    cloth.beginPath();
    cloth.moveTo(width, 0);
    cloth.lineTo(width * leading, 0);
    cloth.lineTo(width * trailing, height / 2);
    cloth.lineTo(width * inlet, height);
    cloth.lineTo(width, height);
    cloth.fill();
  }
  clothRelief(cloth, bumps);
  stitchSkin(cloth, throat);
  const weave = new T.Uniform(ripstop());
  const material = new T.MeshPhysicalMaterial({
    map,
    bumpMap,
    alphaMap,
    bumpScale: 0.009,
    alphaTest: 0.45,
    side: T.DoubleSide,
    roughness: 0.56,
    anisotropy: 0.37,
    specularIntensity: 0.84,
  });
  const slack = new T.Uniform(new T.Vector2());
  const open = new T.Uniform(new T.Vector2(1, 1));
  material.onBeforeCompile = (shader) => {
    shader.uniforms.clothSlack = slack;
    shader.uniforms.intakeOpen = open;
    shader.uniforms.ripstopWeave = weave;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 clothSpanAxis;
        varying vec3 clothUpAxis;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        clothSpanAxis = normalize(mat3(modelViewMatrix) * vec3(1.0, 0.0, 0.0));
        clothUpAxis = normalize(mat3(modelViewMatrix) * vec3(0.0, 1.0, 0.0));`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <bumpmap_pars_fragment>",
        `#include <bumpmap_pars_fragment>
        uniform vec2 clothSlack;
        uniform vec2 intakeOpen;
        uniform sampler2D ripstopWeave;
        varying vec3 clothSpanAxis;
        varying vec3 clothUpAxis;
        float pleatHeight(vec2 uv, float looseness) {
          float cell = uv.x * ${cellCount.toFixed(1)};
          float seam = fract(cell);
          float positionInCell = min(seam, 1.0 - seam) * 2.0;
          float pocket = smoothstep(0.0, 0.46, positionInCell);
          float hem = 1.0 - smoothstep(0.0, 0.24, abs(uv.y - 0.5));
          float phase = floor(cell) * 2.4;
          float creaseAngle = uv.y * 95.0 + positionInCell * positionInCell * 4.1 + phase;
          float gather = sin(creaseAngle + 0.6 * sin(uv.y * 34.0 + phase));
          return 0.011 * pocket * gather * (0.28 + hem) * (0.035 + looseness);
        }`,
      )
      .replace(
        "#include <lights_physical_fragment>",
        `#include <lights_physical_fragment>
        // Use the wing axes to follow the yarn direction across adjacent
        // triangles. Where the cap faces outboard the effect dies away.
        vec3 alongChord = cross(normal, clothSpanAxis);
        float projectedSpan = length(alongChord);
        float directionalCoating = smoothstep(0.06, 0.38, projectedSpan);
        vec3 chordFallback = cross(normal, clothUpAxis);
        material.anisotropyT = normalize(mix(chordFallback, alongChord, step(0.06, projectedSpan)));
        material.anisotropyB = cross(normal, material.anisotropyT);
        material.anisotropy *= directionalCoating;
        material.alphaT = mix(pow2(material.roughness), 1.0, pow2(material.anisotropy));`,
      )
      .replace(
        "#include <alphatest_fragment>",
        `float panelSide = smoothstep(0.46, 0.54, vMapUv.x);
        float panelSlack = mix(clothSlack.x, clothSlack.y, panelSide);
        float openCell = mix(intakeOpen.x, intakeOpen.y, panelSide);
        float outboard = abs(2.0 * vMapUv.x - 1.0);
        float delay = 0.43 * outboard * outboard;
        diffuseColor.a = mix(1.0, diffuseColor.a, smoothstep(delay, delay + 0.53, openCell));
        if (!gl_FrontFacing) diffuseColor.rgb *= 0.24;
        #include <alphatest_fragment>`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        // The small tile resolves individual yarns nearby and averages to
        // the coating colour and roughness in a mip level from flight view.
        vec2 yarn = texture2D(ripstopWeave, vMapUv * vec2(320.0, 160.0)).rg - 0.5;
        diffuseColor.rgb *= 1.0 + 0.23 * yarn.x;
        roughnessFactor += 0.26 * yarn.y;`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        float fold = pleatHeight(vMapUv, panelSlack);
        float footprint = max(${cellCount.toFixed(1)} * fwidth(vMapUv.x), 15.0 * fwidth(vMapUv.y));
        float resolved = 1.0 - smoothstep(0.08, 0.32, footprint);
        vec2 foldSlope = vec2(dFdx(fold), dFdy(fold)) * resolved;
        normal = perturbNormalArb(-vViewPosition, normal, foldSlope, faceDirection);
        diffuseColor.rgb *= 1.0 - 7.0 * max(0.0, -fold) * resolved;`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        // The sun filters through both skins. Seams, the folded hem, and
        // the inlet binding are thicker and transmit less than the bay.
        float cell = vMapUv.x * ${cellCount.toFixed(1)};
        float bay = abs(fract(cell) - 0.5) * 2.0;
        float ribShadow = smoothstep(0.66, 0.99, bay);
        float hemShadow = 1.0 - smoothstep(0.012, 0.038, abs(vMapUv.y - 0.5));
        float inletBand = 1.0 - smoothstep(0.026, 0.043, abs(vMapUv.y - 0.045));
        float inletShadow = inletBand * smoothstep(1.5, 2.0, min(cell, ${cellCount.toFixed(1)} - cell));
        float lowerSkin = 1.0 - smoothstep(0.42, 0.51, vMapUv.y);
        vec3 transmitted = vec3(0.045);
        #if NUM_DIR_LIGHTS > 0
          vec3 fromSun = directionalLights[0].direction;
          float backlight = max(0.0, -dot(normalize(mix(nonPerturbedNormal, normal, 0.28)), fromSun));
          transmitted += directionalLights[0].color * (backlight * mix(0.075, 0.28, lowerSkin));
        #endif
        float thinCloth = (1.0 - 0.45 * ribShadow) * (1.0 - 0.53 * max(hemShadow, inletShadow));
        if (gl_FrontFacing) totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.90, 0.75)
          * transmitted * thinCloth * (1.0 - 0.32 * panelSlack);`,
      );
  };
  return {
    material,
    update(s: Frame) {
      const tension = T.MathUtils.clamp(clothTension(s) / 0.85, 0, 1);
      const drape = s.launch?.drape ?? 0;
      const slackAt = (fill: number, brake: number) =>
        T.MathUtils.clamp(
          (1 - fill) * 0.72 + (1 - tension) * 0.38 + brake * 0.48 + drape * 0.4,
          0,
          1,
        );
      slack.value.set(
        slackAt(s.inflation.left * s.fill, s.canopy.left),
        slackAt(s.inflation.right * s.fill, s.canopy.right),
      );
      const pressure = s.fill * (1 - 0.55 * drape);
      open.value.set(s.inflation.left * pressure, s.inflation.right * pressure);
    },
  };
}
