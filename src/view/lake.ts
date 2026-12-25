export const lakeShader = `
  // Each component is measured in metres. Analytic slopes keep the waves
  // attached to the lake, and pixel coverage removes unresolved crests.
  vec2 waveSlope(vec2 p, vec2 heading, float wavelength, float speed, float amplitude, float pixel) {
    float k = 6.283185 / wavelength;
    float phase = k * (dot(p, heading) - speed * time);
    float resolved = 1. - smoothstep(.16, .64, pixel / wavelength);
    return -heading * (k * amplitude * cos(phase) * resolved);
  }

  vec3 lake(vec3 ray, float pixel) {
    vec3 up = vec3(0., 1., 0.);
    vec2 p = pos.xz;
    float speed = length(breeze);
    float windStrength = smoothstep(.22, 9.5, speed);
    // Gusts at the pilot weight independent wave trains. They must never
    // rotate lake coordinates or move the whole surface by wind * flight time.
    vec2 direction = normalize(vec2(.64, -.768));
    vec2 across = vec2(-direction.y, direction.x);
    vec2 wind = breeze / max(.22, speed);
    float along = dot(wind, direction);
    float crossWind = dot(wind, across);
    vec2 drift = p - time * .41 * direction;
    vec2 bands = vec2(dot(drift, direction), dot(drift, across));
    float windPatch = noise(bands * vec2(.005, .012)) - .5;
    float gust = mix(.7, 1.35, windPatch + .5);
    float depth = max(max(wet, 0.), max(shore, 0.) * mix(.052, .18, noise(p * .009)));
    float shoal = 1. - smoothstep(.8, 16., depth);
    float amplitude = (.54 + .46 * smoothstep(0., 3., depth)) * (.11 + 1.13 * windStrength) * gust;
    vec2 bend = vec2(noise(drift * .034 + 19.), noise(drift * .041 - 32.)) - .5;
    vec2 grouped = p + bend * 7.38;
    vec2 slope = waveSlope(grouped, direction, 5.2, 1.7, .105 * amplitude, pixel);
    slope += waveSlope(grouped, .9539 * direction + .3 * across, 3.43, 2.45, .057 * amplitude, pixel);
    slope += waveSlope(p - 3.69 * bend, .866 * direction - .5 * across, 2.03, 1.89, .055 * amplitude, pixel);
    if(windStrength>0.) {
      float swell=.24*amplitude*windStrength;
      slope+=waveSlope(grouped, direction, 14., 4.7, swell*max(along,0.), pixel);
      slope+=waveSlope(grouped, -direction, 14., 4.7, swell*max(-along,0.), pixel);
      slope+=waveSlope(grouped, across, 12., 4.3, swell*max(crossWind,0.), pixel);
      slope+=waveSlope(grouped, -across, 12., 4.3, swell*max(-crossWind,0.), pixel);
    }
    float fine = 1. - smoothstep(.28, 1.8, pixel);
    vec2 moving = bands - vec2(.54, -.18) * time;
    float crest = .5;
    if (fine > 0.) {
      vec2 ripple = vec2(noise(moving * vec2(.66, .32)), noise(moving * vec2(.51, .28) + 32.)) - .5;
      slope += fine * amplitude * (ripple.x * direction + ripple.y * across) * .17;
      if (quality > 0.) {
        vec2 capillary = moving * vec2(2.2, .92) - vec2(1.4, .11) * time;
        crest = noise(capillary + .71 * noise(capillary * .39));
        slope += fine * amplitude * (crest - .5) * .065 * direction;
      }
    }

    // Refract the visible pebble bed, then attenuate it by the path through
    // the water. Resolve the shore with the same signed contour as the land.
    vec3 waterNormal = normalize(vec3(slope.x, 1., slope.y));
    float incidence = max(0., dot(-ray, waterNormal));
    float reflectance = .026 + .70 * pow(1. - incidence, 4.7);
    float basin = noise(p * .0019) - .5;
    vec3 deepWater = mix(vec3(.026, .223, .339), vec3(.060, .301, .405), basin + .5);
    deepWater += vec3(.034, .068, .069) * (windPatch + .55 * dot(slope, across));
    vec3 water = mix(deepWater, vec3(.047, .415, .448), shoal * .9);
    float clarity = exp(-.51 * depth / max(.3, sqrt(incidence)));
    if (clarity > .021) {
      vec3 refracted = refract(ray, waterNormal, .7519);
      vec2 bedPoint = p + refracted.xz * depth / max(.36, -refracted.y);
      vec3 gravel = shingle(bedPoint, max(.035, pixel));
      float dapple = fine * (noise(bedPoint * .51 + slope * 4. - time * .18) - .5);
      gravel *= (.80 + .23 * cloudShade(pos)) * (1. + dapple * .2);
      vec3 throughWater = gravel * vec3(.54, .83, .91) + vec3(.002, .058, .078);
      water = mix(water, throughWater, .93 * clarity);
    }

    // The target depicts mirrored geometry through the main camera. A
    // perturbed bounce samples the corresponding nearby projection.
    vec3 reflectedShift = reflect(ray, waterNormal) - reflect(ray, up);
    reflectedShift.y = -reflectedShift.y;
    vec2 distortion = (mat3(viewMatrix) * reflectedShift).xy * vec2(.047, .041);
    vec3 reflections = lakeReflection(distortion, 0.);
    if (quality >= 2.) {
      vec2 blur = vec2(.0009, .00155) * mix(.5, 1.55, windStrength);
      reflections = .54 * reflections + .23 * (lakeReflection(distortion + blur, 0.) + lakeReflection(distortion - blur, 0.));
    }
    // From altitude one pixel covers many facets. Smear the mirror image
    // upright in the world instead of printing hard cloud edges on the lake.
    float rough = smoothstep(.12, 1.6, pixel) * mix(.35, 1., windStrength);
    if (quality > 0. && rough > 0.) {
      vec2 upright = normalize((mat3(viewMatrix) * up).xy + vec2(0., 1e-4));
      vec2 spread = .011 * rough * upright;
      vec3 smear = .4 * lakeReflection(distortion, 4.2 * rough);
      for (int i = 1; i <= 2; i++) {
        vec2 offset = distortion + spread * float(i);
        vec2 opposite = distortion - spread * float(i);
        smear += .15 * (lakeReflection(offset, 4.2 * rough) + lakeReflection(opposite, 4.2 * rough));
      }
      reflections = mix(reflections, smear, smoothstep(0., .2, rough));
    }
    reflections *= vec3(.68, .84, .93);
    water = mix(water, reflections, reflectance * (1. - .45 * clarity));

    // Unresolved facets maintain the sun path as the camera climbs. Near
    // water, glints follow individual wind-driven facets and capillary waves.
    vec3 halfLight = normalize(sunDir - ray);
    float highlight = max(0., dot(waterNormal, halfLight));
    float ph = mix(180., 68., windStrength);
    float sunPath = pow(max(0., dot(up, halfLight)), mix(72., 32., windStrength));
    float glitter = pow(highlight, ph) * (.13 + .63 * smoothstep(.44, .85, crest) * fine);
    float coarse = noise(bands * vec2(.105, .21) - time * .11);
    float distant = smoothstep(.6, 2.5, pixel) * (1. - smoothstep(6., 24., pixel));
    float streaks = distant * (smoothstep(.59, .93, coarse) - .16);
    float sparkle = .062 * sunPath + .32 * glitter + .11 * sunPath * streaks;
    float sunlight = cloudShade(pos);
    water *= .88 + .12 * sunlight;
    water += mix(vec3(1., .949, .824), vec3(1., .743, .517), warmth) * sunlight * sparkle;
    water += vec3(.48, .72, .85) * (.033 + .04 * windStrength) * streaks;
    if (beach < 1.65) {
      // Continue the bank's damp gravel across the threshold before the
      // tint and reflection develop. This feathers the jagged raster edge.
      float damp = 1. - smoothstep(.04, .44 + .1 * fb(p * .112), -beach - .29 * wet);
      damp = max(damp, .71 * (1. - smoothstep(.02, .38, -beach)));
      vec3 wetGravel = shingle(p, pixel) * mix(vec3(1.), vec3(.502, .762, .82), damp);
      float wash = 1. - smoothstep(.09 + .24 * noise(p * .24), 1.08 + .46 * noise(p * .1), beach);
      water = mix(water, wetGravel, wash);
      float lap = .15 + (.06 + .32 * windStrength) * sin(1.84 * time + 7. * noise(bands * .19));
      float swash = (1. - smoothstep(.023, .11, abs(beach - lap))) * smoothstep(.22, .76, crest);
      water = mix(water, vec3(.72, .83, .81), (.14 + .26 * windStrength) * swash * fine);
    }
    return water;
  }
`;
