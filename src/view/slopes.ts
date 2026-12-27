// World-space materials for the terrain shader. All masks affect colour only.
export const slopeRelief = `
  // Filtered height differences in metres per metre along a material plane.
  // The step follows the pixel footprint, so distant relief fades to its mean.
  vec2 groundRise(vec2 uv,float scale,vec2 dx,vec2 dy,float here) {
    dx*=scale;
    dy*=scale;
    float e=max(.0016,.7*max(length(dx),length(dy)));
    float u=textureGrad(surfaceDetail,uv+vec2(e,0.),dx,dy).g;
    float v=textureGrad(surfaceDetail,uv+vec2(0.,e),dx,dy).g;
    return vec2(u-here,v-here)*scale/e;
  }
  // Buttresses, beds and joints share a vertical plane. XY is the slope of
  // the combined relief, Z the exposure of the open faces between joints.
  vec4 wallRise(vec2 at,vec2 dx,vec2 dy,float pixel) {
    vec2 slope=vec2(0.);
    float open=0.;
    // Joints below a few pixels fade out, so skip their lookups entirely.
    float joints=1.-smoothstep(2.6,5.2,pixel);
    int octaves=joints>0.?3:2;
    for(int i=0;i<octaves;i++) {
      vec2 scale=i==0?vec2(.00105,.00036):i==1?vec2(.0031,.0044):vec2(.0112,.0171);
      float depth=i==0?17.:i==1?3.6:.82*joints;
      vec2 uv=at*scale+float(i)*.37,ux=dx*scale,uy=dy*scale;
      float e=max(i==0?.009:i==1?.0045:.0022,.7*max(length(ux),length(uy)));
      vec4 here=textureGrad(surfaceDetail,uv,ux,uy);
      float u=textureGrad(surfaceDetail,uv+vec2(e,0.),ux,uy).r;
      float v=textureGrad(surfaceDetail,uv+vec2(0.,e),ux,uy).r;
      slope+=vec2(u-here.r,v-here.r)*depth*scale/e;
      float exposed=.62*here.a+.76*(here.r-.25);
      open+=(i==0?.2:i==1?.8-.4*joints:.4*joints)*exposed;
    }
    return vec4(clamp(slope,-1.5,1.5),clamp(open,0.,1.),0.);
  }
`;
export const slopeShader = `
        vec2 p=pos.xz;
        vec3 n=normalize(norm);
        float facing=dot(n,sunDir);
        float sun=smoothstep(-.05,.94,facing);
        float detail=fb(p*.024);
        float pasture=fb(p*.0065+detail*.29);
        float tuft=fb(p*.112);
        float fine=textureGrad(surfaceDetail,p*.029,dx.xz*.029,dy.xz*.029).b;
        float meadow=smoothstep(.22,.74,.54*pasture+.29*detail+.17*tuft);
        vec3 grass=mix(vec3(.166,.272,.112),vec3(.438,.505,.24),meadow);
        grass+=vec3(.137,.121,.046)*(tuft-.49);
        float alpine=smoothstep(990.,1600.,pos.y);
        float bare=smoothstep(.50,.83,.5*detail+.31*tuft+.19*fine);
        grass=mix(grass,vec3(.51,.46,.294),bare*(.18+.17*alpine));

        // Canopy tone survives beyond individual trees and shades the floor
        // beneath a stand. Keep the mottling independent of the grass tint.
        // The four channels distinguish surveyed land, woods, olives and
        // vineyards. Filtering preserves small clearings in the distance.
        vec4 survey=vec4(0.);
        if(covered(surveyBounds)){
          vec2 uv=(vec2(p.x,-p.y)-surveyBounds.xy)/(surveyBounds.zw-surveyBounds.xy);
          vec2 scale=vec2(1.,-1.)/(surveyBounds.zw-surveyBounds.xy);
          survey=textureGrad(surveyCover,uv,dx.xz*scale,dy.xz*scale);
        }
        float forest=forestCover(pos)*(1.-survey.r)+survey.g;
        vec2 crownUV=(p+detail*9.)*.00265;
        vec4 cluster=textureGrad(surfaceDetail,crownUV,dx.xz*.00265,dy.xz*.00265);
        float leaves=textureGrad(surfaceDetail,p*.0077,dx.xz*.0077,dy.xz*.0077).g;
        float canopy=.21*detail+.54*cluster.g+.25*leaves;
        vec3 trees=mix(vec3(.077,.132,.066),vec3(.354,.436,.191),smoothstep(.17,.79,canopy));
        float forestFloor=forest*(.47+.53*smoothstep(110.,500.,dist));
        vec3 ground=mix(grass,trees,forestFloor);
        // Tie the near woodland floor and the paler cultivated terraces to
        // the planted rows. Blend out before the edge of the local map.
        vec2 plot=(vec2(p.x,-p.y)-plantRegion.xy)/plantRegion.z;
        float plots=1.-smoothstep(.415,.495,max(abs(plot.x),abs(plot.y)));
        vec2 cover=textureGrad(plantCover,plot+.5,dx.xz*vec2(1.,-1.)/plantRegion.z,dy.xz*vec2(1.,-1.)/plantRegion.z).rg*plots;
        vec3 orchard=mix(vec3(.274,.316,.145),vec3(.554,.48,.287),smoothstep(.24,.81,.65*tuft+.35*fine));
        float cultivated=max(survey.b+survey.a,cover.g*(1.-survey.r));
        ground=mix(ground,orchard,.67*cultivated);
        ground=mix(ground,vec3(.39,.381,.201)+.131*(tuft-.5),.64*survey.a);
        ground=mix(ground,vec3(.126,.157,.068)+.078*tuft,cover.r*(.36+.19*forest));

        // Broken limestone beds read across the slope. Vertical runoff
        // breaks the beds at a different scale and orientation.
        vec2 strike=vec2(dot(p,vec2(.88,.47)),pos.y+dot(p,vec2(.096,-.072)));
        float bedding=fb(strike*vec2(.014,.081)+vec2(0.,2.8*detail));
        float runoff=fb(strike*vec2(.081,.010)+vec2(.26*bedding,0.));
        vec2 wallUVx=vec2(p.x,strike.y*.55)*.0037+vec2(.062*detail,.009*bedding);
        vec2 wallUVz=vec2(p.y,strike.y*.58)*.0039+vec2(.058*detail,.008*runoff);
        vec3 strikeHeight=vec3(.096,1.,-.072);
        vec2 faceDx=vec2(dot(dx,strikeHeight)*.55,dot(dx,strikeHeight)*.58);
        vec2 faceDy=vec2(dot(dy,strikeHeight)*.55,dot(dy,strikeHeight)*.58);
        vec4 wallA=textureGrad(surfaceDetail,wallUVx,vec2(dx.x,faceDx.x)*.0037,vec2(dy.x,faceDy.x)*.0037);
        vec4 wallB=textureGrad(surfaceDetail,wallUVz,vec2(dx.z,faceDx.y)*.0039,vec2(dy.z,faceDy.y)*.0039);
        vec4 face=mix(wallA,wallB,smoothstep(.14,.86,abs(n.x)));
        float scree=smoothstep(.57,.84,.58*detail+.42*tuft);
        float exposure=1.-n.y+.215*(bedding-.5)+.22*(detail-.5)+.142*(face.r-.5);
        float cliff=smoothstep(.20,.363,exposure-.045*forest);
        if(alpineBase>0.) cliff=max(cliff,smoothstep(2350.,2750.,pos.y+190.*(detail-.5)));
        float fragments=scree*alpine*smoothstep(.09,.22,1.-n.y);
        float block=.35*face.r+.24*bedding+.25*runoff+.16*detail;
        vec3 rock=mix(vec3(.20,.203,.184),vec3(.79,.722,.611),smoothstep(.24,.737,block));
        rock*=.68+.36*smoothstep(.12,.77,face.a);
        rock=mix(rock,grass,.34*smoothstep(.58,.8,tuft)*smoothstep(.17,.37,n.y));
        ground=mix(ground,rock,max(cliff,fragments*.55));

        // Shape gullies, ledges and closed crowns below the elevation grid.
        // This tilts the shading normal only, never the displayed surface.
        float wall=max(cliff,fragments*.55);
        float chips=1.;
        vec3 lean=vec3(0.);
        if(quality>0. && dist>260. && forestFloor*(1.-wall)>.02) {
          // Two turned scales with uneven height avoid a woven pattern.
          const mat2 turn=mat2(.819,.574,-.574,.819);
          vec2 finer=turn*p*.0063+.08*detail;
          vec2 fdx=turn*dx.xz,fdy=turn*dy.xz;
          float small=textureGrad(surfaceDetail,finer,fdx*.0063,fdy*.0063).g;
          vec2 rise=3.3*groundRise(crownUV,.00265,dx.xz,dy.xz,cluster.g);
          rise+=1.9*(groundRise(finer,.0063,fdx,fdy,small)*turn);
          lean+=vec3(rise.x,0.,rise.y)*(.35+1.1*tuft)*forestFloor*(1.-wall)*smoothstep(260.,1100.,dist);
        }
        if(quality>0. && wall>.02) {
          float across=smoothstep(.14,.86,abs(n.x));
          float riseX=dot(dx,strikeHeight),riseY=dot(dy,strikeHeight);
          vec2 gx=vec2(dx.x,riseX),gy=vec2(dy.x,riseY);
          vec2 hx=vec2(dx.z,riseX),hy=vec2(dy.z,riseY);
          vec2 a=vec2(p.x,strike.y),b=vec2(p.y,strike.y);
          // Each plane is sampled only where it contributes.
          vec4 facetA=vec4(0.),facetB=vec4(0.);
          if(across<1.)facetA=wallRise(a+14.*detail,gx,gy,pixel);
          if(across>0.)facetB=wallRise(b+14.*detail,hx,hy,pixel);
          vec4 facet=mix(facetA,facetB,across);
          // Keep the side-on relief on steep walls. On the Dolomites'
          // photographed ledges, let the actual bedding and scree show.
          float reliefWeight=wall;
          if(alpineBase>0.) reliefWeight*=1.-.52*smoothstep(.22,.80,n.y);
          lean+=vec3(facetA.x*(1.-across),facet.y,facetB.x*across)*reliefWeight;
          chips=mix(1.,.70+.46*facet.z,reliefWeight);
        }
        lean-=n*dot(lean,n);
        float shaped=smoothstep(-.05,.94,dot(normalize(n-lean),sunDir));
        sun=mix(sun,shaped,smoothstep(.8,3.,-wet));

        #if ORTHO_MAP_COUNT > 0
          if(shore < -4. && wet < -.28) {
            float sharpness;
            vec4 mean;
            vec4 photo=orthophoto(dx,dy,sharpness,mean);
            float alpha=max(.0001,photo.a);
            vec3 source=photo.rgb/alpha;
            vec3 average=mean.rgb/alpha;
            const vec3 luma=vec3(.26,.64,.10);
            float value=dot(source,luma);
            float brightness=dot(average,luma);

            // The importer lifts cast shadows. Retain relief and local
            // contrast in the deepest remaining shade without lighting a
            // photographed blue shadow a second time.
            float shade=1.-smoothstep(.12,.39,brightness);
            float blue=smoothstep(.018,.09,average.b-average.r);
            float detailGain=clamp((value-brightness)/max(.18,brightness),-.48,.55);
            vec3 shaded=ground*(.94+.60*detailGain);
            vec3 lit=source*vec3(.955,1.,.93);
            float chroma=max(max(source.r,source.g),source.b)-min(min(source.r,source.g),source.b);
            float correction=max(.90*shade,.83*blue)*(1.-smoothstep(.17,.37,chroma));
            lit=mix(lit,shaded,correction);
            if(alpineBase>0.) {
              // Preserve local contrast in pale rock under direct summer light.
              lit+=vec3(.12*sharpness*clamp(value-brightness,-.18,.18));
              lit-=.44*max(lit-.59,vec3(0.));
            }

            // Match the footprint and its immediate surroundings. The
            // neighbourhood mask also catches displaced terracotta roofs
            // without treating the whole mountain as a settlement.
            float eaves=smoothstep(.018,.32,yard);
            float blockCover=smoothstep(.012,.13,town);
            float tile=smoothstep(.024,.095,source.r-source.g)*smoothstep(.045,.15,source.r-source.b);
            float roofs=max(eaves,blockCover*tile);
            // In these flights the darkest part of a cast shadow lies
            // about 3 m west and 1.5 m north of the object. Only reject
            // darker photo detail there, never the live shadow map.
            vec2 toCaster=vec2(3.,-1.5);
            float dark=smoothstep(.018,.105,brightness-value);
            if(surveyed){
              vec2 roofUV=(vec2(p.x,-p.y)+toCaster-blocks.xy)/(blocks.zw-blocks.xy);
              float caster=textureLod(objectCover,roofUV,.65).r;
              roofs=max(roofs,dark*smoothstep(.02,.38,caster));
            }
            vec3 paving=vec3(.57,.53,.45)+.10*(fine-.5)+.055*(tuft-.5);
            vec3 yardBase=mix(ground,paving,smoothstep(.015,.205,town+.25*yard));

            // Keep the colour of the field but take individual crown
            // footprints from the planted stand and rows. This prevents
            // two sets of trees and their shadows in gaps between rows.
            float rows=max(cultivated,cover.g);
            float stand=max(smoothstep(.018,.48,cover.r),forest*survey.r);
            // The broad footprint extends to both sides of each visible
            // crown. It covers the baked shadow as well as a displaced
            // sunlit crown, leaving the live sun free to change direction.
            float nearCrown=textureLod(plantCover,plot+.5,1.62).r*plots;
            float treesAround=smoothstep(.003,.084,nearCrown);
            float plants=max(max(.92*rows,.72*stand),max(treesAround*survey.r,treeSite));
            vec3 fieldBase=mix(ground*clamp(.65+.76*brightness,.77,1.15),average,.21);
            lit=mix(lit,fieldBase,plants);
            lit=mix(lit,yardBase,roofs);

            float photoWeight=mix(mix(.24,.50,sharpness),.90,smoothstep(14.,330.,dist));
            photoWeight*=1.-.38*max(forest,cultivated*.70);
            float steep=.62*wall*step(.5,quality);
            if(alpineBase>0.) {
              photoWeight=max(photoWeight,.70*sharpness*(1.-forest));
              steep*=1.-.72*smoothstep(.3,.78,n.y);
            }
            photoWeight*=mix(.40,1.,smoothstep(.23,.62,n.y))*(1.-steep);
            photoWeight*=smoothstep(4.,28.,-shore)*smoothstep(.28,2.4,-wet);
            ground=mix(ground,lit,photo.a*photoWeight);
          }
        #endif

        if(alpineBase>0.) {
          float drift=145.*(pasture-.5)+95.*(fine-.5);
          float snow=smoothstep(2870.,3210.,pos.y+drift+120.*n.z)*smoothstep(.48,.82,n.y);
          ground=mix(ground,vec3(.86,.91,.98)*(.88+.21*detail),snow);
        }
        ground*=chips;
        if(dist<2200.) {
          // Pebbles and open earth only resolve where the screen samples
          // their scale. Mipmaps filter the repeating scalar material maps.
          float resolved=1.-smoothstep(.22,2.1,pixel);
          if(quality>0. && resolved>0.) {
            vec4 crumbs=textureGrad(surfaceDetail,p*.071,dx.xz*.071,dy.xz*.071);
            float grit=smoothstep(.2,.82,crumbs.b);
            vec3 soil=mix(vec3(.246,.219,.151),vec3(.555,.493,.344),grit);
            float soilCover=bare*(1.-forest)*(1.-cliff)*resolved;
            ground=mix(ground,soil,soilCover*.38);
            ground*=1.+resolved*mix(.15*(crumbs.g-.49),.30*(crumbs.r-.55),cliff);
          }

          // Foot-worn contours emerge in open grass. A wider disturbed
          // verge blends into the pasture as the compacted centre fades.
          float band=(strike.y+19.*detail+6.*tuft)/61.;
          float track=61.*abs(fract(band+.5)-.5);
          float trackWidth=clamp(pixel*.6,.40,2.25);
          float line=(1.-smoothstep(.44,.55+trackWidth,track))*.45+
            (1.-smoothstep(.15,.43+trackWidth,track))*.55;
          float clearing=1.-smoothstep(.10,.57,forest);
          float trackMask=clearing*(1.-smoothstep(.08,.205,1.-n.y))*
            smoothstep(.49,.65,pasture)*smoothstep(215.,445.,pos.y)*
            (1.-smoothstep(720.,2200.,dist));
          vec3 worn=mix(vec3(.43,.377,.245),vec3(.62,.546,.383),fine);
          if(!covered(mappedRoutes))ground=mix(ground,worn,line*trackMask*.67*(1.-smoothstep(.01,.21,cover.r+cultivated)));
        }
`;
