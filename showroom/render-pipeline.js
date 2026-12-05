import * as T from "./vendor/build/three.module.min.js";
import {GTAOPass} from "./vendor/examples/jsm/postprocessing/GTAOPass.js";
import {UnrealBloomPass} from "./vendor/examples/jsm/postprocessing/UnrealBloomPass.js";
import {FullScreenQuad} from "./vendor/examples/jsm/postprocessing/Pass.js";

const vertex=`varying vec2 uv0; void main(){uv0=uv;gl_Position=vec4(position.xy,0.,1.);}`;
const pass=(uniforms,fragmentShader)=>new T.ShaderMaterial({
  uniforms,vertexShader:vertex,fragmentShader:"varying vec2 uv0;\n"+fragmentShader,
  depthTest:false,depthWrite:false,toneMapped:false,blending:T.NoBlending
});
const target=(depthBuffer=false)=>new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthBuffer,
  minFilter:T.LinearFilter,magFilter:T.LinearFilter,generateMipmaps:false});

export function createComparison(renderer){
  const quad=new FullScreenQuad();
  // Snapshot the two displayed passes on the GPU so diagnostics retain the same
  // tone mapping, coverage and color encoding as the single-channel view.
  const material=pass({beauty:{value:null},diagnostic:{value:null},split:{value:.5},band:{value:0},size:{value:new T.Vector2()}},`
    uniform sampler2D beauty,diagnostic;
    uniform float split,band;
    uniform vec2 size;
    void main(){
      float left=max(0.,split-band*.5),right=min(1.,split+band*.5);
      vec2 pixel=gl_FragCoord.xy/size;
      gl_FragColor=mix(texture2D(beauty,pixel),texture2D(diagnostic,pixel),smoothstep(left,right,pixel.x));
    }`);
  quad.material=material;
  let width=0,height=0;
  const release=()=>{
    for(const key of ["beauty","diagnostic"])material.uniforms[key].value?.dispose();
  };
  return {
    capture(key){
      const canvas=renderer.domElement;
      if(canvas.width!==width||canvas.height!==height){
        release();
        width=canvas.width;height=canvas.height;
        material.uniforms.size.value.set(width,height);
        for(const layer of ["beauty","diagnostic"]){
          const snapshot=new T.FramebufferTexture(width,height);
          snapshot.minFilter=snapshot.magFilter=T.NearestFilter;
          material.uniforms[layer].value=snapshot;
        }
      }
      renderer.copyFramebufferToTexture(material.uniforms[key].value);
    },
    composite(split,band,viewWidth,viewHeight){
      material.uniforms.split.value=split;
      material.uniforms.band.value=band;
      const pixelRatio=renderer.getPixelRatio();
      const left=Math.floor(Math.max(0,split-band*.5)*width),right=Math.ceil(Math.min(1,split+band*.5)*width);
      const previousAutoClear=renderer.autoClear;
      renderer.setRenderTarget(null);
      renderer.setViewport(0,0,viewWidth,viewHeight);
      renderer.setScissor(left/pixelRatio,0,(right-left)/pixelRatio,height/pixelRatio);
      renderer.setScissorTest(true);
      renderer.autoClear=false;
      try{quad.render(renderer);}
      finally{renderer.autoClear=previousAutoClear;renderer.setScissorTest(false);}
    },
    dispose(){release();material.dispose();quad.dispose();}
  };
}

