import * as T from "three";
import { waterThreshold } from "../sim/area";
import { hazeShader } from "./atmosphere";

type ReflectedBatch = {
  source: T.InstancedMesh;
  image: T.InstancedMesh;
  canopy: boolean;
};

// Use the main camera's full projection, including its view offset. Mirroring
// object transforms keeps Three's frustum culling valid without moving the eye.
export function mountainReflection(
  level: number,
  sky: T.Mesh,
  landscape: T.ShaderMaterial,
  source: T.Scene,
) {
  const scene = new T.Scene();
  scene.add(sky);
  // Raw texels in this target contain display RGB, including the sky shader.
  // Mipmaps supply the smooth, rough-water image seen from altitude.
  const target = new T.WebGLRenderTarget(1, 1, {
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  });
  const size = new T.Vector2();
  const mirror = new T.Matrix4().makeScale(1, -1, 1);
  mirror.setPosition(0, 2 * level, 0);
  const climate = {
    level: { value: level },
    sunDir: landscape.uniforms.sunDir,
    warmth: landscape.uniforms.warmth,
  };
  const relief = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: climate,
    vertexShader: `
      uniform vec3 sunDir;
      uniform float warmth;
      ${hazeShader}
      attribute float water;
      varying float wet;
      varying vec3 reflected;
      void main() {
        wet = water;
        vec4 p = modelMatrix * vec4(position, 1.);
        float light = max(0., dot(normal, sunDir));
        float crag = smoothstep(.16, .42, 1. - normal.y);
        vec3 trees = vec3(.082, .16, .098) + vec3(.195, .215, .044) * light;
        vec3 rock = vec3(.14, .16, .178) + vec3(.545, .493, .438) * light;
        float haze = hazeAmount(distance(p.xyz, cameraPosition), warmth);
        vec3 tone = mix(vec3(1.), vec3(1.11, .83, .67), warmth);
        reflected = mix(mix(trees, rock, crag) * tone, hazeColour(warmth), haze);
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: `
      varying float wet;
      varying vec3 reflected;
      void main() {
        if (wet >= ${waterThreshold}) discard;
        gl_FragColor = vec4(reflected, 1.);
      }`,
  });
  const appearance = new Map<T.Material, T.ShaderMaterial>();
  function proxyMaterial(original: T.Material, canopy: boolean) {
    const cached = appearance.get(original);
    if (cached) return cached;
    const painted =
      original instanceof T.MeshLambertMaterial ||
      original instanceof T.MeshStandardMaterial ||
      original instanceof T.MeshBasicMaterial;
    const tree = original instanceof T.ShaderMaterial ? original.uniforms : {};
    const material = new T.ShaderMaterial({
      defines: canopy ? { CANOPY: 1 } : {},
      side: T.DoubleSide,
      vertexColors: original.vertexColors,
      uniforms: {
        ...climate,
        paint: { value: painted ? original.color : new T.Color() },
        foliageLight: tree.foliageLight,
        foliageShade: tree.foliageShade,
        barkColour: tree.barkColour,
        leaf: tree.leaf,
      },
      vertexShader: `
        uniform vec3 paint;
        varying vec3 tint;
        varying vec3 point;
        varying vec3 outward;
        #ifdef CANOPY
          attribute vec2 surfaceTone;
          attribute vec2 sprayUV;
          varying vec2 foliage;
          varying vec2 cutout;
        #endif
        void main() {
          mat4 object = modelMatrix * instanceMatrix;
          mat3 basis = mat3(object);
          vec3 scaleSquared = vec3(dot(basis[0], basis[0]), dot(basis[1], basis[1]), dot(basis[2], basis[2]));
          vec4 vertex = object * vec4(position, 1.);
          point = vertex.xyz;
          outward = vec3(1., -1., 1.) * normalize(basis * (normal / max(vec3(.00001), scaleSquared)));
          tint = paint;
          #ifdef USE_INSTANCING_COLOR
            tint *= instanceColor;
          #endif
          #ifdef USE_COLOR
            tint *= color;
          #endif
          #ifdef CANOPY
            foliage = surfaceTone;
            cutout = sprayUV;
          #endif
          gl_Position = projectionMatrix * viewMatrix * vertex;
        }`,
      fragmentShader: `
        uniform float level;
        uniform float warmth;
        uniform vec3 sunDir;
        ${hazeShader}
        varying vec3 tint;
        varying vec3 point;
        varying vec3 outward;
        #ifdef CANOPY
          uniform vec3 foliageLight;
          uniform vec3 foliageShade;
          uniform vec3 barkColour;
          uniform sampler2D leaf;
          varying vec2 foliage;
          varying vec2 cutout;
        #endif
        void main() {
          if (point.y > level + .018) discard;
          float sunlit = max(0., dot(normalize(outward), sunDir));
          vec3 sunlight = mix(vec3(1., .91, .78), vec3(1.12, .74, .49), warmth);
          #ifdef CANOPY
            if (foliage.x > 1.5 && texture2D(leaf, cutout).g < .4) discard;
            vec3 leaves = mix(foliageShade, foliageLight, .22 + .78 * sunlit);
            vec3 colour = foliage.x < .5 ? barkColour * (.53 + .47 * sunlit) : leaves * tint * foliage.y;
            colour *= mix(vec3(1.), sunlight, .72);
          #else
            vec3 lit = tint * (vec3(.39, .46, .52) + sunlight * sunlit * .68);
            vec3 colour = sRGBTransferOETF(vec4(lit, 1.)).rgb;
          #endif
          float haze = hazeAmount(length(point - cameraPosition), warmth);
          gl_FragColor = vec4(mix(colour, hazeColour(warmth), haze), 1.);
        }`,
    });
    appearance.set(original, material);
    return material;
  }
  const batches: ReflectedBatch[] = [];
  const center = new T.Vector3();
  return {
    add(geometry: T.BufferGeometry) {
      const mesh = new T.Mesh(geometry, relief);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(mirror);
      scene.add(mesh);
    },
    collect() {
      source.updateMatrixWorld(true);
      source.traverse((object) => {
        if (
          !(object instanceof T.InstancedMesh) ||
          Array.isArray(object.material) ||
          object.material.transparent ||
          !object.count
        )
          return;
        const canopy = object.geometry.hasAttribute("surfaceTone");
        const selected =
          canopy ||
          object.userData.lakeReflection === true ||
          object.parent?.userData.lakeReflection === true ||
          object.parent?.name === "Lake villages";
        if (!selected) return;

        if (canopy) {
          if (!object.boundingSphere) object.computeBoundingSphere();
          const bound = object.boundingSphere!;
          center.copy(bound.center).applyMatrix4(object.matrixWorld);
          if (center.y - bound.radius > level + 135) return;
        }
        const image = new T.InstancedMesh(
          object.geometry,
          proxyMaterial(object.material, canopy),
          0,
        );
        image.matrixAutoUpdate = false;
        image.instanceMatrix = object.instanceMatrix;
        image.instanceColor = object.instanceColor;
        image.count = object.count;
        image.boundingSphere = object.boundingSphere;
        image.frustumCulled = object.frustumCulled;
        scene.add(image);
        batches.push({ source: object, image, canopy });
      });
    },
    draw(camera: T.Camera, renderer: T.WebGLRenderer) {
      renderer.getDrawingBufferSize(size);
      const quality = landscape.uniforms.quality.value as number;
      const scale = Math.min(
        0.32 + 0.085 * quality,
        (560 + 195 * quality) / Math.max(size.x, size.y),
      );
      target.setSize(
        Math.max(1, Math.round(size.x * scale)),
        Math.max(1, Math.round(size.y * scale)),
      );
      for (const { source: object, image, canopy } of batches) {
        image.visible = object.visible || canopy;
        if (canopy) {
          const bound = object.boundingSphere!;
          center.copy(bound.center).applyMatrix4(object.matrixWorld);
          image.visible =
            camera.position.distanceTo(center) - bound.radius <
            570 + quality * 480;
        }
        if (!image.visible) continue;
        image.count = object.count;
        image.geometry = object.geometry;
        image.matrix.multiplyMatrices(mirror, object.matrixWorld);
        image.matrixWorldNeedsUpdate = true;
      }
      sky.position.copy(camera.position);
      camera.updateWorldMatrix(true, false);
      const previous = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      try {
        renderer.render(scene, camera);
      } finally {
        renderer.setRenderTarget(previous);
      }
      landscape.uniforms.mirrorSize.value.copy(size);
      landscape.uniforms.mirror.value = target.texture;
    },
  };
}
