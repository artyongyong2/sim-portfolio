let activeVideo;

function initCompanyFocus(section){
  const rows=[...section.querySelectorAll(":scope > .work-row")];
  if(!rows.length)return;
  let active,hover,preview,pending=false,lastScroll=scrollY;
  function setActive(row){
    if(active===row)return;
    active?.classList.remove("is-company-focused");
    active=row;
    active?.classList.add("is-company-focused");
    section.classList.toggle("has-company-focus",Boolean(row));
  }
  function render(){
    pending=false;
    if(preview||hover){setActive(preview||hover);return;}
    const height=window.visualViewport?.height||innerHeight;
    const center=height*.51;
    let best,current;
    for(const row of rows){
      const {top,bottom,height:rowHeight}=row.getBoundingClientRect();
      const exposure=Math.min(height,bottom)-Math.max(0,top);
      if(exposure<2||!rowHeight)continue;
      const distance=Math.abs((top+bottom)/2-center)/height;
      const score=distance+(1-exposure/Math.min(height,rowHeight))*.27;
      if(row===active)current=score;
      if(!best||score<best.score)best={row,score};
    }
    if(current!==undefined&&best&&current-best.score<.055)return;
    setActive(best?.row);
  }
  function schedule(){
    if(!pending){pending=true;requestAnimationFrame(render);}
  }
  const finePointer=matchMedia("(any-hover:hover) and (any-pointer:fine)");
  section.addEventListener("pointermove",event=>{
    if(!finePointer.matches||event.pointerType!=="mouse"||event.buttons)return;
    const row=event.target.closest(".work-row");
    if(row!==hover){hover=row;schedule();}
  },{passive:true});
  section.addEventListener("pointerleave",()=>{hover=null;schedule();});
  window.addEventListener("scroll",()=>{
    if(scrollY!==lastScroll){lastScroll=scrollY;hover=null;}
    schedule();
  },{passive:true});
  window.addEventListener("resize",schedule,{passive:true});
  section.addEventListener("company-focus-preview",event=>{
    const {id,muted}=event.detail||{};
    if(!id)preview=null;
    else if(muted){
      const others=rows.filter(row=>row.dataset.companyOrg!==id);
      preview=others.find(row=>{
        const bounds=row.getBoundingClientRect();
        return bounds.top<innerHeight&&bounds.bottom>0;
      })||others[0];
    }else preview=active?.dataset.companyOrg===id?active:rows.find(row=>row.dataset.companyOrg===id);
    schedule();
  });
  schedule();
}
for(const section of document.querySelectorAll("[data-company-focus]"))initCompanyFocus(section);

