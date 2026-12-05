import * as T from "./vendor/build/three.module.min.js";

export const channelLabels={render:"Render",clay:"Clay",wire:"Wireframe",baseColor:"Base Color",normal:"Normal",roughness:"Roughness",metallic:"Metallic",ao:"AO",emission:"Emission",opacity:"Opacity",uv:"UV Checker"};
const maps={baseColor:"map",normal:"normalMap",roughness:"roughnessMap",metallic:"metalnessMap",ao:"aoMap",emission:"emissiveMap"};
export function source(material,channel){
  if(channel==="opacity")return material.alphaMap?[material.alphaMap,"g"]:material.map&&(material.transparent||material.alphaTest>0)?[material.map,"a"]:null;
  const texture=material[maps[channel]];
  return texture?[texture,({roughness:"g",metallic:"b",ao:"r"})[channel]||"rgb"]:null;
}
export function checker(density,channel){
  const cell=4;
  const canvas=document.createElement("canvas");canvas.width=canvas.height=density*cell;
  const ctx=canvas.getContext("2d");
  for(let y=0;y<density;y++)for(let x=0;x<density;x++){
    ctx.fillStyle=(x+y)%2?"#383838":"#e8e8e8";ctx.fillRect(x*cell,y*cell,cell,cell);
  }
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;map.flipY=false;map.channel=channel;
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.magFilter=T.NearestFilter;
  map.minFilter=T.LinearMipmapLinearFilter;
  map.anisotropy=4;
  return map;
}
export const uvChannel=geometry=>["uv","uv1","uv2","uv3"].findIndex(attribute=>geometry.hasAttribute(attribute));
export function diagnostic(original,channel,grid){
  if(channel==="clay"||channel==="wire-fill")return new T.MeshStandardMaterial({color:channel==="clay"?0x717477:0x55595c,
    roughness:.86,envMapIntensity:.44,side:original.side,polygonOffset:channel==="wire-fill",polygonOffsetFactor:1,polygonOffsetUnits:1});
  if(channel==="wire")return new T.MeshBasicMaterial({color:0xa7b1b7,wireframe:true,side:original.side,transparent:true,opacity:.76,depthWrite:false,toneMapped:false});
  if(channel==="uv")return new T.MeshBasicMaterial({map:grid,color:grid?0xffffff:0x34373b,side:original.side,toneMapped:false});
  const ref=source(original,channel);
  if(!ref)return new T.MeshBasicMaterial({color:0x34373b,side:original.side,toneMapped:false});
  const [map,swizzle]=ref;
  const basic=new T.MeshBasicMaterial({map,side:original.side,toneMapped:false});
  basic.onBeforeCompile=shader=>{
    // GLTFLoader provides sRGB GPU decoding for color maps. Data maps and alpha
    // samples use this inverse solely to cancel the canvas output OETF.
    const data=!["baseColor","emission"].includes(channel);
    shader.fragmentShader=shader.fragmentShader.replace("#include <map_fragment>",`
      vec4 pixel = texture2D(map, vMapUv);
      vec3 value = ${swizzle==="rgb"?"pixel.rgb":"vec3(pixel."+swizzle+")"};
      ${data?"value = mix(value / 12.92, pow((value + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), value));":""}
      diffuseColor = vec4(value, 1.0);`);
  };
  basic.customProgramCacheKey=()=>channel+swizzle;
  return basic;
}
export async function applyOverrides(gltf,overrides){
  const loader=new T.TextureLoader();
  for(const [index,entries] of Object.entries(overrides||{})){
    const original=await gltf.parser.getDependency("material",Number(index));
    for(const [channel,url] of Object.entries(entries)){
      const map=await loader.loadAsync(url);
      const previous=original[maps[channel]]||original.map;
      if(previous){
        map.channel=previous.channel;map.offset.copy(previous.offset);map.repeat.copy(previous.repeat);
        map.center.copy(previous.center);map.rotation=previous.rotation;map.wrapS=previous.wrapS;map.wrapT=previous.wrapT;
      }
      map.flipY=false;
      if(channel==="baseColor"||channel==="emission")map.colorSpace=T.SRGBColorSpace;
      const slot=maps[channel]||"alphaMap";
      gltf.scene.traverse(node=>{
        if(!node.isMesh)return;
        for(const material of [node.material].flat()){
          if(material!==original&&gltf.parser.associations.get(material)?.materials!==Number(index))continue;
          material[slot]=map;
          if(channel==="opacity")material.transparent=true;
          material.needsUpdate=true;
        }
      });
    }
  }
}
