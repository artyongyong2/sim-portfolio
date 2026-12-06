export const renderDefaults={
  exposure:.99, environment:.62, hdri:true, ao:.46, bloom:.13, threshold:1.75, radius:.28,
  shadow:.31, softness:4.5, contact:.25, contrast:1.025, saturation:1.015, tone:"aces", feather:10,
  key:1.94, fill:.9, rim:1.66, azimuth:-40, elevation:54, rotation:36,
  keyColor:"#fff2e4",fillColor:"#dfeaff",rimColor:"#edf4ff"
};
export function showroomTone(config){
  return config.lighting?.tone || config.rendering?.tone || renderDefaults.tone;
}

export function setShowroomTone(config,tone){
  if(config.lighting?.tone)config.lighting.tone=tone;
  else (config.rendering??={}).tone=tone;
}

export const renderFields={
  exposure:[.15,2.5,.01],environment:[0,2,.01],ao:[0,1,.01],bloom:[0,1.5,.01],threshold:[.1,6,.05],
  radius:[0,1,.01],shadow:[0,1,.01],softness:[0,9,.25],contact:[0,1,.01],contrast:[.4,1.8,.01],
  saturation:[0,2,.01],key:[0,7,.05],fill:[0,7,.05],rim:[0,7,.05],azimuth:[-180,180,1],elevation:[5,89,1],rotation:[-180,180,1],feather:[0,30,.5]
};
export const materialModes=["Original","Auto Enhance","Hard Surface","Polished Metal","Matte","Organic","Stylized"];
export const materialFields={
  metalness:[0,1,.01],roughness:[0,1,.01],normal:[0,3,.01],emissiveIntensity:[0,20,.05],
  ao:[0,3,.01],specular:[0,2,.01],tintStrength:[0,2,.01],emissiveMask:[0,1,.01]
};
export const remapFields={gain:[0,4,.01],offset:[-1,1,.01],inputMin:[0,1,.01],inputMax:[0,1,.01],min:[0,1,.01],max:[0,1,.01]};
export const materialDefaults={preset:"Auto Enhance"};
