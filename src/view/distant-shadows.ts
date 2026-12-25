import * as T from "three";
import { airShader, type Atmosphere } from "./atmosphere";

// Only attenuate direct sunlight. Skylight and light bounced off the
// ground are still present on the shaded side of buildings.
function buildingLight(material: T.MeshLambertMaterial, air: Atmosphere) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, air);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        ${airShader}
        ${distantShadowShader}`,
      )
      .replace(
        "#include <shadowmap_pars_fragment>",
        `#include <shadowmap_pars_fragment>
        #include <shadowmask_pars_fragment>`,
      )
      .replace(
        "#include <lights_fragment_begin>",
        `// Leave the direct term unshadowed until the two maps are blended.
        #define receiveShadow false
        #include <lights_fragment_begin>
        #undef receiveShadow`,
      )
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        vec3 surfacePoint=cameraPosition-vViewPosition*mat3(viewMatrix);
        float farWeight=smoothstep(80.,108.,length(vViewPosition));
        // A normal offset prevents the coarse depth grid from forming
        // bands of self-shadow on sloping roof tiles at low sun angles.
        vec3 offset=normal*mat3(viewMatrix)*2.1;
        float nearby=farWeight<1. ? getShadowMask() : 1.;
        float distant=farWeight>0. ? 1.-.84*wideShadow(surfacePoint+offset) : 1.;
        reflectedLight.directDiffuse*=cloudShade(surfacePoint)*mix(nearby,distant,farWeight);`,
      );
  };
}

// The pilot's shadow camera covers just 220 m across. Keep a second,
// fixed view of the settlement from the sun, shared by terrain and roads.
// Only a change of sun direction or resolution requires another draw.
export function distantShadows(source: T.Scene, air: Atmosphere) {
  const town = source.getObjectByName("Mapped buildings");
  if (!town) return;
  const bounds = new T.Box3().setFromObject(town);
  if (bounds.isEmpty()) return;
  const center = bounds.getCenter(new T.Vector3());
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 16000);
  const solid = new T.MeshBasicMaterial({
    side: T.DoubleSide,
    colorWrite: false,
  });
  source.updateMatrixWorld(true);
  source.traverse((object) => {
    if (!(object instanceof T.InstancedMesh) || !object.count) return;
    let material: T.Material;
    if (object.parent === town || object.parent?.name === "Lake villages") {
      if (!object.castShadow) return;
      if (object.material instanceof T.MeshLambertMaterial)
        buildingLight(object.material, air);
      material = solid;
    } else if (
      object.geometry.hasAttribute("batchBounds") &&
      object.material instanceof T.ShaderMaterial
    ) {
      // The same atlas and instance buffer already hold the entire stand.
      // Choose the silhouette seen from the sun, independent of flight LOD.
      material = new T.ShaderMaterial({
        uniforms: object.material.uniforms,
        defines: { SUN_VIEW: 1 },
        vertexShader: object.material.vertexShader,
        fragmentShader: object.material.fragmentShader,
        side: T.DoubleSide,
        colorWrite: false,
      });
    } else return;
    const image = new T.InstancedMesh(object.geometry, material, 0);
    image.instanceMatrix = object.instanceMatrix;
    image.instanceColor = object.instanceColor;
    image.count = object.count;
    image.matrixAutoUpdate = false;
    image.matrix.copy(object.matrixWorld);
    image.frustumCulled = false;
    scene.add(image);
  });

  const direction = new T.Vector3();
  let renderedSize = 0;
  const target = new T.WebGLRenderTarget(1, 1, {
    format: T.RedFormat,
    minFilter: T.NearestFilter,
    magFilter: T.NearestFilter,
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
  });
  return (renderer: T.WebGLRenderer, warming = false) => {
    const quality = air.quality.value;
    if (quality < 2) {
      air.distantTexel.value = 0;
      return;
    }
    const size = Math.min(
      quality > 2 ? 4096 : 3072,
      renderer.capabilities.maxTextureSize,
    );
    const sun = air.sunDir.value;
    if (size !== renderedSize || !direction.equals(sun)) {
      target.setSize(size, size);
      camera.position.copy(center).addScaledVector(sun, 8000);
      camera.lookAt(center);
      camera.updateMatrixWorld();
      const box = bounds.clone().applyMatrix4(camera.matrixWorldInverse);
      const half = Math.max(2200, box.max.x + 180, box.max.y + 180);
      camera.left = camera.bottom = -half;
      camera.right = camera.top = half;
      camera.updateProjectionMatrix();
      const previous = renderer.getRenderTarget();
      renderedSize = 0;
      try {
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
      } finally {
        renderer.setRenderTarget(previous);
      }
      air.distantMatrix.value.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      );
      direction.copy(sun);
      // A warm-up only compiles, the depth map itself is still missing.
      renderedSize = warming ? 0 : size;
    }
    air.distantMap.value = target.depthTexture;
    air.distantTexel.value = 1 / size;
  };
}

export const distantShadowShader = `
  uniform sampler2D distantMap;
  uniform mat4 distantMatrix;
  uniform float distantTexel;
  float wideShadow(vec3 p) {
    if (distantTexel == 0.) return 0.;
    vec3 uv = (distantMatrix * vec4(p,1.)).xyz*.5+.5;
    vec2 inset = min(uv.xy,1.-uv.xy);
    float edge = smoothstep(0.,.027,min(inset.x,inset.y));
    if (edge <= 0. || uv.z<0. || uv.z>1.) return 0.;
    // Interpolate depth comparisons, never the depths across a silhouette.
    vec2 cell = uv.xy/distantTexel-.5;
    vec2 a = (floor(cell)+.5)*distantTexel;
    vec2 b = a+distantTexel;
    float depth = uv.z-.00004;
    vec4 projected = step(vec4(
      textureLod(distantMap,a,0.).x, textureLod(distantMap,vec2(b.x,a.y),0.).x,
      textureLod(distantMap,vec2(a.x,b.y),0.).x,textureLod(distantMap,b,0.).x
    ),vec4(depth));
    vec2 f = fract(cell);
    vec2 row = mix(projected.xz,projected.yw,f.x);
    return edge*mix(row.x,row.y,f.y);
  }
`;
