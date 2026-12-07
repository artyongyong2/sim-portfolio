import * as T from "./vendor/build/three.module.min.js";
import {GLTFLoader} from "./vendor/examples/jsm/loaders/GLTFLoader.js";
import {DRACOLoader} from "./vendor/examples/jsm/loaders/DRACOLoader.js";
import {KTX2Loader} from "./vendor/examples/jsm/loaders/KTX2Loader.js";
import {MeshoptDecoder} from "./vendor/examples/jsm/libs/meshopt_decoder.module.js";
import {OrbitControls} from "./vendor/examples/jsm/controls/OrbitControls.js";
import {RoomEnvironment} from "./vendor/examples/jsm/environments/RoomEnvironment.js";
import {arrange} from "./layout.js";
import {applyOverrides,channelLabels,checker,diagnostic,source,uvChannel} from "./materials.js";
import {defaultUVDensity} from "./uv-settings.js";

import {RGBELoader} from "./vendor/examples/jsm/loaders/RGBELoader.js";
import {createComparison,createPipeline} from "./render-pipeline.js";
import {renderDefaults,showroomTone} from "./quality-settings.js";
import {createExhibitionMaterial,effectiveMaterial,materialDescription} from "./material-adjustment.js";
import {createLightRig} from "./lighting-rig.js";

const studio={background:0x292d31,lights:[[-.78,1.22,.86],[.85,.44,.72],[.38,.83,-1]]};
const hdrURL=new URL("./studio/studio-small-03-1k.hdr",import.meta.url);
let hdrBytes;
let reflectionPixels;
async function studioReflection(pmrem){
  hdrBytes??=fetch(hdrURL).then(response=>{
    if(!response.ok)throw Error("HDRI HTTP "+response.status);
    return response.arrayBuffer();
  }).catch(error=>{hdrBytes=null;throw error;});
  const bytes=await hdrBytes;
  reflectionPixels??=decodeReflection(bytes);
  const image=reflectionPixels;
  const texture=new T.DataTexture(image.data,image.width,image.height,T.RGBAFormat,image.type);
  texture.flipY=true;texture.colorSpace=T.LinearSRGBColorSpace;
  texture.minFilter=texture.magFilter=T.LinearFilter;texture.needsUpdate=true;
  try{return pmrem.fromEquirectangular(texture);}finally{texture.dispose();}
}
function decodeReflection(bytes){
  const image=new RGBELoader().setDataType(T.FloatType).parse(bytes);
  const pixels=new Uint16Array(image.data.length);
  for(let i=0;i<pixels.length;i+=4){
    const maximum=Math.max(image.data[i],image.data[i+1],image.data[i+2]);
    const scale=maximum>1.8?(1.8+3.6*(1-Math.exp(-(maximum-1.8)/3.6)))/maximum:1;
    for(let channel=0;channel<3;channel++)pixels[i+channel]=T.DataUtils.toHalfFloat(image.data[i+channel]*scale);
    pixels[i+3]=T.DataUtils.toHalfFloat(1);
  }
  return {...image,type:T.HalfFloatType,data:pixels};
}
const vendorPath=path=>new URL("./vendor/examples/jsm/libs/"+path,import.meta.url).href;
let stopActive;
function control(tag,text,props={}){
  return Object.assign(document.createElement(tag),{textContent:text,...props});
}
function disposeModel(root,extras=[]){
  const discarded=new Set(),images=new Set();
  const drop=resource=>{if(resource&&!discarded.has(resource)){discarded.add(resource);resource.dispose?.();}};
  function disposeMaterial(material){
    if(!material||discarded.has(material))return;
    for(const texture of Object.values(material).filter(value=>value?.isTexture)){
      const image=texture.source?.data;
      if(image instanceof ImageBitmap&&!images.has(image)){images.add(image);image.close();}
      drop(texture);
    }
    drop(material);
  }
  for(const material of extras.flat())disposeMaterial(material);
  root.traverse(node=>{
    drop(node.geometry);drop(node.skeleton);
    for(const material of [node.material].flat())disposeMaterial(material);
  });
}
// Remove only unavailable external image references from the in-memory glTF.
function internalTextures(buffer){
  const view=new DataView(buffer),count=view.getUint32(12,true);
  const json=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,20,count)));
  const missing=new Set((json.images||[]).flatMap((image,i)=>image.uri&&!image.uri.startsWith("data:")?[i]:[]));
  if(!missing.size)return buffer;
  const removed=new Set((json.textures||[]).flatMap((texture,i)=>
    [texture.source,...Object.values(texture.extensions||{}).map(item=>item.source)].some(i=>missing.has(i))?[i]:[]));
  function prune(item){
    for(const [key,value] of Object.entries(item)){
      if(!value||typeof value!=="object")continue;
      if(/Texture$/.test(key)&&removed.has(value.index))delete item[key];
      else prune(value);
    }
  }
  for(const material of json.materials||[])prune(material);
  const encoded=new TextEncoder().encode(JSON.stringify(json)),padded=(encoded.length+3)&~3;
  const tail=new Uint8Array(buffer,20+count),out=new Uint8Array(20+padded+tail.length);
  out.set(new Uint8Array(buffer,0,20));out.fill(32,20,20+padded);out.set(encoded,20);out.set(tail,20+padded);
  const result=new DataView(out.buffer);result.setUint32(8,out.length,true);result.setUint32(12,padded,true);
  return out.buffer;
}

