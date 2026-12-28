import * as T from "three";
import { areaInfo } from "../areas";
import type { Layers } from "./scenery";
import type { OrthoTiles } from "./ortho-tiles";
import { inside } from "../sim/area";
import { waterThreshold } from "../sim/area";
import { airShader, skyShader, type Atmosphere } from "./atmosphere";
import { slopeRelief, slopeShader } from "./slopes";
import { lakeShader } from "./lake";
import { forestShader } from "./vegetation";
import { distantShadowShader } from "./distant-shadows";
import { reliefTexture } from "./relief";

// The sky, terrain and field shaders share an sRGB palette. All noise is
// anchored in world space so turning the camera never moves clouds or trees.
const noise = `
float hash(vec2 p) {
  vec3 p3=fract(vec3(p.xyx)*.1031);
  p3+=dot(p3,p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z);
}
float noise(vec2 p) {
  vec2 i=floor(p),u=fract(p);
  u=u*u*(3.-2.*u);
  return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1)),u.x),u.y);
}
float fb(vec2 p) {
  mat2 turn=mat2(1.71,1.26,-1.26,1.71);
  float v=.52*noise(p);
  p=turn*p+9.;
  v+=.27*noise(p);
  p=turn*p+13.;
  return v+.14*noise(p)+.07*noise(turn*p);
}
`;
const output = `
  gl_FragColor=sRGBTransferEOTF(gl_FragColor);
  #include <colorspace_fragment>
`;
const shadowVertex = `
  #include <common>
  #include <shadowmap_pars_vertex>
`;
const cast = `
  vec4 worldPosition=vec4(position,1.);
  vec3 transformedNormal=normalMatrix*normal;
  #include <shadowmap_vertex>
  gl_Position=projectionMatrix*viewMatrix*worldPosition;
`;
const shadowFragment = `
  #include <common>
  uniform bool receiveShadow;
  #include <shadowmap_pars_fragment>
  #include <shadowmask_pars_fragment>
  ${distantShadowShader}
  float directLight(vec3 worldPoint){
    float farWeight=smoothstep(80.,108.,distance(cameraPosition,worldPoint));
    float light=farWeight>0. ? 1.-.78*wideShadow(worldPoint) : 1.;
    return mix(getShadowMask(),light,farWeight);
  }
`;