export function createPipeline(renderer,scene,camera){
  if(!renderer.extensions.has("EXT_color_buffer_float"))return null;
  const beauty=target(true),graded=target(),quad=new FullScreenQuad();
  const gtao=new GTAOPass(scene,camera,1,1);
  gtao.output=GTAOPass.OUTPUT.Off;
  const bloom=new UnrealBloomPass(new T.Vector2(1,1));
  const combine=pass({beauty:{value:beauty.texture},aoMap:{value:gtao.gtaoMap},amount:{value:0},contrast:{value:1},saturation:{value:1}},`
    uniform sampler2D beauty,aoMap; uniform float amount,contrast,saturation;
    void main(){
      vec3 c=texture2D(beauty,uv0).rgb;
      if(amount>0.0)c*=1.0-amount*clamp(1.0-texture2D(aoMap,uv0).r,0.0,.74);
      float l=dot(c,vec3(.2126,.7152,.0722));
      c=mix(vec3(l),c,saturation);
      c*=pow(max(l,.01)/.18,contrast-1.0);
      gl_FragColor=vec4(max(c,vec3(0)),1);
    }`);
  const output=pass({image:{value:graded.texture},toneMappingExposure:{value:1},curve:{value:0},texel:{value:new T.Vector2()}},`
    uniform sampler2D image; uniform int curve; uniform vec2 texel;
    #include <tonemapping_pars_fragment>
    vec3 display(vec3 v){
      if(curve==3)return AgXToneMapping(v);
      v*=toneMappingExposure;
      if(curve==1)return v/(1.0+max(dot(v,vec3(.2126,.7152,.0722)),0.0));
      if(curve==2)return clamp(v,0.0,1.0);
      const mat3 inputMatrix=mat3(vec3(.59719,.07600,.02840),vec3(.35458,.90834,.13383),vec3(.04823,.01566,.83777));
      const mat3 outputMatrix=mat3(vec3(1.60475,-.10208,-.00327),vec3(-.53108,1.10813,-.07276),vec3(-.07367,-.00605,1.07602));
      v=inputMatrix*(v/.6);
      return clamp(outputMatrix*((v*(v+.0245786)-.000090537)/(v*(.983729*v+.4329510)+.238081)),0.0,1.0);
    }
    float luma(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
    vec3 sampleColor(vec2 p){return display(texture2D(image,p).rgb);}
    void main(){
      vec3 c=sampleColor(uv0);
      vec3 n=sampleColor(uv0+vec2(0.,texel.y)),s=sampleColor(uv0-vec2(0.,texel.y));
      vec3 e=sampleColor(uv0+vec2(texel.x,0.)),w=sampleColor(uv0-vec2(texel.x,0.));
      float m=luma(c),mn=min(m,min(min(luma(n),luma(s)),min(luma(e),luma(w))));
      float mx=max(m,max(max(luma(n),luma(s)),max(luma(e),luma(w))));
      if(mx-mn>max(.035,mx*.16)){
        vec3 edge=abs(luma(n)-luma(s))>abs(luma(e)-luma(w))?(n+s)*.5:(e+w)*.5;
        c=mix(c,edge,.19);
      }
      gl_FragColor=vec4(c,1.0);
      #include <colorspace_fragment>
    }`);
  let width=0,height=0,small=false,aoEnabled=false;
  const draw=(material,destination)=>{
    renderer.setRenderTarget(destination);quad.material=material;quad.render(renderer);
  };
  return {
    resize(w,h,mobile){
      if(width===w&&height===h&&small===mobile)return;
      width=w;height=h;small=mobile;
      beauty.samples=mobile?0:Math.min(4,renderer.capabilities.maxSamples);
      beauty.setSize(w,h);graded.setSize(w,h);
      const ratio=mobile?.36:.62;
      gtao.setSize(Math.max(1,Math.round(w*ratio)),Math.max(1,Math.round(h*ratio)));
      gtao.updateGtaoMaterial({samples:mobile?8:16,screenSpaceRadius:true,radius:mobile?5:11,distanceFallOff:.95});
      gtao.updatePdMaterial({samples:mobile?6:12,radius:mobile?3:4});
      bloom.setSize(Math.max(1,Math.round(w*(mobile?.62:1))),Math.max(1,Math.round(h*(mobile?.62:1))));
      output.uniforms.texel.value.set(1/w,1/h);
    },
    render(options,{clipWidth,viewWidth,viewHeight,omitAO=[]}){
      renderer.setScissorTest(false);
      renderer.setRenderTarget(beauty);
      renderer.render(scene,camera);
      aoEnabled=options.ao>0;
      if(aoEnabled){
        const hidden=omitAO.filter(item=>item.visible);
        for(const item of hidden)item.visible=false;
        gtao.render(renderer,null,beauty);
        for(const item of hidden)item.visible=true;
      }
      combine.uniforms.amount.value=options.ao;
      combine.uniforms.contrast.value=options.contrast;
      combine.uniforms.saturation.value=options.saturation;
      draw(combine,graded);
      if(options.bloom>0){
        bloom.threshold=options.threshold;bloom.radius=options.radius;bloom.strength=options.bloom;
        bloom.render(renderer,null,graded,0,false);
      }
      output.uniforms.toneMappingExposure.value=options.exposure;
      output.uniforms.curve.value=options.tone==="agx"?3:options.tone==="neutral"?1:options.tone==="linear"?2:0;
      renderer.setRenderTarget(null);
      renderer.setViewport(0,0,viewWidth,viewHeight);
      renderer.setScissor(0,0,clipWidth,viewHeight);renderer.setScissorTest(true);
      draw(output,null);
      renderer.setScissorTest(false);
    },
    metrics:()=>({width,height,ao:aoEnabled,aoWidth:gtao.width,aoHeight:gtao.height,msaa:beauty.samples}),
    dispose(){beauty.dispose();graded.dispose();gtao.dispose();bloom.dispose();combine.dispose();output.dispose();quad.dispose();}
  };
}