export async function activate(root,{edit=false,onPick,startCamera,createGizmo}={}){
  let config=JSON.parse(root.dataset.showroom);
  const stage=root.querySelector(".showroom-stage"),fallback=root.querySelector(".showroom-poster"),status=root.querySelector("output");
  const bar=root.querySelector(".showroom-channels");
  const buttons=(name,label,action)=>control("button",label,{type:"button",ariaLabel:name,onclick:action});
  stopActive?.();
  let renderer,observer,resizer,raf,disposed=false,ready=false,time=0,cross="render",split=.5,focus=null,animation,playing=false,loads=0,runId=0,loadAbort;
  const signal=new AbortController();
  const options={signal:signal.signal};
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(39,1,.01,1000);
  const modelGroup=new T.Group(),key=new T.DirectionalLight(),fill=new T.DirectionalLight(),rim=new T.DirectionalLight();
  const floor=new T.Mesh(new T.PlaneGeometry(1,1),new T.ShadowMaterial({opacity:.34}));
  floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;
  key.castShadow=true;const shadowSize=stage.clientWidth<650?1024:2048;
  key.shadow.mapSize.set(shadowSize,shadowSize);key.shadow.bias=-.00012;key.shadow.radius=4;
  const contact=new T.Group(),contactGeometry=new T.PlaneGeometry(1,1);
  const selectionBox=edit?new T.Box3Helper(new T.Box3(),0xa9dfca):null;
  if(selectionBox){selectionBox.visible=false;scene.add(selectionBox);}
  scene.add(contact);
  const contactTexture=new T.DataTexture(Uint8Array.from({length:64*64*4},(_,i)=>{
    if(i%4!==3)return 0;
    const pixel=(i-3)/4,r=Math.hypot((pixel%64-31.5)/31.5,(Math.floor(pixel/64)-31.5)/31.5);
    return Math.round(255*Math.pow(Math.max(0,1-r*r),3.5));
  }),64,64);
  contactTexture.needsUpdate=true;contactTexture.magFilter=T.LinearFilter;
  const contactMaterial=new T.MeshBasicMaterial({map:contactTexture,opacity:.47,transparent:true,depthWrite:false,toneMapped:false});
  scene.add(modelGroup,floor,key,key.target,fill,fill.target,rim,rim.target);
  const materials=new Map(), parts=[],records=[];
  const grids=new Map();
  let environment,hdr,post,comparison,wipeTimer,controls,draco,ktx,box,home,animateSelect,toggle,groupCamera,rig,gizmo;
  let lightingVersion=0,hdrTexture=null,hdrSource,hdrError="",capturing=false;
  let renderOptions={...renderDefaults,...config.rendering},lastRenderMS=0;
  function disposeRecord(record){
    const related=parts.filter(part=>part.record===record);
    for(const part of related)for(const item of part.working)item.material.dispose();
    disposeModel(record.wrapper,related.flatMap(part=>[part.raw,part.original]));
    record.wrapper.removeFromParent();
  }
  const active=buttons("3D Viewer","3D Viewer",()=>activate(root));
  function releaseParts(){
    for(const a of records)a.mixer?.stopAllAction();
    for(const mats of materials.values())for(const m of mats.values())m.dispose();
    materials.clear();
    for(const a of records)disposeRecord(a);
    records.length=parts.length=0;
  }
  function dispose(){
    if(disposed)return;
    disposed=true;signal.abort();loadAbort?.abort();cancelAnimationFrame(raf);
    observer?.disconnect();resizer?.disconnect();controls?.dispose();
    clearTimeout(wipeTimer);
    releaseParts();gizmo?.dispose();rig?.dispose();post?.dispose();comparison?.dispose();for(const grid of grids.values())grid.dispose();
    environment?.dispose();hdr?.dispose();key.shadow.dispose();
    floor.geometry.dispose();floor.material.dispose();contactTexture.dispose();contactGeometry.dispose();contactMaterial.dispose();selectionBox?.dispose();draco?.dispose();ktx?.dispose();
    renderer?.dispose();renderer?.forceContextLoss();renderer?.domElement.remove();
    root.showroom=null;
    stage.querySelectorAll(".showroom-tools,.showroom-divider,.showroom-divider-handle").forEach(node=>node.remove());
    bar.replaceChildren();root.querySelector(".showroom-options").replaceChildren();
    fallback.hidden=false;root.classList.remove("showroom-active","showroom-expanded");status.textContent="";
    fallback.querySelector("button")?.replaceWith(active);
    if(stopActive===dispose)stopActive=null;
  }
  stopActive=dispose;
  status.textContent="3D 뷰어 준비 중…";
  try{
    renderer=new T.WebGLRenderer({antialias:true,alpha:false,powerPreference:"high-performance",preserveDrawingBuffer:false});
    renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=renderOptions.exposure;
    renderer.shadowMap.enabled=config.shadow!==false;renderer.shadowMap.type=T.PCFShadowMap;
    renderer.domElement.setAttribute("aria-label","3D 모델 뷰포트");
    stage.append(renderer.domElement);controls=new OrbitControls(camera,renderer.domElement);
    rig=createLightRig(scene,renderer,signal.signal);
    if(edit)gizmo=createGizmo?.({T,camera,controls,renderer,render});
    controls.enableDamping=true;controls.dampingFactor=.08;controls.autoRotate=config.rotate===true;
    const pmrem=new T.PMREMGenerator(renderer),room=new RoomEnvironment();
    for(const panel of room.children.filter(item=>item.material?.isMeshBasicMaterial)){
      panel.material.color.multiplyScalar(.76);
      panel.scale.y*=1.28;
    }
    environment=pmrem.fromScene(room,.032);scene.environment=environment.texture;
    room.dispose();
    try{hdr=await studioReflection(pmrem);}catch(error){console.warn("3D studio HDRI:",error.message);}
    finally{pmrem.dispose();}
    if(disposed){hdr?.dispose();return;}
    post=createPipeline(renderer,scene,camera);comparison=createComparison(renderer);
    const manager=new T.LoadingManager();
    manager.setURLModifier(url=>{
      const target=new URL(url,location.href);
      if(target.protocol==="blob:"||target.protocol==="data:"||target.origin===location.origin)return url;
      throw Error("외부 리소스 URL은 사용할 수 없습니다.");
    });
    draco=new DRACOLoader(manager).setDecoderPath(vendorPath("draco/gltf/")).setWorkerLimit(2);
    ktx=new KTX2Loader(manager).setTranscoderPath(vendorPath("basis/")).setWorkerLimit(2).detectSupport(renderer);
    const loader=new GLTFLoader(manager).setDRACOLoader(draco).setKTX2Loader(ktx).setMeshoptDecoder(MeshoptDecoder);

    function resize(){
      const {width,height}=stage.getBoundingClientRect();
      if(!width||!height)return;
      renderer.setPixelRatio(Math.min(devicePixelRatio,width<650?1.15:1.6,Math.sqrt(1700000/(width*height))));
      renderer.setSize(width,height,false);camera.aspect=width/height;camera.updateProjectionMatrix();
      post?.resize(renderer.domElement.width,renderer.domElement.height,width<650);

    }
    resizer=new ResizeObserver(()=>{resize();if(ready)render();});resizer.observe(stage);resize();
    const divider=control("input","",{type:"range",min:0,max:100,step:1,value:50,ariaLabel:"Render와 진단 채널 비교 위치",className:"showroom-divider",hidden:true});
    const handle=control("span","",{className:"showroom-divider-handle",ariaHidden:"true"});
    let wipePointer=null;
    function updateWipe(){
      stage.style.setProperty("--split",split*100+"%");
      stage.style.setProperty("--feather-band",renderOptions.feather+"%");
      divider.setAttribute("aria-valuetext",Math.round(split*100)+"% Render");
      handle.dataset.edge=split===0?"start":split===1?"end":"";
    }
    function showWipe(){
      handle.classList.add("is-active");
      clearTimeout(wipeTimer);
      if(wipePointer===null)wipeTimer=setTimeout(()=>handle.classList.remove("is-active"),950);
    }
    divider.oninput=()=>{split=Number(divider.value)/100;updateWipe();showWipe();render();};
    const moveDivider=event=>{
      const {left,width}=stage.getBoundingClientRect();
      divider.value=Math.round(T.MathUtils.clamp((event.clientX-left)/width,0,1)*100);
      divider.oninput();
    };
    handle.onpointerdown=event=>{
      if(event.button!==0||wipePointer!==null)return;
      event.preventDefault();
      wipePointer=event.pointerId;
      controls.enabled=false;
      showWipe();
    };
    handle.onpointerenter=showWipe;
    handle.onpointermove=showWipe;
    handle.onpointerleave=()=>{if(wipePointer===null)handle.classList.remove("is-active");};
    // Keep dragging across the canvas when the hit area moves away from the pointer.
    const slideEvents={...options,capture:true};
    window.addEventListener("pointermove",event=>{
      if(wipePointer===event.pointerId)moveDivider(event);
    },slideEvents);
    const endWipe=()=>{wipePointer=null;controls.enabled=true;showWipe();};
    for(const type of ["pointercancel","pointerup"])window.addEventListener(type,event=>{
      if(wipePointer!==event.pointerId)return;
      if(type==="pointerup")moveDivider(event);
      endWipe();
    },slideEvents);
    window.addEventListener("blur",()=>{if(wipePointer!==null)endWipe();},options);
    const back=buttons("전체 그룹","전체 그룹",()=>isolate(null));back.hidden=true;
    const full=buttons("전체 화면","전체 화면",async()=>{
      if(document.fullscreenElement===root){await document.exitFullscreen();return;}
      if(root.classList.contains("showroom-expanded")){root.classList.remove("showroom-expanded");return;}
      try{await root.requestFullscreen();}catch{root.classList.add("showroom-expanded");}
    });
    document.addEventListener("keydown",event=>{if(event.key==="Escape")root.classList.remove("showroom-expanded");},options);
    const tools=control("div","",{className:"showroom-tools"});
    tools.append(back,buttons("카메라 초기화","초기화",()=>{frame(focus?null:home);render();}),full);
    stage.append(tools,divider,handle);
    const menu=root.querySelector(".showroom-options");
    const modelSelect=control("select","",{ariaLabel:"모델 선택"});
    if(!edit&&config.mode==="single"&&config.models.length>1){
      for(const model of config.models)modelSelect.append(control("option",model.title,{value:model.assetId}));
      modelSelect.value=config.defaultModel||config.models[0].assetId;
      modelSelect.onchange=()=>load([config.models.find(model=>model.assetId===modelSelect.value)]).catch(fail);
      menu.append(modelSelect);
    }
    const focusSelect=control("select","",{ariaLabel:"개별 모델 감상",hidden:true});
    focusSelect.onchange=()=>isolate(records.find(record=>record.model.assetId===focusSelect.value)||null);
    if(!edit)menu.append(focusSelect);
    animateSelect=control("select","",{ariaLabel:"애니메이션 클립",hidden:true});
    toggle=buttons("애니메이션 재생","재생",()=>{
      playing=!playing;
      if(playing&&!animation)selectAnimation();
      toggle.textContent=playing?"정지":"재생";
      toggle.ariaLabel=playing?"애니메이션 정지":"애니메이션 재생";
    });
    toggle.hidden=true;animateSelect.onchange=selectAnimation;menu.append(animateSelect,toggle);
    function selectAnimation(){
      animation?.mixer.stopAllAction();
      const [index,clip]=animateSelect.value.split("/").map(Number);
      animation=records[index];animation?.mixer.clipAction(animation.clips[clip]).reset().play();
    }
    function lighting(){
      const custom=config.lighting;
      scene.background=new T.Color(config.background||studio.background);
      renderOptions={...renderDefaults,...config.rendering};
      if(custom?.exposure!==undefined)renderOptions.exposure=custom.exposure;
      renderOptions.tone=showroomTone(config);
      updateWipe();
      const defaultEnvironment=renderOptions.hdri&&hdr?hdr.texture:environment.texture;
      scene.environment=custom?.source==="off"?null:custom?.source==="custom"&&custom.environmentURL===hdrSource&&hdrTexture?hdrTexture:defaultEnvironment;
      scene.environmentIntensity=custom?custom.environment:renderOptions.environment*(config.brightness||1);
      scene.environmentRotation.y=T.MathUtils.degToRad(custom?.rotation??renderOptions.rotation);
      if(custom?.background&&scene.environment){
        scene.background=scene.environment;
        scene.backgroundIntensity=custom.backgroundIntensity;scene.backgroundRotation.y=scene.environmentRotation.y;
      }
      renderer.toneMapping=renderOptions.tone==="agx"?T.AgXToneMapping:renderOptions.tone==="linear"?T.LinearToneMapping:
        renderOptions.tone==="neutral"?T.NeutralToneMapping:T.ACESFilmicToneMapping;
      renderer.toneMappingExposure=renderOptions.exposure;
      key.shadow.radius=renderOptions.softness;
      key.shadow.intensity=Math.min(1,renderOptions.shadow*2.3);
      renderer.shadowMap.enabled=config.shadow!==false&&renderOptions.shadow>0;
      for(const {mesh} of parts)mesh.castShadow=mesh.receiveShadow=renderer.shadowMap.enabled;
      floor.material.opacity=renderOptions.shadow;
      contactMaterial.opacity=renderOptions.contact;
      const activeBound=focus?focus.wrapper.userData.bounds:box;
      const version=++lightingVersion;
      rig.apply(custom,box,shadowSize).then(()=>{
        if(version===lightingVersion&&!disposed)render();
      }).catch(error=>{if(!disposed)status.textContent="조명 설정 오류 · "+error.message;});
      const url=custom?.source==="custom"?custom.environmentURL:null;
      if((url||null)!==(hdrSource||null)){
        hdrSource=url;hdrTexture=null;hdrError="";
        rig.environment(url).then(texture=>{
          if(!disposed&&hdrSource===url){hdrTexture=texture;lighting();render();}
        }).catch(error=>{
          if(!disposed&&hdrSource===url){hdrError=error.message;status.textContent="HDRI 오류 · 기본 환경광을 표시합니다. "+hdrError;}
        });
      }
      for(const {embedded} of records)for(const item of embedded){
        item.light.visible=(custom?.embedded??true)&&item.visible;
        item.light.intensity=item.intensity*(custom?.direct??1);
      }
      const center=activeBound.getCenter(new T.Vector3());
      const size=Math.max(activeBound.getSize(new T.Vector3()).length(),.00001);
      [key,fill,rim].forEach((light,i)=>{
        const name=["key","fill","rim"][i],direction=new T.Vector3(...studio.lights[i]);
        if(i===0){
          const azimuth=T.MathUtils.degToRad(renderOptions.azimuth),elevation=T.MathUtils.degToRad(renderOptions.elevation);
          direction.set(Math.sin(azimuth)*Math.cos(elevation),Math.sin(elevation),Math.cos(azimuth)*Math.cos(elevation)).multiplyScalar(1.65);
        }
        const studioCenter=custom?box.getCenter(new T.Vector3()):center;
        const studioSize=custom?Math.max(box.getSize(new T.Vector3()).length(),.00001):size;
        light.visible=custom?.studio!==false;
        light.color.set(renderOptions[name+"Color"]);light.intensity=renderOptions[name]*(config.brightness||1)*(custom?.direct??1);
        light.position.copy(direction.multiplyScalar(studioSize).add(studioCenter));light.target.position.copy(studioCenter);
      });
      const shadow=key.shadow.camera;
      shadow.left=shadow.bottom=-size*.65;shadow.right=shadow.top=size*.65;shadow.near=size*.01;shadow.far=size*4;shadow.updateProjectionMatrix();
      key.shadow.normalBias=size*.00045;
      const floorY=(focus?activeBound.min.y:Math.min(0,activeBound.min.y))-size*.0002;
      floor.scale.setScalar(size*3);floor.position.set(center.x,floorY,center.z);
      floor.visible=contact.visible=config.shadow!==false;
      contact.clear();
      for(const record of focus?[focus]:records){
        const bounds=record.wrapper.userData.bounds;
        if(bounds.min.y-floorY>size*.045)continue;
        const dim=bounds.getSize(new T.Vector3()),at=bounds.getCenter(new T.Vector3());
        const patch=new T.Mesh(contactGeometry,contactMaterial);
        patch.rotation.x=-Math.PI/2;patch.position.set(at.x,floorY+size*.0001,at.z);
        patch.scale.set(Math.max(dim.x*1.48,size*.023),Math.max(dim.z*1.48,size*.023),1);
        contact.add(patch);
      }
    }
    const cameraState=()=>({position:camera.position.toArray(),target:controls.target.toArray(),fov:camera.fov,up:camera.up.toArray()});
    function isolate(record){
      if(!focus&&record)groupCamera=cameraState();
      focus=record;
      for(const part of parts)part.mesh.layers.mask=!focus||part.record===focus?part.layers:0;
      back.hidden=!focus;focusSelect.value=focus?.model.assetId||"";
      lighting();frame(focus?null:groupCamera);drawButtons(cross);
    }

    function frame(saved){
      camera.fov=saved?.fov??config.camera?.fov??39;
      camera.up.fromArray(saved?.up??[0,1,0]).normalize();
      const bound=focus?focus.wrapper.userData.bounds:box;
      const sphere=bound.getBoundingSphere(new T.Sphere()),radius=Math.max(sphere.radius,.00001);
      const direction=(focus||records.length===1?new T.Vector3(.8,.51,1.45):new T.Vector3(.54,1.08,1.55)).normalize();
      const right=new T.Vector3().crossVectors(camera.up,direction).normalize();
      const up=new T.Vector3().crossVectors(direction,right);
      const height=Math.tan(T.MathUtils.degToRad(camera.fov/2))*.9;
      let distance=radius*.15;
      for(const item of focus?[focus]:records){
        const {min,max}=item.wrapper.userData.bounds;
        for(const x of [min.x,max.x])for(const y of [min.y,max.y])for(const z of [min.z,max.z]){
            const corner=new T.Vector3(x,y,z).sub(sphere.center);
            const fit=Math.max(Math.abs(corner.dot(up))/height,Math.abs(corner.dot(right))/(height*camera.aspect));
            distance=Math.max(distance,corner.dot(direction)+fit);
        }
      }
      camera.position.copy(sphere.center).addScaledVector(direction,distance);
      controls.target.copy(sphere.center);
      if(saved){camera.position.fromArray(saved.position);controls.target.fromArray(saved.target);}
      camera.near=Math.max(radius/1400,1e-8);camera.far=Math.max(distance,camera.position.distanceTo(controls.target))+radius*36;
      controls.minDistance=radius*.07;controls.maxDistance=Math.max(distance,radius*5)*7;
      camera.updateProjectionMatrix();controls.update();
    }
    function channel(value){
      cross=value;divider.hidden=value==="render";
      handle.classList.remove("is-active");
      updateWipe();
      for(const node of bar.children)node.setAttribute("aria-pressed",String(node.dataset.channel===value));
      render();
    }
    function drawButtons(value="render"){
      const choices=new Set(["render","clay","wire"]);
      for(const {mesh,raw,original,record} of parts){
        if(focus&&record!==focus)continue;
        if(uvChannel(mesh.geometry)>=0)choices.add("uv");
        for(const m of [config.previewLinked?original:raw].flat())for(const c of Object.keys(channelLabels))if(source(m,c))choices.add(c);
      }
      bar.replaceChildren(...Object.keys(channelLabels).filter(key=>choices.has(key)).map(key=>{
        const button=buttons(channelLabels[key],channelLabels[key],()=>channel(key));button.dataset.channel=key;return button;
      }));channel(choices.has(value)?value:"render");
    }
    function swap(value){
      for(const item of parts){
        if(value==="render"){
          const list=item.working.map(entry=>entry.material);
          item.mesh.material=config.previewOriginal?item.raw:Array.isArray(item.original)?list:list[0];continue;
        }
        const channel=value==="uv"?uvChannel(item.mesh.geometry):-1;
        const density=item.record.model.uvDensity??defaultUVDensity;
        const gridKey=channel>=0?`${density}/${channel}`:"";
        if(gridKey&&!grids.has(gridKey))grids.set(gridKey,checker(density,channel));
        const apply=m=>{
          if(!materials.has(m))materials.set(m,new Map());
          const cache=materials.get(m),key=value+gridKey;
          if(!cache.has(key))cache.set(key,diagnostic(m,value,grids.get(gridKey)||null));
          return cache.get(key);
        };
        const original=config.previewLinked?item.original:item.raw;
        item.mesh.material=Array.isArray(original)?original.map(apply):apply(original);
      }
    }
    function adjust(){
      for(const item of parts){
        item.working.forEach((entry,i)=>entry.apply(effectiveMaterial(config,item.record.model,item.indices[i])));
      }
    }
    function render(){
      if(!ready||disposed)return;
      const started=performance.now();
      const {width,height}=stage.getBoundingClientRect();
      if(!width||!height)return;
      const x=Math.round(width*split);
      const drawRender=cross==="render"||split>0;
      const drawDiagnostic=cross!=="render"&&split<1;
      const feather=drawRender&&drawDiagnostic?renderOptions.feather/100:0;
      renderer.setRenderTarget(null);renderer.setViewport(0,0,width,height);renderer.setScissorTest(false);
      swap("render");
      if(drawRender){
        const clipWidth=feather||!drawDiagnostic?width:x;
        if(post&&!config.previewDirect){
          const alphaMeshes=parts.filter(part=>[part.mesh.material].flat().some(material=>material.transparent||material.alphaTest>0||material.transmission>.08)).map(part=>part.mesh);
          post.render(renderOptions,{clipWidth,viewWidth:width,viewHeight:height,omitAO:[contact,...alphaMeshes]});
        }else{
          renderer.setScissorTest(true);renderer.setScissor(0,0,clipWidth,height);renderer.render(scene,camera);
        }
        if(feather)comparison.capture("beauty");
      }
      if(drawDiagnostic){
        const lit=["clay","wire"].includes(cross);
        const offset=feather?Math.floor(Math.max(0,split-feather*.5)*width):x;
        const sceneLights=[key,fill,rim,...records.flatMap(record=>record.embedded.map(item=>item.light))];
        const state={background:scene.background,environment:scene.environment,environmentIntensity:scene.environmentIntensity,
          powers:[key.intensity,fill.intensity,rim.intensity],visibility:sceneLights.map(light=>light.visible),exposure:renderer.toneMappingExposure,
          shadow:renderer.shadowMap.enabled,floor:floor.visible,contact:contact.visible,clear:renderer.autoClear};
        renderer.setScissorTest(true);renderer.setScissor(offset,0,width-offset,height);
        rig.group.visible=false;sceneLights.forEach((light,index)=>light.visible=index<3);
        if(!lit){scene.background=new T.Color(0x292b2e);floor.visible=contact.visible=false;renderer.shadowMap.enabled=false;}
        else {
          scene.background=new T.Color(config.background||studio.background);scene.environment=environment.texture;
          key.intensity=1.82;fill.intensity=.72;rim.intensity=1.05;
          scene.environmentIntensity=.38;renderer.toneMappingExposure=.91;
        }
        try{
          swap(cross==="wire"?"wire-fill":cross);renderer.render(scene,camera);
          if(cross==="wire"){
            renderer.autoClear=false;scene.background=null;floor.visible=contact.visible=false;swap("wire");
            renderer.render(scene,camera);
          }
          if(feather)comparison.capture("diagnostic");
        }finally{
          swap("render");scene.background=state.background;
          scene.environment=state.environment;rig.group.visible=true;sceneLights.forEach((light,index)=>light.visible=state.visibility[index]);
          scene.environmentIntensity=state.environmentIntensity;renderer.toneMappingExposure=state.exposure;
          [key.intensity,fill.intensity,rim.intensity]=state.powers;
          floor.visible=state.floor;contact.visible=state.contact;
          renderer.shadowMap.enabled=state.shadow;renderer.autoClear=state.clear;
        }
      }
      renderer.setScissorTest(false);
      if(feather)comparison.composite(split,feather,width,height);
      if(!capturing)gizmo?.draw();
      lastRenderMS=performance.now()-started;
    }
    function selectModel(id){
      if(!selectionBox)return;
      const record=records.find(item=>item.model.assetId===id);
      selectionBox.visible=Boolean(record);
      if(record){
        const chosen=new Set(config.previewMaterialIndices||[]);
        const selected=chosen.size?parts.filter(part=>part.record===record&&part.indices.some(index=>chosen.has(index))):[];
        selectionBox.box=selected.length?selected.reduce((box,part)=>box.expandByObject(part.mesh),new T.Box3()):record.wrapper.userData.bounds;
      }
      render();
    }
    function place(){
        const sizes=records.map(record=>Math.max(...record.size.toArray(),1e-8));
        const standard=[...sizes].sort((a,b)=>a-b)[Math.floor(sizes.length/2)];
        const footprints=records.map(({wrapper,offset,model,originalBounds},i)=>{
          wrapper.position.set(0,0,0);offset.position.y=model.ground===false?0:-originalBounds[0][1];
          wrapper.scale.setScalar((config.normalize?standard/sizes[i]:1)*(model.scale??1));
          wrapper.rotation.y=T.MathUtils.degToRad(model.rotation||0);
          const bounds=new T.Box3().setFromObject(wrapper),size=bounds.getSize(new T.Vector3());
          return [size.x,size.z];
        });
        const positions=arrange(footprints,config.layout,config.spacing??1);
        records.forEach(({wrapper,model},index)=>{
          wrapper.position.set(positions[index][0]+(model.x||0),model.y||0,positions[index][1]+(model.z||0));
          wrapper.userData.bounds=new T.Box3().setFromObject(wrapper);
        });
        box=new T.Box3().setFromObject(modelGroup);
        controls.autoRotate=config.rotate===true;
    }
    function selection(next){
      return next.mode==="single"?[next.models.find(model=>model.assetId===next.defaultModel)||next.models[0]].filter(Boolean):next.models;
    }
    const assetKey=model=>JSON.stringify([model.assetId,model.url,model.overrides]);
    async function reconfigure(next){
      const selected=selection(next);
      const geometry=show=>JSON.stringify([show.layout,show.spacing,show.normalize,show.camera,show.models.map(({assetId,x,y,z,ground,scale,rotation})=>[assetId,x,y,z,ground,scale,rotation])]);
      const changed=geometry(config)!==geometry(next);
      config=next;
      if(!selected.length||selected.length!==records.length||selected.some(model=>!records.some(record=>assetKey(record.model)===assetKey(model)))){
        await load(selected);return;
      }
      const ordered=selected.map(model=>{const record=records.find(item=>item.model.assetId===model.assetId);record.model=model;return record;});
      records.splice(0,records.length,...ordered);
      if(changed){place();home=config.camera;frame(focus?null:home);}
      controls.autoRotate=config.rotate===true;adjust();lighting();drawButtons(cross);
    }
    async function capture({modelId,thumbnail=false}={}){
      if(!ready)return null;
      const saved=cameraState(),previousFocus=focus,previousCross=cross,previousSplit=split,previousGroup=groupCamera;
      const wasSelected=selectionBox?.visible;
      const direct=config.previewDirect;
      capturing=true;
      if(thumbnail)config.previewDirect=true;
      if(selectionBox)selectionBox.visible=false;
      const record=records.find(item=>item.model.assetId===modelId);
      if(record)isolate(record);
      channel("render");
      const canvas=renderer.domElement;
      const still=document.createElement("canvas");
      still.width=thumbnail?176:canvas.width;still.height=Math.round(still.width*canvas.height/canvas.width);
      still.getContext("2d").drawImage(canvas,0,0,still.width,still.height);
      const result=new Promise(resolve=>still.toBlob(resolve,"image/png"));
      capturing=false;
      if(record)isolate(previousFocus);
      config.previewDirect=direct;
      if(selectionBox)selectionBox.visible=wasSelected;
      groupCamera=previousGroup;frame(saved);channel(previousCross);
      divider.value=Math.round(previousSplit*100);divider.oninput();
      return result;
    }
    async function load(selected){
      const ticket=++runId;
      ready=false;playing=false;animation=null;focus=null;back.hidden=true;
      for(const part of parts)part.mesh.layers.mask=part.layers;
      loadAbort?.abort();loadAbort=new AbortController();
      const localAbort=loadAbort.signal;
      if(!edit)releaseParts();
      const reusable=new Map();
      for(const record of records){
        record.wrapper.visible=true;
        record.mixer?.stopAllAction();
        if(selected.some(model=>assetKey(record.model)===assetKey(model)))reusable.set(assetKey(record.model),record);
        else{
          disposeRecord(record);
          for(let i=parts.length-1;i>=0;i--)if(parts[i].record===record){
            for(const material of [...[parts[i].raw].flat(),...[parts[i].original].flat()]){
              for(const m of materials.get(material)?.values()||[])m.dispose();
              materials.delete(material);
            }
            parts.splice(i,1);
          }

        }
      }
      records.length=0;
      bar.replaceChildren();divider.hidden=true;fallback.hidden=false;
      fallback.querySelector("button").hidden=true;
      const errors=[];
      try{
        if(!selected.length){status.textContent="GLB를 등록하면 여기에 표시됩니다.";return;}
        for(const [index,model] of selected.entries()){
          status.textContent=`모델 불러오는 중 ${index+1} / ${selected.length}`;
          const cached=reusable.get(assetKey(model));
          if(cached){cached.model=model;records.push(cached);continue;}
          let gltf;const rawMaterials=new Map();
          try{
            const response=await fetch(model.url,{signal:localAbort});
            if(!response.ok)throw Error("HTTP "+response.status);
            gltf=await loader.parseAsync(internalTextures(await response.arrayBuffer()),new URL(model.url,location.href).href);
            if(disposed||ticket!==runId){disposeModel(gltf.scene);return;}
            const clones=new Map();
            gltf.scene.traverse(mesh=>{
              if(!mesh.isMesh)return;
              rawMaterials.set(mesh,mesh.material);
              const clone=material=>{
                if(!clones.has(material)){
                  const copy=material.clone(),association=gltf.parser.associations.get(material);
                  if(association)gltf.parser.associations.set(copy,association);
                  clones.set(material,copy);
                }
                return clones.get(material);
              };
              if(Object.keys(model.overrides||{}).length)mesh.material=Array.isArray(mesh.material)?mesh.material.map(clone):clone(mesh.material);
            });
            await applyOverrides(gltf,model.overrides);
            if(disposed||ticket!==runId){disposeModel(gltf.scene,[...rawMaterials.values()]);return;}
          }catch(error){
            if(gltf)disposeModel(gltf.scene,[...rawMaterials.values()]);
            if(localAbort.aborted)return;
            errors.push(model.title+": "+error.message);continue;
          }
          const bounds=new T.Box3().setFromObject(gltf.scene,true);
          if(bounds.isEmpty()){disposeModel(gltf.scene,[...rawMaterials.values()]);errors.push(model.title+": 메시 경계 없음");continue;}
          const center=bounds.getCenter(new T.Vector3()),size=bounds.getSize(new T.Vector3());
          const wrapper=new T.Group(),offset=new T.Group();
          offset.position.set(-center.x,model.ground===false?0:-bounds.min.y,-center.z);
          offset.add(gltf.scene);wrapper.add(offset);modelGroup.add(wrapper);
          const embedded=[];
          gltf.scene.traverse(light=>{if(light.isLight)embedded.push({light,visible:light.visible,intensity:light.intensity});});
          const record={model,wrapper,offset,size,embedded,clips:gltf.animations,mixer:gltf.animations.length?new T.AnimationMixer(gltf.scene):null,
            originalBounds:[bounds.min.toArray(),bounds.max.toArray()]};
          records.push(record);
          gltf.scene.traverse(mesh=>{
            if(!mesh.isMesh)return;
            const original=mesh.material,raw=rawMaterials.get(mesh);
            const indices=[raw].flat().map(material=>gltf.parser.associations.get(material)?.materials??-1);
            const working=[original].flat().map(createExhibitionMaterial);
            parts.push({mesh,original,raw,working,record,indices,layers:mesh.layers.mask});
          });

        }
        if(!records.length)throw Error(errors.join(" · ")||"모델을 불러올 수 없습니다.");
        place();adjust();lighting();
        focusSelect.hidden=records.length<2;
        focusSelect.replaceChildren(control("option","전체 그룹",{value:""}),...records.map(record=>control("option",record.model.title,{value:record.model.assetId})));
        home=config.camera;frame(startCamera||home);startCamera=null;
        animateSelect.replaceChildren(...records.flatMap((record,index)=>record.clips.map((clip,i)=>
          control("option",records.length>1?record.model.title+" · "+clip.name:clip.name,{value:index+"/"+i}))));
        animateSelect.hidden=toggle.hidden=!animateSelect.options.length;
        toggle.textContent="재생";toggle.ariaLabel="애니메이션 재생";
        fallback.hidden=true;root.classList.add("showroom-active");ready=true;loads++;
        root.dataset.renderPipeline=post?hdr?"hdr-gtao-bloom":"hdr-gtao-bloom-room":"direct";
        drawButtons();status.textContent=errors.length?errors.join(" · "):post?hdr?"":"HDRI unavailable · studio reflection active":"HDR framebuffer unavailable · direct rendering active";
      }finally{fallback.querySelector("button").hidden=false;}
    }
    function fail(error){
      if(disposed)return;
      dispose();status.textContent="3D 표시 실패 · "+error.message;
    }
    const ray=new T.Raycaster();
    function pick(event){
      if(!ready)return;
      const rect=renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new T.Vector2((event.clientX-rect.left)/rect.width*2-1,1-(event.clientY-rect.top)/rect.height*2),camera);
      const hit=ray.intersectObject(modelGroup,true).find(({object})=>records.some(record=>(!focus||record===focus)&&record.wrapper.getObjectById(object.id)));
      let wrapper=hit?.object;
      while(wrapper&&wrapper.parent!==modelGroup)wrapper=wrapper.parent;
      const match=records.find(record=>record.wrapper===wrapper);
      if(match){
        const part=parts.find(item=>item.mesh===hit.object);
        if(edit)onPick?.(match.model.assetId,part?.indices[hit.face?.materialIndex||0]);
        else if(records.length>1)isolate(match);
      }
    }
    if(edit){
      let pointer;
      renderer.domElement.addEventListener("pointerdown",event=>{pointer=[event.clientX,event.clientY,event.pointerId];},options);
      renderer.domElement.addEventListener("pointerup",event=>{
        if(!gizmo?.interacting()&&pointer?.[2]===event.pointerId&&Math.hypot(pointer[0]-event.clientX,pointer[1]-event.clientY)<5&&event.button===0)pick(event);
        pointer=null;
      },options);
    }else renderer.domElement.addEventListener("dblclick",pick,options);
    function tick(now){
      const delta=time?Math.min((now-time)/1000,.05):0;time=now;
      if(ready){if(playing)animation?.mixer.update(delta);if(controls.update(delta)||playing)render();}
      raf=requestAnimationFrame(tick);
    }
    let visible=true;
    function sync(){
      if(visible&&!document.hidden){if(!raf){time=0;raf=requestAnimationFrame(tick);}}
      else if(raf){cancelAnimationFrame(raf);raf=0;}
    }
    observer=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;sync();});
    observer.observe(root);document.addEventListener("visibilitychange",sync,options);sync();
    window.addEventListener("pagehide",dispose,{once:true,signal:signal.signal});
    root.showroom={
      camera:cameraState,capture,reconfigure,dispose,selectModel,
      editLight(item,mode,change){gizmo?.attach(item,mode,change);render();},
      lightAnchor(){
        if(!box)return null;
        const focus=controls.target.clone(),distance=camera.position.distanceTo(focus);
        const position=focus.clone().lerp(camera.position,.18)
          .add(new T.Vector3(-.18,.15,0).applyQuaternion(camera.quaternion).multiplyScalar(distance));
        return {center:box.getCenter(new T.Vector3()).toArray(),size:box.getSize(new T.Vector3()).length(),
          position:position.toArray(),target:focus.toArray(),distance:position.distanceTo(focus)};
      },
      blenderTransform(){
        if(records.length!==1)return null;
        const object=records[0].offset;
        object.updateWorldMatrix(true,false);
        const p=new T.Vector3(),q=new T.Quaternion(),s=new T.Vector3();
        object.matrixWorld.decompose(p,q,s);
        return {position:p.toArray(),rotation:q.toArray(),scale:s.x};
      },
      materialReport(id){
        const target=id||records[0]?.model.assetId;
        const rows=new Map();
        for(const part of parts.filter(item=>item.record.model.assetId===target)){
          part.indices.forEach((index,i)=>{
            const row=rows.get(index)||{index,raw:materialDescription([part.raw].flat()[i]),
              current:materialDescription(part.working[i].material),policy:effectiveMaterial(config,part.record.model,index),meshes:[]};
            if(part.mesh.name&&!row.meshes.includes(part.mesh.name))row.meshes.push(part.mesh.name);
            rows.set(index,row);
          });
        }
        return [...rows.values()];
      },
      inspection:()=>({models:records.map(({model,wrapper,originalBounds,size})=>({id:model.assetId,originalBounds,size:size.toArray(),
        placed:wrapper.userData.bounds.min.toArray(),textures:parts.filter(({record})=>record.model===model).flatMap(({original})=>[original].flat().flatMap(m=>
          [...new Set(Object.keys(channelLabels).flatMap(c=>{const texture=source(m,c)?.[0],image=texture?.image;return image?.width&&image?.height?[image.width+"×"+image.height]:[];}))]))})),
        camera:camera.position.toArray(),near:camera.near,far:camera.far,split,channel:cross,loads,
        width:renderer.domElement.width,height:renderer.domElement.height,triangles:renderer.info.render.triangles,textures:renderer.info.memory.textures,post:post?.metrics(),hdri:Boolean(hdr),submissionMS:lastRenderMS,
        lighting:{embedded:records.reduce((n,record)=>n+record.embedded.length,0),custom:rig.group.children.filter(item=>item.isLight).length,
          hdr:hdrTexture!==null,error:hdrError}})
    };
    await load(selection(config));
    return root.showroom;
  }catch(error){
    if(!disposed){dispose();status.textContent="3D 표시 실패 · "+error.message;}
  }
}