export function summerSky(air: Atmosphere, reflectionLevel?: number) {
  const mirrored = reflectionLevel !== undefined;
  return new T.Mesh(
    new T.SphereGeometry(34000, 32, 18),
    new T.ShaderMaterial({
      uniforms: { ...air, mirrorLevel: { value: reflectionLevel ?? 0 } },
      side: T.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 direction;
        void main(){
          direction=position*vec3(1.,${mirrored ? "-1." : "1."},1.);
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
          gl_Position.z=gl_Position.w;
        }`,
      fragmentShader:
        airShader +
        skyShader +
        `
        uniform float mirrorLevel;
        void main(){
          vec3 origin=cameraPosition;
          ${mirrored ? "origin.y=2.*mirrorLevel-origin.y;" : ""}
          gl_FragColor=vec4(summer(normalize(direction),origin),1.);
          ${mirrored ? "" : output}
        }`,
    }),
  );
}

const vary = `
  varying vec3 pos;
  varying vec3 norm;
  varying float wet;
  varying float shore;
  varying float beach;
  varying float relief;
`;

// Red measures the roof fraction for paved yards. In the shared survey
// area, green marks individual tree sites, even where an old tree has
// to be omitted to keep a road or approach clear. Mipmaps soften both.
function objectCover({ buildings, profiles, vegetation, ortho }: Layers) {
  const size = !buildings ? 1 : areaInfo(buildings.area)?.clouds ? 4096 : 2048;
  const trees = buildings && ortho?.length && vegetation?.trees;
  const stride = trees ? 2 : 1;
  const pixels = new Uint8Array(size * size * stride);
  if (buildings) {
    const [west, south, east, north] = buildings.coverage;
    const dx = (east - west) / size,
      dy = (north - south) / size;
    const hidden = new Set(Object.values(buildings.displayOmissions).flat());
    for (const { id, rings } of buildings.buildings) {
      if (hidden.has(id) || profiles?.underground.has(id)) continue;
      const xs = rings[0].map((p) => p[0]),
        ys = rings[0].map((p) => p[1]);
      const x0 = Math.floor((Math.min(...xs) - west) / dx),
        x1 = Math.ceil((Math.max(...xs) - west) / dx);
      const y0 = Math.floor((Math.min(...ys) - south) / dy),
        y1 = Math.ceil((Math.max(...ys) - south) / dy);
      for (let j = y0; j < y1; j++)
        for (let i = x0; i < x1; i++) {
          const x = west + (i + 0.5) * dx,
            y = south + (j + 0.5) * dy;
          if (
            inside(rings[0], x, y) &&
            !rings.some((r, k) => k > 0 && inside(r, x, y))
          )
            pixels[(j * size + i) * stride] = 255;
        }
    }
    if (trees) {
      for (const {
        point: [x, y],
      } of trees) {
        const i = Math.floor((x - west) / dx),
          j = Math.floor((y - south) / dy);
        if (i >= 0 && i < size && j >= 0 && j < size)
          pixels[(j * size + i) * stride + 1] = 255;
      }
    }
  }
  const cover = new T.DataTexture(
    pixels,
    size,
    size,
    trees ? T.RGFormat : T.RedFormat,
  );
  cover.generateMipmaps = true;
  cover.minFilter = T.LinearMipmapLinearFilter;
  cover.magFilter = T.LinearFilter;
  cover.needsUpdate = true;
  return cover;
}

function orthoTexture(ortho: NonNullable<Layers["ortho"]>[number]) {
  const map = new T.DataTexture(
    ortho.pixels,
    ortho.width,
    ortho.height,
    T.RGBAFormat,
  );
  // Premultiply on upload so mipmaps keep transparent edges colourless
  // without retaining a second full copy of the aerial imagery.
  map.premultiplyAlpha = true;
  map.colorSpace = T.NoColorSpace;
  map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.anisotropy = 8;
  map.needsUpdate = true;
  return map;
}

export function terrainMaterial(
  air: Atmosphere,
  layers: Layers,
  tiles: OrthoTiles | undefined,
  hasWater: boolean,
) {
  const photos = layers.ortho ?? [];
  // WebGL requires sampler array indices to be constant expressions.
  const photoPasses = photos.map(({ coverage, width }, i) => {
    const overview = tiles && (coverage[2] - coverage[0]) / width > 5;
    return `overlayPhoto(orthoMaps[${i}],orthoBounds[${i}],dx,dy,${overview ? ".05" : ".16"},photo,fidelity,mean);`;
  });
  if (tiles) {
    // Keep the sub-metre landing and launch photographs on top.
    const firstCloseup = photos.findIndex(
      ({ coverage, width }) => coverage[2] - coverage[0] < width,
    );
    photoPasses.splice(
      firstCloseup < 0 ? photos.length : firstCloseup,
      0,
      `float localWeight=1.-smoothstep(950.,1260.,length(pos.xz-cameraPosition.xz));
       if(localWeight>0.){
         // Fade the completed mosaic once, including at four-way joins.
         vec4 basePhoto=photo, baseMean=mean;
         float baseFidelity=fidelity;
         ${tiles.maps.map((_, i) => `overlayPhoto(tileMaps[${i}],tileBounds[${i}],dx,dy,1./30.,photo,fidelity,mean);`).join("\n")}
         photo=mix(basePhoto,photo,localWeight);
         mean=mix(baseMean,mean,localWeight);
         fidelity=mix(baseFidelity,fidelity,localWeight);
       }`,
    );
  }
  return new T.ShaderMaterial({
    lights: true,
    defines: {
      ORTHO_MAP_COUNT: photos.length,
      TILE_MAP_COUNT: tiles?.maps.length ?? 0,
    },
    uniforms: {
      ...T.UniformsUtils.clone(T.UniformsLib.lights),
      ...air,
      pilot: { value: new T.Vector3() },
      wing: { value: new T.Vector3() },
      span: { value: new T.Vector2() },
      mirror: { value: null },
      mirrorSize: { value: new T.Vector2() },
      surfaceDetail: { value: reliefTexture() },
      objectCover: { value: objectCover(layers) },
      plantCover: { value: null },
      surveyCover: { value: null },
      surveyBounds: {
        value: new T.Vector4(...(layers.vegetation?.coverage ?? [0, 0, 0, 0])),
      },
      orthoMaps: { value: photos.map(orthoTexture) },
      tileMaps: { value: tiles?.maps },
      tileBounds: { value: tiles?.bounds },
      orthoBounds: {
        value: photos.map(({ coverage }) => new T.Vector4(...coverage)),
      },
      plantRegion: { value: new T.Vector3(0, 0, 1) },
      blocks: {
        value: new T.Vector4(...(layers.buildings?.coverage ?? [0, 0, 0, 0])),
      },
      mappedRoutes: {
        value: new T.Vector4(...(layers.roads?.coverage ?? [0, 0, 0, 0])),
      },
    },
    vertexShader:
      shadowVertex +
      vary +
      `
      attribute float water;
      attribute vec2 bankDistance;
      attribute float illumination;
      void main(){
        pos=position;
        norm=normal;
        wet=water;
        shore=bankDistance.x;
        beach=bankDistance.y;
        relief=illumination;
        ${cast}
      }`,
    fragmentShader:
      vary +
      noise +
      `
      ${airShader}
      ${shadowFragment}
      uniform vec3 pilot;
      uniform vec3 wing;
      uniform vec2 span;
      uniform sampler2D mirror;
      uniform vec2 mirrorSize;
      uniform sampler2D surfaceDetail;
      uniform sampler2D objectCover;
      uniform sampler2D plantCover;
      uniform sampler2D surveyCover;
      uniform vec4 surveyBounds;
      uniform vec3 plantRegion;
      uniform vec4 blocks;
      uniform vec4 mappedRoutes;
      bool covered(vec4 bounds){
        vec2 en=vec2(pos.x,-pos.z);
        return all(greaterThan(en,bounds.xy))&&all(lessThan(en,bounds.zw));
      }

      #if ORTHO_MAP_COUNT > 0
        uniform sampler2D orthoMaps[ORTHO_MAP_COUNT];
        uniform vec4 orthoBounds[ORTHO_MAP_COUNT];
        #if TILE_MAP_COUNT > 0
          uniform sampler2D tileMaps[TILE_MAP_COUNT];
          uniform vec4 tileBounds[TILE_MAP_COUNT];
        #endif
        void overlayPhoto(sampler2D map,vec4 bounds,vec3 dx,vec3 dy,float border,inout vec4 photo,inout float fidelity,inout vec4 mean) {
          if(!covered(bounds))return;
          vec2 range=bounds.zw-bounds.xy;
          vec2 uv=(vec2(pos.x,-pos.z)-bounds.xy)/range;
          vec2 scale=vec2(1.,-1.)/range;
          vec4 layer=textureGrad(map,uv,dx.xz*scale,dy.xz*scale);
          // A broader transition hides changes of sharpness across small
          // high-resolution patches. The encoded mask still handles gaps.
          vec2 inset=min(uv,1.-uv);
          layer*=smoothstep(0.,border,min(inset.x,inset.y));
          vec2 cell=range/vec2(textureSize(map,0));
          // Compare exposure across a similar patch of ground in each layer.
          vec4 field=textureLod(map,uv,log2(48./cell.x));
          field=field.a>.01?field*(layer.a/field.a):layer;
          mean=mean*(1.-layer.a)+field;
          float sharpness=1.-smoothstep(.65,5.,max(cell.x,cell.y));
          fidelity=mix(fidelity,sharpness,layer.a);
          photo=photo*(1.-layer.a)+layer;
        }
        vec4 orthophoto(vec3 dx,vec3 dy,out float sharpness,out vec4 mean) {
          vec4 photo=vec4(0.);
          float fidelity=0.;
          mean=vec4(0.);
          ${photoPasses.join("\n")}
          sharpness=fidelity/max(.0001,photo.a);
          return photo;
        }
      #endif

      vec3 lakeReflection(vec2 distortion,float blur) {
        if(mirrorSize.x==0.)return vec3(.51,.68,.85);
        vec2 uv=gl_FragCoord.xy/mirrorSize;
        return textureLod(mirror,clamp(uv+distortion,0.,1.),blur).rgb;
      }

      // The same mottled pebble bed continues under the clear shallows.
      vec3 shingle(vec2 p,float pixel) {
        vec4 pebble = textureLod(surfaceDetail,p*.135,max(0.,log2(max(.01,68.*pixel))));
        float stone = .21*pebble.r+.09*pebble.a+.12*(pebble.b-.5);
        vec3 sand=vec3(.317,.337,.293)+stone+.16*(fb(p*.78)-.5);
        return sand+vec3(.067,.041,.01)*noise(p*.27);
      }
      ${lakeShader}
      ${forestShader}
      ${slopeRelief}

      vec3 hillside(float dist,float pixel,vec3 dx,vec3 dy) {
        float town=0.,yard=0.,treeSite=0.;
        bool surveyed=covered(blocks);
        if(surveyed){
          vec2 uv=(vec2(pos.x,-pos.z)-blocks.xy)/(blocks.zw-blocks.xy);
          // A texel spans about twice as much ground on the valley-wide
          // sheet. Keep the suppression of baked roofs local to each plot.
          float plotLod=alpineBase>0. ? .55 : 1.55;
          town=textureLod(objectCover,uv,plotLod+2.).r;
          vec2 nearby=textureLod(objectCover,uv,plotLod).rg;
          yard=nearby.r;
          treeSite=smoothstep(.005,.055,nearby.g);
        }
        ${slopeShader}
        if(surveyed){
          float paved=smoothstep(.15,.43,.72*town+.28*yard+.09*(tuft-.5));
          vec3 stone=vec3(.542,.492,.423)+.095*(fine-.5)+.07*(tuft-.5);
          ground=mix(ground,stone,paved);
          ground*=1.-.33*yard;
        }
        float sunlight=cloudShade(pos)*directLight(pos);
        vec3 direct=mix(vec3(1.10,.995,.812),vec3(1.47,.823,.413),warmth)*sun*sunlight;
        vec3 ambient=mix(vec3(.292,.335,.398),vec3(.385,.336,.414),warmth);
        vec3 colour=ground*(ambient+direct)*min(relief,1.08);
        colour+=vec3(.017,.034,.062)*(1.-sun);
        if(wet>-1.8) {
          float gravel=1.-smoothstep(.13,.64+.88*detail+.32*(fine-.5),-wet);
          gravel=max(gravel,(1.-smoothstep(.22,.96,-beach))*(1.-smoothstep(.72,1.8,-wet)));
          vec3 pebbles=shingle(p,pixel);
          float damp=1.-smoothstep(.04,.44+.1*tuft,-beach-.29*wet);
          damp=max(damp,.71*(1.-smoothstep(.02,.38,-beach)));
          colour=mix(colour,pebbles*mix(vec3(1.),vec3(.502,.762,.82),damp),gravel);
        }
        if(dist<360.) {
          float resolved=1.-smoothstep(.2,1.6,pixel);
          float grain=noise(p*vec2(1.53,2.1));
          colour+=(1.-smoothstep(160.,360.,dist))*resolved*.116*(grain-.5);
        }
        if(dist<85.){
          float nearField=1.-smoothstep(26.,85.,dist);
          float tufts=noise(p*vec2(5.,9.))+.48*noise(p*vec2(19.,34.));
          colour+=nearField*(.147*(tufts-.74)+.066*(fine-.5));
          vec2 shoe=p-pilot.xz;
          float contact=exp(-dot(shoe,shoe)*4.)*clamp(1.-abs(pos.y-pilot.y)*.5,0.,1.);
          float h=max(0.,wing.y-pos.y);
          vec2 offset=p-wing.xz+sunDir.xz*(h/sunDir.y);
          vec2 uv=vec2(dot(offset,span)/5.3,dot(offset,vec2(-span.y,span.x))/1.5);
          float shadow=(1.-smoothstep(.6,1.05+.1*h,length(uv)))*(1.-smoothstep(7.,16.,h));
          colour*=1.-nearField*(.46*contact+.3*shadow*(1.-step(1.5,quality)));
        }
        return colour;
      }

      void main(){
        vec3 ray=pos-cameraPosition;
        float dist=length(ray);
        // Take derivatives before the shoreline splits the fragment quad.
        vec3 dx=dFdx(pos),dy=dFdy(pos);
        float pixel=max(length(dx),length(dy));
        // Dry areas can spend the lake reflection sampler on aerial imagery.
        vec3 colour=${hasWater ? `wet>=${waterThreshold} ? lake(normalize(ray),pixel) :` : ""} hillside(dist,pixel,dx,dy);
        // Keep nearby slopes warm. Distant ridges merge into the skylight.
        float haze=hazeAmount(dist,warmth);
        vec3 mist=hazeColour(warmth);
        float forwardLight=pow(max(0.,dot(normalize(ray),sunDir)),7.);
        mist+=vec3(.296,.189,.107)*forwardLight;
        colour=mix(colour,mist,haze);
        float air=smoothstep(12200.,22400.,dist);
        colour=mix(colour,skyline(),air);
        gl_FragColor=vec4(colour,1.);
        ${output}
      }`,
  });
}

export function fieldMaterial(air: Atmosphere, pilot: T.IUniform<T.Vector3>) {
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    lights: true,
    polygonOffset: true,
    polygonOffsetUnits: -6,
    depthWrite: false,
    uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.lights), ...air, pilot },
    vertexShader:
      shadowVertex +
      `
      varying vec3 field;
      void main(){
        field=position;
        ${cast}
      }`,
    fragmentShader:
      shadowFragment +
      airShader +
      noise +
      `
      varying vec3 field;
      uniform vec3 pilot;
      void main(){
        vec2 p=field.xz;
        float stripe=sin(dot(p,vec2(.37,-.93))*1.12);
        float a=.26*fb(p*.19)+.085*noise(p*4.)+.042*stripe;
        vec3 grass=vec3(.36,.473,.123)+vec3(a,a,.43*a);
        grass*=mix(vec3(1.),vec3(.855,.663,.555),warmth)*(.43+.57*directLight(field)*cloudShade(field));
        vec2 shoe=p-pilot.xz;
        grass*=1.-.46*exp(-dot(shoe,shoe)*4.)*clamp(1.-abs(field.y-pilot.y)*.5,0.,1.);
        gl_FragColor=vec4(grass,1.);
        ${output}
      }`,
  });
}

// The roadside verge and the centre markings share the same ribbon
// so their placement is independent of the slope and camera distance.
export function roadMaterial(air: Atmosphere) {
  const attributes = `
    varying vec3 pos;
    varying vec3 norm;
    varying float wet;
    varying vec4 road;
  `;
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    lights: true,
    transparent: true,
    depthWrite: false,
    forceSinglePass: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.lights), ...air },
    vertexShader:
      shadowVertex +
      attributes +
      `
      attribute float water;
      attribute vec4 route;
      void main(){
        wet=water;
        pos=position;
        norm=normal;
        road=route;
        ${cast}
      }`,
    fragmentShader:
      attributes +
      noise +
      airShader +
      shadowFragment +
      `
      void main(){
        float halfWidth=road.w*.5;
        float offset=abs(road.x)*halfWidth;
        float edge=halfWidth-offset;
        float pixel=max(.01, max(length(dFdx(pos)),length(dFdy(pos))));
        float aa=min(.24,.43*pixel);
        if(wet>=${waterThreshold})discard;
        float grit=noise(pos.xz*4.9);
        float broad=noise(pos.xz*.65);
        float fine=1.-smoothstep(.15,1.2,pixel);
        float trace=road.y;
        float alpha=smoothstep(-aa,min(.18,.22*halfWidth)+aa,edge);
        vec3 base;
        if(road.z>2.5){
          base=road.z>4.5?vec3(.39,.397,.393):road.z>3.5?vec3(.50,.502,.49):vec3(.56,.535,.495);
          base+=.052*(broad-.5)+.086*(grit-.5)*fine;
          float rim=1.-smoothstep(.12-aa,.19+aa,edge);
          base=mix(base,vec3(.65,.608,.53),rim*.70);
          if(road.z>4.5 && road.w>=5.4) {
            float stripe=1.-smoothstep(.045-aa,.074+aa,offset);
            float border=1.-smoothstep(.055-aa,.085+aa,abs(edge-.33));
            float dash=smoothstep(.02,.09,fract(trace/7.))*(1.-smoothstep(.49,.54,fract(trace/7.)));
            base=mix(base,vec3(.88,.856,.76),fine*max(dash*stripe,border)*(.61+grit*.22));
          }
        } else {
          base=vec3(.706,.617,.501)+.105*(broad-.5)+.14*(grit-.5)*fine;
          if(road.z<.5){
            base=vec3(.636,.586,.525)+fine*.13*(fract(trace/.36)-.5);
          }else if(road.z>1.5){
            float wheel=abs(abs(road.x)-.55);
            base=mix(vec3(.475,.482,.328),base,1.-smoothstep(.12,.39,wheel));
          }else{
            alpha*=.92*smoothstep(-aa,.25,edge+.07*(grit-.5));
          }
        }
        float sun=max(0.,dot(normalize(norm+vec3(0.,.00001,0.)),sunDir));
        vec3 ambient=mix(vec3(.385,.435,.521),vec3(.388,.336,.414),warmth);
        vec3 light=mix(vec3(.95,.9,.78),vec3(1.43,.83,.44),warmth);
        vec3 color=base*(ambient+light*sun*cloudShade(pos)*directLight(pos));
        float haze=hazeAmount(distance(pos,cameraPosition),warmth);
        gl_FragColor=vec4(mix(color,hazeColour(warmth),haze),alpha);
        ${output}
      }`,
  });
}
