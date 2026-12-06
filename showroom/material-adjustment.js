import * as T from "./vendor/build/three.module.min.js";
import {materialDefaults} from "./quality-settings.js";

const cap=(n,min=0,max=1)=>Math.max(min,Math.min(max,n));
const properties=["metalness","roughness","aoMapIntensity","emissiveIntensity","specularIntensity","clearcoat","transmission","ior"];
const mapKey={metal:"metalnessMap",rough:"roughnessMap",normal:"normalMap",emission:"emissiveMap",base:"map",ao:"aoMap"};
const statistics=new WeakMap();
function distribution(texture,index){
  const image=texture?.image;
  if(!image||!(image.width&&image.height))return null;
  if(!statistics.has(image)){
    try{
      const canvas=document.createElement("canvas");canvas.width=canvas.height=24;
      const ctx=canvas.getContext("2d",{willReadFrequently:true});
      if(image.data&&image.data instanceof Uint8Array&&image.data.length===image.width*image.height*4){
        const source=document.createElement("canvas");source.width=image.width;source.height=image.height;
        source.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(image.data),image.width,image.height),0,0);
        ctx.drawImage(source,0,0,24,24);
      }else ctx.drawImage(image,0,0,24,24);
      const pixels=ctx.getImageData(0,0,24,24).data;
      statistics.set(image,[0,1,2,3].map(i=>{
        const samples=Array.from({length:576},(_,p)=>(i<3?pixels[p*4+i]:Math.max(pixels[p*4],pixels[p*4+1],pixels[p*4+2]))/255).sort((a,b)=>a-b);
        return {p10:samples[57],median:samples[288],p90:samples[518],p99:samples[570]};
      }));
    }catch{statistics.set(image,null);}
  }
  return statistics.get(image)?.[index]||null;
}
export const materialDescription=material=>({
  name:material.name,metalness:material.metalness,roughness:material.roughness,normal:material.normalScale?.x,
  emissive:material.emissive?"#"+material.emissive.getHexString():undefined,emissiveIntensity:material.emissiveIntensity,
  ao:material.aoMapIntensity,specular:material.specularIntensity,baseColor:material.color?"#"+material.color.getHexString():undefined,
  clearcoat:material.clearcoat,transmission:material.transmission,ior:material.ior,
  maps:Object.fromEntries(Object.entries(mapKey).map(([kind,key])=>[kind,Boolean(material[key])])),
  distribution:{metallic:distribution(material.metalnessMap,2),roughness:distribution(material.roughnessMap,1),emission:distribution(material.emissiveMap,3)},
  alpha:material.transparent?"BLEND":material.alphaTest>0?"MASK":"OPAQUE"
});

const identity={gain:1,offset:0,inputMin:0,inputMax:1,min:0,max:1,invert:false};
function presetFor(material,preset){
  if(preset==="Original"||!material.isMeshStandardMaterial)return {};
  const transparent=material.transparent||material.alphaTest>0||material.transmission>.08;
  const metal=distribution(material.metalnessMap,2),rough=distribution(material.roughnessMap,1),emission=distribution(material.emissiveMap,3);
  const metalEstimate=material.metalness*(metal?.p90??(material.metalnessMap?0.5:1));
  const roughnessEstimate=material.roughness*(rough?.median??(material.roughnessMap?0.5:1));
  const emissive=Math.max(material.emissive?.r||0,material.emissive?.g||0,material.emissive?.b||0);
  const patch={};
  if(!transparent){
    if(material.normalMap&&material.normalScale?.length()>0&&material.normalScale.length()<1.7)patch.normalMultiplier=1.16;
    if(roughnessEstimate<.22){
      if(rough)patch.roughnessRemap={offset:.055,gain:.97,min:.06};
      else if(!material.roughnessMap)patch.roughness=Math.max(material.roughness,metalEstimate>.55?.22:.29);
    }
    if(metal&&material.metalness<.12&&metal.p90-metal.p10>.52)patch.metalness=.26;
  }
  if(emissive>.001&&material.emissiveIntensity>0){
    const signal=emission?Math.max(Math.pow(emission.p99,2.2),.37):1;
    const peak=emissive*material.emissiveIntensity*signal;
    if(peak>3.15)patch.emissiveMultiplier=3.15/peak;
    else if(peak<.85&&(material.emissiveMap||emissive>.18))patch.emissiveMultiplier=Math.min(1.6,.85/peak);
  }
  if(transparent)return patch;
  if(preset==="Hard Surface"){
    if(material.normalMap)patch.normalMultiplier=1.26;
    if(rough)patch.roughnessRemap={offset:metalEstimate>.5?.05:.09,gain:.97,min:.12};
    else if(!material.roughnessMap)patch.roughness=cap(material.roughness*.86+.13,.24,.89);
  }else if(preset==="Polished Metal"&&(metalEstimate>.22||metal?.p90>.55)){
    if(rough)patch.roughnessRemap={gain:.68,min:.07};
    else if(!material.roughnessMap)patch.roughness=Math.max(.12,material.roughness*.67);
    patch.metalness=cap(material.metalness*1.13);
  }else if(preset==="Matte"||preset==="Organic"){
    if(rough)patch.roughnessRemap={gain:.76,offset:preset==="Organic"?.18:.25,min:.24};
    else if(!material.roughnessMap)patch.roughness=cap(material.roughness*.72+.23,.42,1);
    if(preset==="Organic")patch.metalness=material.metalness*.26;
  }else if(preset==="Stylized"){
    if(rough)patch.roughnessRemap={gain:.71,offset:.14,min:.22};
    if(!material.roughnessMap)patch.roughness=cap(material.roughness*.79+.11,.28,.91);
    if(material.normalMap)patch.normalMultiplier=.89;
    patch.tintStrength=1.05;
  }
  return patch;
}
const reverse=v=>v?.invert?1:0;
const fill=(uniforms,prefix,params)=>{
  const p={...identity,...params};
  uniforms[prefix+"Input"].value.set(p.inputMin,p.inputMax,p.gain,p.offset);
  uniforms[prefix+"Limits"].value.set(p.min,p.max,reverse(p),0);
};

