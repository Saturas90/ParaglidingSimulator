import * as T from "three";

export const qualities = ["low", "medium", "high", "ultra"] as const;
export const times = ["morning", "noon", "evening"] as const;
export type Quality = (typeof qualities)[number];
export type Daytime = (typeof times)[number];

// All display passes use the same metre-based coordinates. The sky's noise
// volume tiles independently of the size and origin of the installed area.
function cloudTexture() {
  let seed = 2617;
  const n = 48;
  const field = Uint8Array.from(
    { length: n ** 3 },
    () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 24,
  );
  const texture = new T.Data3DTexture(field, n, n, n);
  texture.format = T.RedFormat;
  texture.wrapS = texture.wrapT = texture.wrapR = T.RepeatWrapping;
  texture.minFilter = texture.magFilter = T.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export const cloudCount = 18;
export function atmosphere() {
  return {
    quality: new T.Uniform(2),
    distantMatrix: new T.Uniform(new T.Matrix4()),
    distantMap: new T.Uniform<T.DepthTexture | null>(null),
    distantTexel: new T.Uniform(0),
    sunDir: new T.Uniform(new T.Vector3(-0.465, 0.714, 0.524).normalize()),
    warmth: new T.Uniform(0),
    time: new T.Uniform(0),
    breeze: new T.Uniform(new T.Vector2()),
    alpineBase: new T.Uniform(0),
    // Clouds that stand over thermals: position and size, half the length of
    // the band they form, and the condensation level of the day.
    plumes: new T.Uniform(
      Array.from({ length: cloudCount }, () => new T.Vector3(0, 0, -1)),
    ),
    bands: new T.Uniform(
      Array.from({ length: cloudCount }, () => new T.Vector2()),
    ),
    cloudLevel: new T.Uniform(0),
    cloudField: new T.Uniform(cloudTexture()),
  };
}
export type Atmosphere = ReturnType<typeof atmosphere>;

export function sunlight(
  scene: T.Scene,
  renderer: T.WebGLRenderer,
  sky: Atmosphere,
) {
  const sun = new T.DirectionalLight(0xffeed7, 2.4);
  const ambient = new T.HemisphereLight(0xfffafa, 0x9ca5c3, 2.1);
  scene.add(sun, sun.target, ambient);
  const shadow = sun.shadow;
  Object.assign(shadow.camera, {
    left: -110,
    right: 110,
    top: 110,
    bottom: -110,
    near: 1,
    far: 530,
  });
  shadow.camera.updateProjectionMatrix();
  shadow.bias = -0.00024;
  shadow.normalBias = 0.056;
  shadow.radius = 1.35;
  shadow.intensity = 0.7;
  renderer.shadowMap.type = T.PCFShadowMap;
  const right = new T.Vector3(),
    up = new T.Vector3(),
    target = sun.target.position;
  function configure(q: Quality, period: Daytime) {
    const morning = period === "morning",
      evening = period === "evening";
    const dir = sky.sunDir.value;
    if (morning) dir.set(0.86, 0.43, 0.28);
    else if (evening) dir.set(-0.98, 0.242, 0.085);
    else dir.set(-0.465, 0.714, 0.524);
    dir.normalize();
    sky.warmth.value = morning ? 0.55 : evening ? 1 : 0;
    sky.quality.value = qualities.indexOf(q);
    right.set(dir.z, 0, -dir.x).normalize();
    up.crossVectors(dir, right);
    sun.color.setHex(morning ? 0xffd2a6 : evening ? 0xffac68 : 0xffeed7);
    sun.intensity = evening ? 3.08 : 2.96;
    ambient.color.setHex(morning ? 0xe7ebff : evening ? 0xf3dded : 0xdeeaff);
    ambient.groundColor.setHex(evening ? 0x8c86ab : 0x9ca5c3);
    ambient.intensity = morning ? 1.78 : evening ? 1.41 : 1.84;
    scene.fog?.color.setHex(evening ? 0xb58d93 : morning ? 0x8c93ad : 0x6b92c5);
    sun.castShadow = renderer.shadowMap.enabled = sky.quality.value >= 2;
    const resolution = Math.min(
      q === "ultra" ? 3072 : 2048,
      renderer.capabilities.maxTextureSize,
    );
    if (shadow.mapSize.x !== resolution) {
      shadow.mapSize.setScalar(resolution);
      if (shadow.map) {
        shadow.map.dispose();
        shadow.map = null;
      }
    }
  }
  function follow(eye: T.Vector3) {
    target.copy(eye);
    // Snap only in the plane of the shadow map to avoid crawling edges.
    const spacing = 220 / shadow.mapSize.x;
    for (const axis of [right, up]) {
      const offset = target.dot(axis);
      target.addScaledVector(
        axis,
        Math.round(offset / spacing) * spacing - offset,
      );
    }
    sun.position.copy(target).addScaledVector(sky.sunDir.value, 265);
  }
  return { configure, follow };
}

// The same summer haze for the terrain, everything standing on it and the
// lake's mirror image, so no layer detaches from the slope in the distance.
export const hazeShader = `
  float hazeAmount(float metres,float glow){
    return 1.-exp(-metres*mix(.000058,.000088,glow));
  }
  vec3 hazeColour(float glow){
    return mix(vec3(.418,.572,.772),vec3(.656,.484,.527),glow);
  }
`;

export const airShader = `
  ${hazeShader}
  uniform vec3 sunDir;
  uniform float warmth;
  uniform float quality;
  uniform float time;
  uniform vec2 breeze;
  uniform vec3 plumes[${cloudCount}];
  uniform vec2 bands[${cloudCount}];
  uniform float cloudLevel;
  uniform highp sampler3D cloudField;
  uniform float alpineBase;
  #define baseHeight (cloudLevel > 0. ? cloudLevel : alpineBase > 0. ? alpineBase : 2580.)
  const float thickness=1300.;
  vec3 skyline() {
    return mix(vec3(.811,.884,.96),vec3(.997,.753,.554),warmth);
  }
  vec3 cloudPoint(vec3 p){
    // Slow prevailing drift above the valley, independent of the pilot's gusts.
    return vec3(p.xz-time*vec2(4.2,-1.7),p.y-baseHeight)/vec3(1440.,1440.,1180.)+vec3(5.17,8.36,.524);
  }
  float volume(vec3 p){
    vec3 i=floor(p),f=fract(p);
    return textureLod(cloudField,(i+f*f*(3.-2.*f)+.5)/48.,0.).r;
  }
  // Distance in metres to the nearest cumulus cell. A flat condensation
  // level cuts off the bottom while the top follows its turbulent updraft.
  float envelope(vec3 point){
    vec3 p=cloudPoint(point);
    // The clouds over the thermals replace the decorative layer. Both the
    // sky and ground shadows sample the same growing lobes.
    if(plumes[0].z>=0.){
      float gap=40000.;
      for(int i=0;i<${cloudCount};i++){
        float life=plumes[i].z;
        if(life<0.) break;
        vec2 delta=point.xz-plumes[i].xy;
        // A band of lift carries an elongated cloud.
        vec2 band=bands[i];
        delta-=band*clamp(dot(delta,band)/max(1.,dot(band,band)),-1.,1.);
        float h=point.y-baseHeight;
        float tower=length(vec3(delta,(h-170.*life)*1.12))-410.*life;
        float shelf=length(vec3(delta+vec2(110.,-65.),h*1.85))-355.*life;
        gap=min(gap,min(tower,shelf)+210.*(1.-life)*(1.-life));
      }
      if(gap>380.) return gap-185.;
      gap+=190.*(volume(p*7.)-.5)+95.*(volume(p*17.)-.5);
      if(quality>1.5) gap+=46.*(volume(p*36.)-.5);
      return max(gap,baseHeight-point.y+58.*(volume(p*14.)-.5));
    }
    vec2 grid=(point.xz-time*vec2(4.2,-1.7)-vec2(2020.,2470.))/4850.;
    vec2 id=floor(grid+.5);
    vec3 random=vec3(volume(vec3(id,2.)),volume(vec3(id,11.)),volume(vec3(id,17.)));
    vec2 centre=(grid-id)*4850.-(random.xy-.5)*1220.;
    float radius=795.+510.*random.z;
    vec3 local=vec3(centre.x,centre.y,(point.y-baseHeight-105.)*1.63);
    local.x*=.91;
    float gap=length(local)-radius;
    // Smaller satellite lobes break the outline of each cloud bank.
    vec3 lobe=local-vec3((random.y-.5)*1400.,(random.x-.5)*1380.,444.);
    gap=min(gap,length(lobe)-radius*.68);
    if(gap>690.) return gap-530.;
    gap+=680.*(volume(p*2.85)-.5)+414.*(volume(p*6.37)-.5);
    if(gap<320.) {
      gap+=191.*(volume(p*13.9)-.5)+117.*(volume(p*28.5)-.5);
      if(quality>1.5) gap+=46.*(volume(p*63.)-.5)+23.*(volume(p*125.)-.5);
    }
    return max(gap,baseHeight-point.y+188.*(volume(p*4.)-.5)+89.*(volume(p*12.)-.5));
  }
  float cloudShade(vec3 point){
    vec3 projected=point+sunDir*max(0.,(baseHeight+285.-point.y)/sunDir.y);
    return .625+.375*smoothstep(-260.,285.,envelope(projected));
  }
`;

export const skyShader = `
  varying vec3 direction;
  vec3 summer(vec3 d,vec3 origin) {
    float h=max(0.,d.y);
    float light=max(0.,dot(d,sunDir));
    vec3 high=mix(vec3(.084,.357,.716),vec3(.167,.248,.497),warmth);
    vec3 blue=mix(skyline(),high,1.-exp(-h*4.86));
    vec3 solar=mix(vec3(1.,.876,.731),vec3(1.,.579,.213),warmth);
    blue+=solar*(.16*pow(light,5.)+.36*pow(light,118.)+.7*pow(light,2100.));
    blue=mix(blue,vec3(1.,1.,.96),smoothstep(.999944,.99998,light));
    if(h<.018 || origin.y>=baseHeight+thickness) return blue;

    float first=max(0.,(baseHeight-origin.y)/h);
    float last=min(33000.,(baseHeight+thickness-origin.y)/h);
    if(last<=first) return blue;
    int count=quality<.5?11:quality<1.5?17:quality<2.5?27:42;
    vec3 cloud=vec3(0.);
    float transmittance=1.;
    float t=first;
    for(int i=0;i<42;i++){
      if(i>=count || t>=last || transmittance<.018) break;
      vec3 point=origin+d*t;
      float gap=envelope(point);
      float stride=clamp(abs(gap)*.57,quality>1.5?39.:74.,1450.);
      t+=stride;
      if(gap>54.) continue;
      float amount=1.-smoothstep(-128.,54.,gap);
      float height=clamp((point.y-baseHeight)/thickness,0.,1.);
      float exposed=smoothstep(-95.,187.,envelope(point+sunDir*175.));
      float rim=smoothstep(-33.,48.,gap)*exposed;
      float folds=volume(cloudPoint(point)*7.4)-.5;
      float lit=clamp(.105+.72*height+.654*exposed+.215*folds,0.,1.);
      vec3 underside=mix(vec3(.577,.662,.813),vec3(.456,.38,.486),warmth);
      vec3 cotton=mix(underside,vec3(1.,.982,.94)*mix(vec3(1.),solar,.7*warmth),lit);
      cotton+=solar*(.16*rim+.104*pow(light,14.));
      float extinction=(1.-exp(-amount*stride*.009))*(1.-smoothstep(10500.,24500.,t));
      cloud+=transmittance*extinction*cotton;
      transmittance*=1.-extinction;
    }
    float visibility=smoothstep(.023,.126,h)*(1.-smoothstep(11600.,32000.,first));
    return mix(blue,blue*transmittance+cloud,visibility);
  }
`;
