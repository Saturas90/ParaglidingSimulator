import * as T from "three";
import type { Atmosphere, Quality } from "./atmosphere";

// The HUD is a second canvas and never goes through the lens or the AO pass.
// The render target stores colour in sRGB, texture() returns linear RGB.
export function finishImage(renderer: T.WebGLRenderer, air: Atmosphere) {
  const size = new T.Vector2();
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const target = new T.WebGLRenderTarget(1, 1, {
    colorSpace: T.SRGBColorSpace,
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
  });
  const pixel = new T.Vector2(),
    sun = new T.Vector3(),
    clip = new T.Vector2();
  const uniforms = {
    image: { value: target.texture },
    depthImage: { value: target.depthTexture },
    pixel: { value: pixel },
    sunScreen: { value: sun },
    clip: { value: clip },
    warmth: air.warmth,
    quality: air.quality,
  };
  const filter = new T.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      varying vec2 screen;
      void main(){
        screen=uv;
        gl_Position=vec4(position.xy,0.,1.);
      }`,
    fragmentShader: `
      varying vec2 screen;
      uniform sampler2D image;
      uniform highp sampler2D depthImage;
      uniform vec2 pixel;
      uniform vec2 clip;
      uniform vec3 sunScreen;
      uniform float warmth;
      uniform float quality;
      float metres(vec2 pos){
        float depth=texture(depthImage,pos).x;
        return clip.x/(1.-depth*(1.-clip.x/clip.y));
      }
      float horizon(vec2 pos,float z,float radius){
        float delta=(z-metres(pos))/radius;
        return clamp(delta,-1.,1.)*(1.-smoothstep(1.,4.,abs(delta)));
      }
      float occlusion(){
        float z=metres(screen);
        if(z>900. || quality<1.5) return 0.;
        // Opposite samples cancel on a sloping plane. Bounded view-space
        // distance rejects silhouettes against a much farther background.
        float radius=clamp(z*pixel.y*5.,.012,2.1);
        vec2 shift=vec2(1.,0.);
        float sum=0.;
        int count=quality>2.5?8:4;
        for(int i=0;i<8;i++){
          if(i>=count) break;
          float span=2.+float(i)*.97;
          vec2 offset=shift*pixel*span;
          float gap=radius*span*.2;
          float h=horizon(screen-offset,z,gap)+horizon(screen+offset,z,gap);
          sum+=clamp(h-.12,0.,1.);
          shift=mat2(.383,.924,-.924,.383)*shift;
        }
        return sum/float(count)*(1.-smoothstep(380.,900.,z));
      }
      float brightness(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
      void main(){
        vec3 c=texture(image,screen).rgb;
        if(quality>.5) {
          // Limit the glow to small, bright specular features.
          vec2 r=1.85*pixel;
          vec3 adjacent=texture(image,screen+r).rgb+texture(image,screen-r).rgb+
            texture(image,screen+vec2(r.x,-r.y)).rgb+texture(image,screen+vec2(-r.x,r.y)).rgb;
          // Mild, bounded local contrast preserves fine roof and foliage
          // detail without bright outlines at high-contrast boundaries.
          c+=.16*clamp(c-.25*adjacent,vec3(-.055),vec3(.055));
          c+=.053*max(adjacent-vec3(2.42),vec3(0.));
          c*=1.-.39*occlusion();
        }
        if(sunScreen.z>.5) {
          vec2 delta=(screen-sunScreen.xy)*vec2(pixel.y/pixel.x,1.);
          float visibility=smoothstep(.999999,.9999999,texture(depthImage,sunScreen.xy).x)
             *smoothstep(.76,.985,brightness(texture(image,sunScreen.xy).rgb));
          float edge=min(min(sunScreen.x,sunScreen.y),min(1.-sunScreen.x,1.-sunScreen.y));
          c+=vec3(1.,.616,.314)*visibility*smoothstep(0.,.09,edge)*(.11*exp(-dot(delta,delta)*12.));
        }
        // A gentle film curve on the encoded signal, then sunlit warmth.
        vec3 film=sqrt(clamp(c,0.,1.));
        film=mix(film,film*film*(3.-2.*film),.24);
        c=film*film;
        c=mix(vec3(brightness(c)),c,1.045);
        c*=mix(vec3(1.),vec3(1.018,1.003,.968),smoothstep(.12,.7,brightness(c)));
        c*=mix(vec3(1.015,1.,.986),vec3(1.066,.959,.919),warmth);
        c=mix(c,vec3(.012,.024,.051),.062*(1.-smoothstep(.0,.32,brightness(c))));
        gl_FragColor=vec4(clamp(c,0.,1.),1.);
        #include <colorspace_fragment>
      }`,
  });
  scene.add(new T.Mesh(new T.PlaneGeometry(2, 2), filter));
  function configure(q: Quality) {
    const samples = Math.min(
      renderer.capabilities.maxSamples,
      q === "low" ? 0 : q === "medium" ? 2 : 4,
    );
    if (target.samples !== samples) {
      target.dispose();
      target.samples = samples;
    }
  }
  function draw(world: T.Scene, eye: T.PerspectiveCamera) {
    renderer.getDrawingBufferSize(size);
    target.setSize(size.x, size.y);
    pixel.set(1 / size.x, 1 / size.y);
    clip.set(eye.near, eye.far);
    renderer.setRenderTarget(target);
    try {
      renderer.render(world, eye);
    } finally {
      renderer.setRenderTarget(null);
    }
    sun.copy(air.sunDir.value).transformDirection(eye.matrixWorldInverse);
    const visible = sun.z < -0.001;
    if (visible) {
      sun.applyMatrix4(eye.projectionMatrix).multiplyScalar(0.5).addScalar(0.5);
    }
    sun.z = visible && sun.x > 0 && sun.x < 1 && sun.y > 0 && sun.y < 1 ? 1 : 0;
    renderer.render(scene, camera);
  }
  // Programs depend on the colour space of the target they draw into.
  function compile(part: T.Object3D, eye: T.Camera, world: T.Scene) {
    renderer.setRenderTarget(target);
    try {
      renderer.compile(part, eye, world);
      // Otherwise the request waits in the command buffer until the first draw.
      renderer.getContext().flush();
    } finally {
      renderer.setRenderTarget(null);
    }
  }
  return { compile, configure, draw };
}