export function createExhibitionMaterial(linked){
  const material=linked.clone();
  function applyColor(values){
    if(!material.color)return;
    material.color.copy(linked.color);
    if(values.baseColor)material.color.multiply(new T.Color(values.baseColor));
    material.color.multiplyScalar(values.tintStrength??1);
  }
  if(!material.isMeshStandardMaterial)return {material,apply:applyColor};
  const uniforms={};
  for(const prefix of ["rq","mt"])for(const suffix of ["Input","Limits"])uniforms[prefix+suffix]={value:new T.Vector4()};
  uniforms.maskCut={value:0};
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms);
    shader.fragmentShader=`uniform vec4 rqInput,rqLimits,mtInput,mtLimits;
      uniform float maskCut;
      float expoRemap(float v,vec4 a,vec4 b){
        v=mix(v,1.0-v,b.z);
        return clamp(clamp((v-a.x)/max(.00001,a.y-a.x),0.0,1.0)*a.z+a.w,b.x,b.y);
      }\n`+shader.fragmentShader;
    for(const [chunk,texel,prefix] of [["roughnessmap","texelRoughness.g","rq"],["metalnessmap","texelMetalness.b","mt"]]){
      const glsl=T.ShaderChunk[chunk+"_fragment"].replace(texel,`expoRemap(${texel},${prefix}Input,${prefix}Limits)`);
      shader.fragmentShader=shader.fragmentShader.replace("#include <"+chunk+"_fragment>",glsl);
    }
    shader.fragmentShader=shader.fragmentShader.replace("#include <emissivemap_fragment>",
      T.ShaderChunk.emissivemap_fragment+`
      if(maskCut>0.0){
        vec3 m=vec3(1.0);
        #ifdef USE_EMISSIVEMAP
          m=emissiveColor.rgb;
        #endif
        totalEmissiveRadiance*=smoothstep(maskCut-.04,maskCut+.04,max(max(m.r,m.g),m.b));
      }`);
  };
  material.customProgramCacheKey=()=>"showroom-material-1";
  function apply(adjustment,exact=false){
    const hadTransmission=material.transmission>0,hadClearcoat=material.clearcoat>0;
    const request={...materialDefaults,...adjustment};
    const values=exact?{}:{...presetFor(linked,request.preset),...request};
    for(const key of properties)if(key in linked)material[key]=linked[key];
    for(const [from,to] of [["metalness","metalness"],["roughness","roughness"],["ao","aoMapIntensity"],["specular","specularIntensity"],
      ["clearcoat","clearcoat"],["transmission","transmission"],["ior","ior"]])
      if(values[from]!==undefined&&to in material)material[to]=values[from];
    applyColor(values);
    if(material.normalScale){
      material.normalScale.copy(linked.normalScale).multiplyScalar(values.normal??values.normalMultiplier??1);
    }
    if(material.emissive){
      material.emissive.copy(linked.emissive);
      if(values.emissiveColor)material.emissive.set(values.emissiveColor);
      if(values.emissiveEnabled===true&&!values.emissiveColor&&material.emissive.getHex()===0)material.emissive.set(0xffffff);
      const relative=values.emissiveMode==="absolute"?undefined:values.emissiveIntensity;
      material.emissiveIntensity=values.emissiveEnabled===false?0:values.emissiveMode==="absolute"?values.emissiveIntensity??1:
        (linked.emissiveIntensity||Number(values.emissiveEnabled===true))*(relative??values.emissiveMultiplier??1);
    }
    fill(uniforms,"rq",values.roughnessRemap);
    fill(uniforms,"mt",values.metallicRemap);
    uniforms.maskCut.value=values.emissiveMask??0;
    if(hadTransmission!==(material.transmission>0)||hadClearcoat!==(material.clearcoat>0))material.needsUpdate=true;
  }
  return {material,apply};
}
export function effectiveMaterial(show,model,index){
  const group=show.materials||{},base=model.materials||{},detail=model.materialOverrides?.[index]||{};
  return [group,base,detail].reduce((settings,scope)=>scope.preset==="Original"?{...scope}:{...settings,...scope},{});
}