const carousels = [...document.querySelectorAll("[data-carousel]")].map(carousel => {
  const track=carousel.querySelector(".carousel-track"), controls=carousel.querySelector(".carousel-controls");
  const cards=[...track.children], buttons=[...controls.querySelectorAll("button")];
  const step=()=>cards[1] ? cards[1].offsetLeft-cards[0].offsetLeft : track.clientWidth;
  const update=()=>{
    const max=track.scrollWidth-track.clientWidth, start=Math.round(track.scrollLeft/step())+1;
    const end=Math.min(cards.length,start+Math.round(track.clientWidth/step())-1);
    controls.hidden=max<2;
    track.tabIndex=max>=2?0:-1;
    buttons[0].disabled=track.scrollLeft<2;
    buttons[1].disabled=track.scrollLeft>=max-2;
    controls.querySelector("output").textContent=`${start}–${end} / ${cards.length}`;
  };
  function move(direction) {
    track.scrollBy({left:direction*step(),behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
  }
  controls.addEventListener("click",event=>{
    const button=event.target.closest("[data-step]");
    if(button)move(Number(button.dataset.step));
  });
  track.addEventListener("keydown",event=>{
    if(event.target!==track||!["ArrowLeft","ArrowRight"].includes(event.key))return;
    event.preventDefault();
    move(event.key==="ArrowLeft"?-1:1);
  });
  let drag, suppressClick=false;
  track.addEventListener("pointerdown",event=>{
    suppressClick=false;
    if(event.pointerType!=="mouse"||event.button||controls.hidden)return;
    drag={id:event.pointerId,x:event.clientX,left:track.scrollLeft};
  });
  track.addEventListener("pointermove",event=>{
    if(!drag||!event.buttons)return;
    const offset=event.clientX-drag.x;
    if(!suppressClick&&Math.abs(offset)<6)return;
    if(!suppressClick)track.setPointerCapture(drag.id);
    suppressClick=true;
    track.classList.add("is-dragging");
    track.scrollLeft=drag.left-offset;
  });
  for(const type of ["pointerup","pointercancel","lostpointercapture"])track.addEventListener(type,()=>{
    drag=null;
    track.classList.remove("is-dragging");
  });
  track.addEventListener("dragstart",event=>{
    if(!document.documentElement.classList.contains("is-editing"))event.preventDefault();
  });
  track.addEventListener("click",event=>{
    if(!suppressClick)return;
    event.preventDefault();
    event.stopPropagation();
    suppressClick=false;
  },true);
  track.addEventListener("scroll",update,{passive:true});
  new ResizeObserver(update).observe(track);
  update();
  return {track,key:carousel.closest("[data-company]").dataset.company};
});

const posterObserver=new IntersectionObserver(entries=>{
  for(const {target,isIntersecting} of entries){
    if(!isIntersecting)continue;
    target.src=target.dataset.posterSrc;
    posterObserver.unobserve(target);
  }
},{rootMargin:"80px"});
for(const poster of document.querySelectorAll("[data-poster-src]"))posterObserver.observe(poster);

for (const comparison of document.querySelectorAll("[data-compare]")) {
  comparison.addEventListener("click", event => {
    const choice = event.target.closest("[data-choice]");
    if (!choice) return;
    for (const button of comparison.querySelectorAll("[data-choice]")) {
      button.setAttribute("aria-pressed", String(choice === button));
    }
    for (const panel of comparison.querySelectorAll("[data-panel]")) {
      panel.hidden = panel.dataset.panel !== choice.dataset.choice;
    }
  });
}

const players = new WeakMap();

function createPlayer(figure, stage) {
  const video = document.createElement("video");
  const state = {video, end:null, clearFade(){
    state.overlay?.pause();
    state.overlay?.remove();
    state.overlay=null;
    state.fading=false;
    for(const animation of video.getAnimations())animation.cancel();
  }};
  video.controls = true;
  video.playsInline = true;
  video.preload = "metadata";
  video.tabIndex = 0;
  video.setAttribute("aria-label", figure.dataset.label);
  video.src = figure.dataset.video;
  video.addEventListener("loadedmetadata",()=>{
    if(video.videoWidth&&video.videoHeight&&stage.classList.contains("lightbox-viewport"))
      stage.style.setProperty("--video-ratio",video.videoWidth+"/"+video.videoHeight);
  });
  video.addEventListener("play", () => {
    if (activeVideo && activeVideo !== video) activeVideo.pause();
    activeVideo = video;
  });
  const finish=()=>{
    if(state.end===null)return;
    const end=state.end;
    if(state.repeat){
      const overlay=state.overlay;
      const next=overlay?.readyState>=2?overlay.currentTime:state.start;
      video.currentTime=Math.min(next,end-.01);
      state.clearFade();
      if(state.effect==="fade")video.animate([{opacity:0},{opacity:1}],state.fade*1000);
      if(video.paused)video.play().catch(()=>{});
      return;
    }
    state.end = null;
    video.pause();
    if (end < video.duration) video.currentTime = end;
  };
  video.addEventListener("timeupdate", () => {
    if (state.end===null||video.seeking)return;
    const remaining=state.end-video.currentTime;
    if(remaining<=0){finish();return;}
    if(!state.repeat||state.fading||state.effect==="none"||remaining>state.fade)return;
    state.fading=true;
    if(state.effect==="fade"){
      video.animate([{opacity:1},{opacity:0}],{duration:remaining*1000,fill:"forwards"});
    }else{
      const overlay=document.createElement("video");
      overlay.muted=true;
      overlay.playsInline=true;
      overlay.className="clip-overlay";
      overlay.src=figure.dataset.video;
      overlay.currentTime=state.start;
      overlay.setAttribute("aria-hidden","true");
      state.overlay=overlay;
      stage.append(overlay);
      overlay.play().then(()=>{
        if(state.overlay===overlay)overlay.animate([{opacity:0},{opacity:1}],{duration:Math.max(50,(state.end-video.currentTime)*1000),fill:"forwards"});
      }).catch(()=>overlay.remove());
    }
  });
  video.addEventListener("seeking", () => {
    if (state.end !== null && video.currentTime > state.end){state.end=null;state.clearFade();}
  });
  video.addEventListener("ended",finish);
  video.addEventListener("pause",()=>{if(!video.ended)state.clearFade();});
  video.addEventListener("error", () => {
    const fallback = document.createElement("a");
    fallback.className = "play";
    fallback.href = figure.dataset.video;
    fallback.textContent = "영상 로딩 실패 · 원본 영상 열기";
    stage.replaceChildren(fallback);
    if(players.get(figure)===state){
      figure.classList.remove("has-player");
      players.delete(figure);
    }
  });
  stage.replaceChildren(video);
  return state;
}

function play(figure, trigger,automatic=false) {
  let state=players.get(figure);
  if(!state){
    state=createPlayer(figure,figure.querySelector(".video-stage"));
    figure.classList.add("has-player");
    players.set(figure,state);
  }
  startPlayback(state,trigger,automatic);
}

function startPlayback(state,trigger,automatic=false){
  const {video} = state;
  const isRange = trigger.dataset.play === "range";
  const start = isRange ? Number(trigger.dataset.start) : 0;
  state.clearFade();
  state.start=start;
  state.end = isRange ? Number(trigger.dataset.end) : null;
  state.repeat=isRange&&trigger.dataset.repeat==="true";
  state.effect=isRange&&state.repeat&&!matchMedia("(prefers-reduced-motion: reduce)").matches?trigger.dataset.effect:"none";
  state.fade=isRange?Math.max(0,Math.min(Number(trigger.dataset.fade)||0,(state.end-start)/3)):0;
  video.muted=isRange&&trigger.dataset.muted==="true";
  video.currentTime = start;
  if(!automatic)video.focus({preventScroll:true});
  video.play().catch(() => {
    // Keep native controls available if the browser requires a second gesture.
  });
}

if(!matchMedia("(prefers-reduced-motion: reduce)").matches&&!navigator.connection?.saveData){
  const auto=document.querySelector(".video-figure:not(.gallery *) .video-stage [data-auto=true][data-muted=true]");
  if(auto){
    const observer=new IntersectionObserver(([entry])=>{
      if(!entry.isIntersecting)return;
      observer.disconnect();
      if(!activeVideo||activeVideo.paused)play(auto.closest("[data-video]"),auto,true);
    },{threshold:.6});
    observer.observe(auto.closest(".video-stage"));
  }
}

function showMedia(anchor, selectedImage) {
  const galleryVideo="[data-video] .video-stage [data-play]";
  const videoAnchor=anchor.closest(".gallery")&&anchor.closest("[data-video]")?.querySelector(galleryVideo);
  const initial=videoAnchor||anchor;
  const group=anchor.closest(".project-detail");
  const selector="[data-gallery-group]";
  const singleGroup=!initial.matches(selector)&&initial.closest(selector);
  const outerEntries=group?[...group.querySelectorAll(`${selector}, [data-still], .gallery ${galleryVideo}`)].filter(link=>{
    if(link.closest("[hidden]"))return false;
    const parent=link.closest(selector);
    return !parent||(parent===singleGroup?link!==parent:link===parent);
  }):[initial];
  let entries=outerEntries,index=Math.max(0,entries.indexOf(initial)),groupIndex=null,player,removeGroup,closing=false;
  const dialog = document.createElement("dialog");
  dialog.className = "lightbox";
  dialog.setAttribute("aria-label", "작업 미디어 감상");
  const header = document.createElement("div");
  header.className = "lightbox-header";
  const back=document.createElement("button");
  back.type="button";
  back.textContent="그룹으로 돌아가기";
  back.onclick=returnToGroup;
  header.append(back);
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "닫기";
  close.autofocus = true;
  close.onclick = dismiss;
  const viewport = document.createElement("div");
  viewport.className = "lightbox-viewport";
  viewport.tabIndex = 0;
  viewport.setAttribute("aria-label", "미디어 감상 영역");
  const image = new Image();
  const imageZoom = lightboxImageZoom(viewport,image,offset=>show(offset));
  const count=document.createElement("output");
  count.setAttribute("aria-live","polite");
  const steps=[];
  function release(state){
    const {video}=state;
    state.clearFade();
    state.end=null;
    video.pause();
    if(activeVideo===video)activeVideo=null;
    video.removeAttribute("src");
    video.load();
  }
  function stop(){
    if(player){release(player);player=null;}
    removeGroup?.();
    removeGroup=null;
  }
  function returnToGroup(){
    const member=index;
    entries=outerEntries;
    index=groupIndex;
    groupIndex=null;
    show();
    viewport.querySelectorAll(".lightbox-group-target")[member]?.focus({preventScroll:true});
  }
  function showGroup(entry){
    const mosaic=document.createElement("div");
    mosaic.className="gallery-group lightbox-group";
    mosaic.dataset.columns=entry.dataset.columns;
    const members=[];
    for(const tile of entry.querySelectorAll(":scope > .gallery-group-tile")){
      const panel=document.createElement("div");
      panel.className="gallery-group-tile";
      for(const frame of tile.querySelectorAll(".media-figure > .media-frame")){
        const trigger=frame.querySelector("[data-play]");
        let stage;
        if(trigger){
          stage=frame.cloneNode(true);
          for(const poster of stage.querySelectorAll("[data-poster-src]"))poster.src=poster.dataset.posterSrc;
          stage.querySelector(".play")?.remove();
        }else{
          stage=document.createElement("div");
          stage.className="media-frame";
          const still=new Image();
          still.src=frame.href;
          still.alt=frame.querySelector("img")?.alt||"";
          stage.append(still);
        }
        const member=members.push(trigger||frame)-1;
        const open=document.createElement("button");
        open.type="button";
        open.className="lightbox-group-target";
        const label=trigger?.getAttribute("aria-label")||frame.querySelector("img")?.alt||`미디어 ${member+1}`;
        open.setAttribute("aria-label",label+" · 개별 확대");
        if(trigger){
          const icon=document.createElement("span");
          icon.className="lightbox-group-play";
          icon.textContent="▶";
          icon.setAttribute("aria-hidden","true");
          open.append(icon);
        }
        open.onclick=()=>{
          if(closing)return;
          groupIndex=index;
          entries=members;
          index=member;
          show();
          back.focus({preventScroll:true});
        };
        stage.append(open);
        panel.append(stage);
      }
      mosaic.append(panel);
    }
    viewport.replaceChildren(mosaic);
    function fit(){
      const height=Math.min(innerHeight*.84,innerHeight*.96-header.offsetHeight-26);
      layoutGalleryGroup(mosaic,viewport.clientWidth,height);
    }
    const events=new AbortController();
    for(const type of ["load","loadedmetadata"])mosaic.addEventListener(type,fit,{capture:true,signal:events.signal});
    window.addEventListener("resize",fit,{signal:events.signal});
    fit();
    removeGroup=()=>events.abort();
  }
  function dismiss(){
    if(closing)return;
    closing=true;
    player?.video.pause();
    player?.clearFade();
    if(matchMedia("(prefers-reduced-motion: reduce)").matches){dialog.close();return;}
    dialog.classList.add("is-closing");
    dialog.animate([{opacity:1,transform:"scale(1)"},{opacity:0,transform:"scale(.985)"}],
      {duration:150,easing:"ease-in",fill:"forwards"}).finished.then(()=>dialog.close());
  }
  function show(offset=0,trigger) {
    const next=Math.max(0,Math.min(entries.length-1,index+offset));
    if(closing||(offset&&next===index))return;
    stop();
    index=next;
    const entry=entries[index];
    const movie=entry.hasAttribute("data-play");
    const composite=entry.matches(selector);
    back.hidden=groupIndex===null;
    imageZoom.setActive(!movie&&!composite);
    viewport.classList.toggle("is-video",movie);
    viewport.classList.toggle("is-group",composite);
    dialog.classList.toggle("is-group",composite);
    dialog.classList.toggle("is-group-member",groupIndex!==null);
    viewport.style.removeProperty("--video-ratio");
    if(composite)showGroup(entry);
    else if(movie){
      player=createPlayer(entry.closest("[data-video]"),viewport);
      startPlayback(player,trigger||entry,true);
    }else{
      image.src=entry.href;
      image.alt=(entry===initial&&selectedImage?.alt)||entry.querySelector("img")?.alt||entry.getAttribute("aria-label")||"작업 이미지";
      viewport.replaceChildren(image);
      imageZoom.reset();
    }
    count.textContent=`${index+1} / ${entries.length}`;
    count.hidden=entries.length<2;
    count.setAttribute("aria-label",groupIndex===null?"전체 미디어":"그룹 내 미디어");
    for(const [direction,button] of steps){
      button.hidden=entries.length<2;
      button.setAttribute("aria-disabled",String(index+direction<0||index+direction>=entries.length));
    }
    viewport.scrollTo(0,0);
  }
  if(entries.length>1||entries.some(entry=>entry.matches(selector))){
    for(const [offset,label] of [[-1,"이전 미디어"],[1,"다음 미디어"]]){
      const button=document.createElement("button");
      button.type="button";
      button.textContent=label;
      button.onclick=()=>show(offset);
      steps.push([offset,button]);
      header.append(button);
    }
    header.append(count);
    dialog.addEventListener("keydown",event=>{
      if(!["ArrowLeft","ArrowRight"].includes(event.key)||event.target.closest("video"))return;
      event.preventDefault();
      show(event.key==="ArrowLeft"?-1:1);
    });
    let touch;
    viewport.addEventListener("touchstart",event=>{touch=event.touches[0];},{passive:true});
    viewport.addEventListener("touchend",event=>{
      if(!touch||viewport.matches(".is-still,.is-video"))return;
      const end=event.changedTouches[0], x=end.clientX-touch.clientX, y=end.clientY-touch.clientY;
      if(Math.abs(x)>45&&Math.abs(x)>Math.abs(y))show(x<0?1:-1);
      touch=null;
    },{passive:true});
  }
  header.append(imageZoom.controls, close);
  dialog.append(header, viewport);
  document.body.append(dialog);
  dialog.addEventListener("click", event => {
    if(dialog.classList.contains("is-group")&&!event.composedPath().includes(header)&&
       !event.composedPath().some(node=>node.classList?.contains("lightbox-group"))){
      dismiss();
      return;
    }
    if (event.target === dialog) {
      const box = dialog.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right ||
          event.clientY < box.top || event.clientY > box.bottom) dismiss();
    }
  });
  dialog.addEventListener("cancel",event=>{
    event.preventDefault();
    if(groupIndex===null)dismiss();
    else returnToGroup();
  });
  window.addEventListener("pagehide",stop);
  dialog.addEventListener("close", () => {
    stop();
    imageZoom.dispose();
    window.removeEventListener("pagehide",stop);
    dialog.remove();
    anchor.focus({preventScroll:true});
  }, {once:true});
  dialog.showModal();
  show(0,videoAnchor?anchor:undefined);
}

function lightboxImageZoom(viewport,image,navigate){
  const controls=document.createElement("div");
  controls.className="lightbox-zoom";
  const percent=document.createElement("output");
  percent.setAttribute("aria-label","이미지 확대 배율");
  const points=new Map();
  let fit=1,scale=1,x=0,y=0,active=false,atFit=true,gesture;
  const limit=(value,min,max)=>Math.min(max,Math.max(min,value));
  const button=(label,description,action)=>{
    const node=document.createElement("button");
    node.type="button";node.textContent=label;node.setAttribute("aria-label",description);
    node.onclick=action;return node;
  };
  const center=()=>({x:viewport.clientWidth/2,y:viewport.clientHeight/2});
  const local=event=>{
    const box=viewport.getBoundingClientRect();
    return {x:event.clientX-box.left,y:event.clientY-box.top};
  };
  function paint(){
    const middle=center();
    const maxX=Math.max(0,image.naturalWidth*scale/2-middle.x);
    const maxY=Math.max(0,image.naturalHeight*scale/2-middle.y);
    x=limit(x,-maxX,maxX);y=limit(y,-maxY,maxY);
    image.style.width=image.naturalWidth+"px";
    image.style.height=image.naturalHeight+"px";
    image.style.transform=`translate(-50%, -50%) translate(${x}px, ${y}px) scale(${scale})`;
    percent.value=Math.round(scale*100)+"%";
    viewport.classList.toggle("can-pan",maxX>0||maxY>0);
  }
  function change(next,from=center(),to=from){
    if(!active||!image.naturalWidth)return;
    const middle=center(),previous=scale;
    scale=limit(next,Math.min(fit*.25,1),Math.max(4,fit*4));
    x=to.x-middle.x-(from.x-middle.x-x)*scale/previous;
    y=to.y-middle.y-(from.y-middle.y-y)*scale/previous;
    atFit=false;
    paint();
  }
  function resize(){
    if(!active||!image.naturalWidth||!viewport.clientWidth||!viewport.clientHeight)return;
    fit=Math.min(viewport.clientWidth/image.naturalWidth,viewport.clientHeight/image.naturalHeight);
    if(atFit)scale=fit;
    paint();
  }
  function reset(){
    atFit=true;x=y=0;resize();
  }
  const observer=new ResizeObserver(resize);
  observer.observe(viewport);
  image.addEventListener("load",reset);
  image.draggable=false;
  controls.append(button("−","이미지 축소",()=>change(scale/1.25)),percent,
    button("+","이미지 확대",()=>change(scale*1.25)),button("원본 크기","원본 크기",()=>change(1)),
    button("맞춤","화면에 맞춤",reset));
  viewport.addEventListener("wheel",event=>{
    if(!active)return;
    event.preventDefault();
    const delta=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?viewport.clientHeight:1);
    change(scale*Math.exp(-limit(delta,-240,240)*.003),local(event));
  },{passive:false});
  viewport.addEventListener("dblclick",()=>{if(active)reset();});
  const pair=()=>{
    const [a,b]=points.values();
    return {center:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},distance:Math.hypot(a.x-b.x,a.y-b.y)};
  };
  viewport.addEventListener("pointerdown",event=>{
    if(!active||event.button!==0||points.size>=2)return;
    const point=local(event);
    if(!points.size)gesture={start:point,swipe:event.pointerType==="touch"&&atFit,multi:false};
    points.set(event.pointerId,point);
    if(points.size===2)gesture.multi=true;
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add("is-panning");
  });
  viewport.addEventListener("pointermove",event=>{
    const previous=points.get(event.pointerId);
    if(!previous)return;
    const before=points.size===2?pair():null;
    const point=local(event);
    points.set(event.pointerId,point);
    if(before){
      const after=pair();
      change(scale*after.distance/Math.max(1,before.distance),before.center,after.center);
    }else if(viewport.classList.contains("can-pan")){
      x+=point.x-previous.x;y+=point.y-previous.y;paint();
    }
  });
  function end(event){
    if(!points.delete(event.pointerId)||points.size)return;
    viewport.classList.remove("is-panning");
    if(event.type!=="pointerup"||!gesture?.swipe||gesture.multi)return;
    const point=local(event),dx=point.x-gesture.start.x,dy=point.y-gesture.start.y;
    if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy))navigate(dx<0?1:-1);
  }
  for(const type of ["pointerup","pointercancel","lostpointercapture"])viewport.addEventListener(type,end);
  return {controls,reset,dispose:()=>observer.disconnect(),setActive(value){
    active=value;controls.hidden=!value;
    points.clear();gesture=null;
    viewport.classList.remove("can-pan","is-panning");
    viewport.classList.toggle("is-still",value);
  }};
}

