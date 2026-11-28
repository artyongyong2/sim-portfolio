let activeVideo;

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

function createPlayer(figure) {
  const stage = figure.querySelector(".video-stage");
  const video = document.createElement("video");
  const state = {video, end:null, clearFade(){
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
    fallback.textContent = "원본 영상 열기";
    stage.replaceChildren(fallback);
    figure.classList.remove("has-player");
    players.delete(figure);
  });
  stage.replaceChildren(video);
  figure.classList.add("has-player");
  players.set(figure, state);
  return state;
}

function play(figure, trigger,automatic=false) {
  const state = players.get(figure) || createPlayer(figure);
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
  const auto=document.querySelector(".video-stage [data-auto=true][data-muted=true]");
  if(auto){
    const observer=new IntersectionObserver(([entry])=>{
      if(!entry.isIntersecting)return;
      observer.disconnect();
      if(!activeVideo||activeVideo.paused)play(auto.closest("[data-video]"),auto,true);
    },{threshold:.6});
    observer.observe(auto.closest(".video-stage"));
  }
}

function showImage(anchor, selectedImage) {
  const group=anchor.closest(".project-detail");
  const images=group?[...group.querySelectorAll("[data-still]")].filter(link=>!link.closest("[hidden]")):[anchor];
  let index=Math.max(0,images.indexOf(anchor));
  const dialog = document.createElement("dialog");
  dialog.className = "lightbox";
  dialog.setAttribute("aria-label", "작업 이미지");
  const header = document.createElement("div");
  header.className = "lightbox-header";
  const zoom = document.createElement("button");
  zoom.type = "button";
  zoom.textContent = "원본 크기";
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "닫기";
  close.autofocus = true;
  close.onclick = () => dialog.close();
  const viewport = document.createElement("div");
  viewport.className = "lightbox-viewport";
  viewport.tabIndex = 0;
  viewport.setAttribute("aria-label", "이미지 감상 영역");
  const image = new Image();
  const count=document.createElement("output");
  count.setAttribute("aria-live","polite");
  function show(offset=0) {
    index=Math.max(0,Math.min(images.length-1,index+offset));
    image.src=selectedImage?.currentSrc||images[index].href;
    image.alt=selectedImage?.alt||images[index].querySelector("img")?.alt||images[index].getAttribute("aria-label")||"작업 이미지";
    count.textContent=`${index+1} / ${images.length}`;
    viewport.scrollTo(0,0);
  }
  zoom.onclick = () => {
    const zoomed = dialog.classList.toggle("is-zoomed");
    zoom.textContent = zoomed ? "화면에 맞춤" : "원본 크기";
    viewport.scrollTo(0, 0);
  };
  if(images.length>1){
    for(const [offset,label] of [[-1,"이전 이미지"],[1,"다음 이미지"]]){
      const button=document.createElement("button");
      button.type="button";
      button.textContent=label;
      button.onclick=()=>show(offset);
      header.append(button);
    }
    header.append(count);
    dialog.addEventListener("keydown",event=>{
      if(!["ArrowLeft","ArrowRight"].includes(event.key)||dialog.classList.contains("is-zoomed"))return;
      event.preventDefault();
      show(event.key==="ArrowLeft"?-1:1);
    });
    let touch;
    viewport.addEventListener("touchstart",event=>{touch=event.touches[0];},{passive:true});
    viewport.addEventListener("touchend",event=>{
      if(!touch||dialog.classList.contains("is-zoomed"))return;
      const end=event.changedTouches[0], x=end.clientX-touch.clientX, y=end.clientY-touch.clientY;
      if(Math.abs(x)>45&&Math.abs(x)>Math.abs(y))show(x<0?1:-1);
      touch=null;
    },{passive:true});
  }
  show();
  header.append(zoom, close);
  viewport.append(image);
  dialog.append(header, viewport);
  document.body.append(dialog);
  dialog.addEventListener("click", event => {
    if (event.target === dialog) {
      const box = dialog.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right ||
          event.clientY < box.top || event.clientY > box.bottom) dialog.close();
    }
  });
  dialog.addEventListener("close", () => {
    dialog.remove();
    anchor.focus({preventScroll:true});
  }, {once:true});
  dialog.showModal();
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
  const anchor = event.target.closest("a");
  if (!anchor || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (anchor.hasAttribute("data-play")) {
    event.preventDefault();
    play(anchor.closest("[data-video]"), anchor);
  } else if (anchor.hasAttribute("data-still") && typeof HTMLDialogElement !== "undefined") {
    event.preventDefault();
    showImage(anchor,event.target.closest(".companion-grid img"));
  }
});
