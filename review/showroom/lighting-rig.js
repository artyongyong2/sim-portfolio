import * as T from "./vendor/build/three.module.min.js";
import {RGBELoader} from "./vendor/examples/jsm/loaders/RGBELoader.js";
import {validateEXR} from "./environment-formats.js";

let areaReady;
const constructors={directional:T.DirectionalLight,point:T.PointLight,spot:T.SpotLight,area:T.RectAreaLight};
const radians=T.MathUtils.degToRad;
export function createLightRig(scene,renderer,signal){
  const group=new T.Group(),entries=new Map();
  scene.add(group);
  let custom=null,pending=null;
  function remove(id){
    const light=entries.get(id);
    light.removeFromParent();light.target?.removeFromParent();light.dispose();entries.delete(id);
  }
  return {
    group,
    async environment(url){
      if(!url){pending=null;custom?.texture.dispose();custom=null;return null;}
      if(custom?.url===url)return custom.texture;
      if(pending?.url===url)return pending.promise;
      const next={url};
      pending=next;
      next.promise=(async()=>{
        const source=new URL(url,location.href);
        if(source.origin!==location.origin)throw Error("HDRI는 로컬 또는 같은 사이트에서만 불러올 수 있습니다.");
        const response=await fetch(source,{signal});
        if(!response.ok)throw Error("HDRI HTTP "+response.status);
        const bytes=await response.arrayBuffer();
        const exr=source.pathname.toLowerCase().endsWith(".exr");
        let data;
        if(exr){
          const max=renderer.capabilities.maxTextureSize;
          validateEXR(new Uint8Array(bytes,0,Math.min(bytes.byteLength,65536)),Math.min(8192,max),Math.min(4096,max));
          const {EXRLoader}=await import("./vendor/examples/jsm/loaders/EXRLoader.js");
          if(pending!==next||signal.aborted)return null;
          data=new EXRLoader().parse(bytes);
        }else data=new RGBELoader().parse(bytes);
        if(pending!==next||signal.aborted)return null;
        if(Math.max(data.width,data.height)>renderer.capabilities.maxTextureSize)throw Error("이 기기의 최대 텍스처 크기를 초과합니다.");
        const texture=new T.DataTexture(data.data,data.width,data.height,data.format??T.RGBAFormat,data.type);
        texture.mapping=T.EquirectangularReflectionMapping;
        texture.colorSpace=data.colorSpace??T.LinearSRGBColorSpace;texture.flipY=!exr;
        texture.minFilter=texture.magFilter=T.LinearFilter;texture.needsUpdate=true;
        custom?.texture.dispose();custom={url,texture};
        return texture;
      })().finally(()=>{if(pending===next)pending=null;});
      return next.promise;
    },
    async apply(rig,bounds,shadowSize){
      const lights=rig?.lights||[];
      if(lights.some(light=>light.kind==="area")){
        areaReady??=import("./vendor/examples/jsm/lights/RectAreaLightUniformsLib.js").then(({RectAreaLightUniformsLib})=>RectAreaLightUniformsLib.init());
        await areaReady;
      }
      if(signal.aborted)return;
      const keep=new Set(lights.map(light=>light.id));
      for(const id of entries.keys())if(!keep.has(id))remove(id);
      const size=Math.max(bounds.getSize(new T.Vector3()).length(),.00001);
      const center=bounds.getCenter(new T.Vector3());
      for(const item of lights){
        const Kind=constructors[item.kind];
        if(entries.has(item.id)&&!(entries.get(item.id) instanceof Kind))remove(item.id);
        if(!entries.has(item.id)){
          const light=new Kind();
          entries.set(item.id,light);group.add(light);
          if(light.target)group.add(light.target);
        }
        const light=entries.get(item.id);
        light.visible=item.enabled;light.color.set(item.color);light.intensity=item.intensity*rig.direct;
        light.position.fromArray(item.position);
        light.rotation.set(...item.rotation.map(radians),"XYZ");
        if(light.target)light.target.position.set(0,0,-1).applyQuaternion(light.quaternion).add(light.position);
        if(light.isRectAreaLight){light.width=item.width;light.height=item.height;continue;}
        if(light.isPointLight||light.isSpotLight)light.distance=item.distance;
        if(light.isSpotLight){light.angle=radians(item.angle/2);light.penumbra=item.penumbra;}
        light.castShadow=item.shadow;
        const shadow=light.shadow;
        shadow.mapSize.setScalar(light.isPointLight?Math.min(shadowSize,512):Math.min(shadowSize,1024));
        shadow.intensity=item.shadowStrength??.6;
        shadow.radius=item.softness;shadow.bias=-.00012;shadow.normalBias=size*.00045;
        shadow.camera.near=Math.max(size*.002,1e-7);
        shadow.camera.far=Math.max(shadow.camera.near*2,item.distance||light.position.distanceTo(center)+size*3);
        if(light.isDirectionalLight){
          const span=size*1.25;
          shadow.camera.left=shadow.camera.bottom=-span;
          shadow.camera.right=shadow.camera.top=span;
        }
        shadow.camera.updateProjectionMatrix();
      }
    },
    dispose(){for(const id of entries.keys())remove(id);custom?.texture.dispose();pending=null;group.removeFromParent();}
  };
}