function layoutGalleryGroup(group,available,maxHeight=Infinity){
  const tiles=[...group.querySelectorAll(":scope > .gallery-group-tile")];
  if(!tiles.length)return;
  const mobile=matchMedia("(max-width:539px)").matches;
  const preferred=Math.min(mobile?2:Number(group.dataset.columns)||2,tiles.length);
  const frames=tiles.map(tile=>[...tile.querySelectorAll(".media-frame")].map(frame=>{
    const media=frame.querySelector("img,video:not(.clip-overlay)");
    const width=media?.naturalWidth||media?.videoWidth||Number(media?.getAttribute("width"));
    const height=media?.naturalHeight||media?.videoHeight||Number(media?.getAttribute("height"));
    return width&&height?width/height:0;
  }));
  const hasSingleMedia=frames.every(items=>items.length===1&&items[0]);
  if(tiles.length===preferred&&hasSingleMedia){
    const ratios=frames.flat();
    const average=ratios.reduce((sum,ratio)=>sum+ratio,0)/tiles.length;
    group.style.setProperty("--gallery-columns",preferred);
    group.style.setProperty("--gallery-tracks",ratios.map(ratio=>`minmax(0,${ratio}fr)`).join(" "));
    for(const tile of tiles){
      tile.style.setProperty("--gallery-cell-ratio",average);
      tile.classList.add("close-media-seams");
    }
    if(Number.isFinite(maxHeight))group.style.width=Math.max(1,Math.min(available,maxHeight*preferred*average-1))+"px";
    return;
  }
  group.style.removeProperty("--gallery-tracks");
  function plan(columns){
    const rows=[];
    let loss=.04*Math.abs(columns-preferred),heightPerColumn=0;
    for(let index=0;index<tiles.length;index+=columns){
      const items=frames.slice(index,index+columns);
      const ratios=items.flat().filter(Boolean).sort((a,b)=>a-b);
      const ratio=ratios.length?Math.sqrt(ratios[Math.floor((ratios.length-1)/2)]*ratios[Math.floor(ratios.length/2)]):1;
      const count=Math.max(1,...items.map(frames=>frames.length));
      heightPerColumn+=count/ratio;
      // Score the area left inside centered frames, plus empty end cells.
      loss+=(columns-items.length)*.28/tiles.length;
      loss+=ratios.reduce((sum,value)=>sum+1-Math.min(value/ratio,ratio/value),0)/tiles.length;
      rows.push({ratio,index,count:items.length});
    }
    return {columns,rows,heightPerColumn,loss};
  }
  let layout=plan(preferred);
  // Preserve square groups and mobile columns. On desktop, favor rows with
  // similar proportions when that leaves less blank space inside the cells.
  if(!mobile&&tiles.length>4&&!Number.isInteger(Math.sqrt(tiles.length))&&hasSingleMedia){
    for(const columns of [preferred-1,preferred+1]){
      if(columns<2||columns>tiles.length)continue;
      const alternate=plan(columns);
      if(alternate.loss<layout.loss)layout=alternate;
    }
  }
  group.style.setProperty("--gallery-columns",layout.columns);
  const width=Number.isFinite(maxHeight)?Math.max(1,Math.min(available,maxHeight*layout.columns/layout.heightPerColumn-1)):available;
  const cellWidth=width/layout.columns;
  for(const row of layout.rows){
    const cellHeight=cellWidth/row.ratio;
    for(let index=row.index;index<row.index+row.count;index++){
      const tile=tiles[index];
      tile.style.setProperty("--gallery-cell-ratio",row.ratio);
      const images=frames[index];
      const ratio=images.length===1?images[0]:0;
      // Seal rounding seams without enlarging images whose proportions differ visibly.
      const empty=ratio?Math.max(cellHeight-cellWidth/ratio,cellWidth-cellHeight*ratio):Infinity;
      tile.classList.toggle("close-media-seams",empty<=1);
    }
  }
  if(Number.isFinite(maxHeight))group.style.width=width+"px";
}

