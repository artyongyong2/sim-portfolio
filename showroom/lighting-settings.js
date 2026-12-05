export const lightKinds=["directional","point","spot","area"];
export const blenderExposureRange=[2**-32,2**32];
export const toneMappings=["aces","neutral","linear","agx"];
export const lightingDefaults={
  studio:true,embedded:true,direct:1,source:"studio",environment:1,rotation:0,background:false,backgroundIntensity:1,lights:[]
};
export const lightDefaults=(kind,id,position=[0,2,3])=>({
  id,name:{directional:"Directional",point:"Point",spot:"Spot",area:"Area"}[kind],kind,
  enabled:true,position,rotation:[-25,0,0],intensity:kind==="point"||kind==="spot"?12:3,color:"#ffffff",
  width:1,height:1,distance:0,angle:48,penumbra:.28,shadow:kind!=="area",softness:3,shadowStrength:.6
});
const number=(v,min,max)=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max;
const vector=v=>Array.isArray(v)&&v.length===3&&v.every(n=>number(n,-1e9,1e9));
const flag=v=>typeof v==="boolean";
const name=v=>typeof v==="string"&&v.trim()&&v.length<=100;
const token=v=>typeof v==="string"&&/^[a-z0-9.-]{1,100}$/i.test(v);
export function validLighting(rig,assets){
  if(rig===undefined)return true;
  return Boolean(rig&&flag(rig.studio)&&flag(rig.embedded)&&flag(rig.background)&&
    ["studio","custom","off"].includes(rig.source)&&
    (!rig.environmentId||assets[rig.environmentId]?.type==="environment")&&
    (rig.source!=="custom"||rig.environmentId)&&
    number(rig.direct,0,8)&&number(rig.environment,0,12)&&number(rig.backgroundIntensity,0,12)&&number(rig.rotation,-360,360)&&
    (rig.exposure===undefined||number(rig.exposure,...blenderExposureRange))&&(rig.tone===undefined||toneMappings.includes(rig.tone))&&
    Array.isArray(rig.lights)&&rig.lights.length<=12&&new Set(rig.lights.map(l=>l?.id)).size===rig.lights.length&&
    rig.lights.every(l=>l&&token(l.id)&&name(l.name)&&lightKinds.includes(l.kind)&&flag(l.enabled)&&vector(l.position)&&vector(l.rotation)&&
      number(l.intensity,0,1e8)&&/^#[0-9a-f]{6}$/i.test(l.color)&&number(l.width,.00001,1e7)&&number(l.height,.00001,1e7)&&
      number(l.distance,0,1e9)&&number(l.angle,1,179)&&number(l.penumbra,0,1)&&flag(l.shadow)&&number(l.softness,0,9)&&
      (l.shadowStrength===undefined||number(l.shadowStrength,0,1))));
}
export function validLightingPresets(presets,assets){
  return presets===undefined||Array.isArray(presets)&&presets.length<=12&&new Set(presets.map(p=>p?.name)).size===presets.length&&
    presets.every(p=>p&&name(p.name)&&p.rig&&validLighting(p.rig,assets));
}