const galleryFocusItems=document.querySelectorAll(".gallery-grid > :is([data-gallery-group],.gallery-slot),.gallery .compare .media-figure");
for(const item of galleryFocusItems){
  item.dataset.galleryFocusItem="";
}
if(galleryFocusItems.length){
  const root=document.documentElement;
  document.addEventListener("pointermove",event=>{
    if(event.pointerType==="mouse"&&event.target.closest("[data-gallery-focus-item]"))root.setAttribute("data-gallery-pointer","");
  },{passive:true});
  document.addEventListener("keydown",()=>root.removeAttribute("data-gallery-pointer"),true);
}
const galleryGroups=[...document.querySelectorAll("[data-gallery-group]")];
if(galleryGroups.length){
  const fit=group=>layoutGalleryGroup(group,group.clientWidth);
  for(const group of galleryGroups){
    for(const type of ["load","loadedmetadata"])group.addEventListener(type,()=>fit(group),true);
    fit(group);
  }
  window.addEventListener("resize",()=>galleryGroups.forEach(fit),{passive:true});
}

const workReturnKey = "sim-portfolio:work-return";
const plainClick = event => !event.button && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
const workList = document.querySelector("[data-work-list]");
const backToWorks = document.querySelector("[data-back-to-works]");

if (workList) {
  workList.addEventListener("click", event => {
    const project = event.target.closest("[data-work-link]");
    if (!project || !plainClick(event)) return;
    try {
      sessionStorage.setItem(workReturnKey, JSON.stringify({from:location.href,to:project.href,top:window.scrollY,slides:Object.fromEntries(carousels.map(({track,key})=>[key,track.scrollLeft]))}));
    } catch {}
  });
  window.addEventListener("pageshow", event => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(workReturnKey));
      if (saved?.from !== location.href) return;
      const returned = event.persisted || performance.getEntriesByType("navigation")[0]?.type === "back_forward";
      if (!returned && !saved.returning) return;
      sessionStorage.removeItem(workReturnKey);
      requestAnimationFrame(()=>{
        window.scrollTo(0,saved.top);
        for(const {track,key} of carousels)track.scrollLeft=saved.slides?.[key]??0;
      });
    } catch {}
  });
}

backToWorks?.addEventListener("click", event => {
  if (!plainClick(event)) return;
  try {
    const saved = JSON.parse(sessionStorage.getItem(workReturnKey));
    if (saved?.to !== location.href) return;
    const navigation = window.navigation;
    const previous = navigation?.entries()[navigation.currentEntry.index - 1]?.url || document.referrer;
    if (history.length > 1 && saved.from === previous) {
      event.preventDefault();
      history.back();
    } else {
      sessionStorage.setItem(workReturnKey, JSON.stringify({...saved, returning:true}));
      event.preventDefault();
      location.assign(saved.from);
    }
  } catch {}
});

document.addEventListener("click", event => {
  if(event.defaultPrevented||!plainClick(event)||event.target.closest("[data-edit-type]"))return;
  const group=event.target.closest("[data-gallery-group]");
  if(group&&typeof HTMLDialogElement!=="undefined"&&
    (!document.documentElement.classList.contains("is-editing")||event.target.closest(".gallery-group-open"))){
    event.preventDefault();
    showMedia(group);
    return;
  }
  const anchor=event.target.closest("a")||
    event.target.closest(".gallery .video-stage")?.querySelector("[data-play]");
  if(!anchor)return;
  if (anchor.hasAttribute("data-play")) {
    event.preventDefault();
    if(anchor.closest(".gallery")&&typeof HTMLDialogElement!=="undefined")showMedia(anchor);
    else play(anchor.closest("[data-video]"), anchor);
  } else if (anchor.hasAttribute("data-still") && typeof HTMLDialogElement !== "undefined") {
    event.preventDefault();
    showMedia(anchor,event.target.closest(".companion-grid img"));
  }
});
document.addEventListener("keydown",event=>{
  if(!event.target.matches("[data-gallery-group]")||!["Enter"," "].includes(event.key)||typeof HTMLDialogElement==="undefined")return;
  event.preventDefault();
  showMedia(event.target);
});
