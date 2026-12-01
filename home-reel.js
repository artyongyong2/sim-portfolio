function shuffled(items, previous) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  if (result.length > 1 && result[0].key === previous) {
    [result[0], result[1]] = [result[1], result[0]];
  }
  return result;
}

class HomeReelPlayer {
  constructor(root) {
    this.root = root;
    this.settings = JSON.parse(root.dataset.homeReel);
    this.motion = matchMedia("(prefers-reduced-motion: reduce)");
    const connection = navigator.connection;
    this.wanted = this.settings.autoplay && !this.motion.matches &&
      !connection?.saveData && !["slow-2g", "2g", "3g"].includes(connection?.effectiveType);
    this.art = root.querySelector(".hero-art");
    this.artLink = root.querySelector(".hero-art-link");
    this.label = root.querySelector(".hero-label");
    this.posterCaption = root.querySelector("[data-reel-poster-caption]");
    this.posterHref = this.artLink.getAttribute("href");
    this.posterMode = this.artLink.hasAttribute("data-still") ? "image" : this.posterHref ? "detail" : "thumbnail";
    this.posterLabel = this.artLink.getAttribute("aria-label");
    this.button = root.querySelector("[data-reel-toggle]");
    const captions = root.querySelectorAll("[data-reel-caption]");
    this.slots = [...root.querySelectorAll("[data-reel-video]")].map((video,i)=>({video, caption:captions[i]}));
    this.queue = [];
    this.failed = new Set();
    this.hasCycle = false;
    this.active = null;
    this.pending = null;
    this.transition = null;
    this.onScreen = false;
    this.frame = 0;

    this.button.hidden = false;
    this.button.addEventListener("click",()=>this.toggle());
    this.motion.addEventListener("change",event=>{
      if(event.matches){this.wanted=false; this.suspend();}
    });
    this.observer = new IntersectionObserver(entries=>{
      this.onScreen=entries.some(entry=>entry.isIntersecting && entry.intersectionRatio>=0.5);
      this.update();
    },{threshold:[0,0.5]});
    this.observer.observe(this.art);
    document.addEventListener("visibilitychange",()=>this.update());
    window.addEventListener("pagehide",()=>this.suspend());
    window.addEventListener("pageshow",()=>this.update());
    this.updateButton();
  }

  updateButton() {
    this.button.classList.toggle("is-playing",this.wanted);
    this.button.setAttribute("aria-label",this.wanted?"쇼릴 일시정지":"쇼릴 재생");
  }

  toggle() {
    this.wanted=!this.wanted;
    if(this.wanted){
      if(!this.pending && (!this.active || this.active.done)) {
        if(!this.settings.repeat || this.failed.size===this.settings.items.length){
          this.failed.clear();
          this.hasCycle=false;
        }
        this.prepare();
      }
      const slot=this.active && !this.active.done?this.active:this.pending;
      if(slot && !slot.video.error) this.start(slot);
    }
    this.update();
  }

  update() {
    if(this.wanted && this.onScreen && !document.hidden) this.schedule();
    else this.suspend();
    this.updateButton();
  }

  suspend(keepPending=false) {
    cancelAnimationFrame(this.frame);
    this.frame=0;
    for(const slot of this.slots) if(slot.item) slot.video.pause();
    if(this.transition) this.finishTransition();
    if(this.pending && !keepPending){
      if(!this.failed.has(this.pending.item.key)) this.queue.unshift(this.pending.item);
      this.clear(this.pending);
      this.pending=null;
    }
    this.updateButton();
  }

  schedule() {
    if(!this.frame) this.frame=requestAnimationFrame(now=>this.tick(now));
  }

  nextItem() {
    while(true){
      const item=this.queue.shift();
      if(item){if(!this.failed.has(item.key))return item; continue;}
      if(this.hasCycle && !this.settings.repeat)return null;
      const playable=this.settings.items.filter(item=>!this.failed.has(item.key));
      if(!playable.length)return null;
      this.hasCycle=true;
      this.queue=this.settings.order==="shuffle"?shuffled(playable,this.active?.item.key):playable;
    }
  }

  prepare() {
    if(this.pending || this.transition)return;
    const item=this.nextItem();
    if(!item)return;
    const slot=this.slots.find(slot=>slot!==this.active);
    const {video,caption}=slot;
    slot.item=item;
    slot.token={};
    slot.end=item.end;
    slot.deadline=performance.now()+12000;
    slot.done=false;
    slot.started=false;
    slot.ready=false;
    slot.starting=false;
    caption.querySelector("strong").textContent=item.title;
    caption.lastElementChild.textContent=item.description;
    video.muted=true;
    video.preload=this.active ? "metadata" : "auto";
    video.src=`${item.src}#t=${item.start},${item.end}`;
    // Setting before metadata makes this the default playback start position.
    video.currentTime=item.start;
    this.pending=slot;
  }

  clear(slot) {
    slot.item=null;
    slot.token=null;
    slot.video.pause();
    slot.video.removeAttribute("src");
    slot.video.preload="none";
    slot.video.load();
    for(const element of [slot.video,slot.caption])element.classList.remove("is-current","is-incoming");
    slot.caption.setAttribute("aria-hidden","true");
  }

  ready(slot) {
    const {video,item}=slot;
    if(video.readyState>=1 && Number.isFinite(video.duration)){
      slot.end=Math.min(item.end,video.duration);
      if(item.start>=slot.end) return false;
      if(!video.seeking && video.currentTime<item.start-0.03) video.currentTime=item.start;
    }
    slot.ready=slot.ready||(!video.seeking && video.readyState>=2 && video.currentTime>=item.start-0.03);
    return slot.ready;
  }

  start(slot) {
    if(slot.starting || !slot.video.paused)return;
    const {video,token}=slot;
    slot.starting=true;
    slot.lastAdvance=performance.now();
    video.play().then(()=>{
      if(slot.token!==token)return;
      slot.starting=false;
      slot.started=true;
      if(!this.wanted || !this.onScreen || document.hidden)video.pause();
    }).catch(error=>{
      if(slot.token!==token)return;
      slot.starting=false;
      if(error.name==="AbortError")return;
      if(error.name==="NotAllowedError"){
        this.wanted=false;
        this.suspend(true);
        if(this.active && this.active.done)this.showPoster();
      }else{
        this.failed.add(slot.item.key);
        slot.done=true;
      }
    });
  }

  stopAtEnd(slot) {
    if(slot.done || !slot.started || slot.video.seeking)return;
    const {video,end,item}=slot;
    if(!video.ended && video.currentTime<end-0.012)return;
    slot.done=true;
    video.pause();
    if(video.currentTime>end+0.03)video.currentTime=Math.max(item.start,end-0.025);
  }

  setLink(item) {
    const href=item ? item.href : this.posterHref;
    const mode=item?.mode ?? this.posterMode;
    for (const link of [this.artLink,this.label]) {
      if(href)link.setAttribute("href",href);
      else link.removeAttribute("href");
      link.toggleAttribute("data-still",mode==="image");
      link.toggleAttribute("data-work-link",mode==="detail");
    }
    this.artLink.setAttribute("aria-label",item?.title||this.posterLabel);
    this.posterCaption.setAttribute("aria-hidden",String(Boolean(item)));
    this.slots.forEach(slot=>slot.caption.setAttribute("aria-hidden",String(!item||slot.item!==item)));
  }

  showPoster() {
    if(this.transition)this.finishTransition();
    if(this.active){this.clear(this.active); this.active=null;}
    this.setLink(null);
  }

  promote(now,fade) {
    const next=this.pending;
    if(!next.started){this.start(next); return;}
    const previous=this.active;
    this.active=next;
    next.lastTime=next.video.currentTime;
    next.lastAdvance=now;
    this.pending=null;
    this.root.style.setProperty("--reel-fade",`${fade}s`);
    if(previous && fade>0){
      next.video.classList.add("is-incoming");
      next.caption.classList.add("is-incoming");
      this.transition={previous, mid:now+fade*500, end:now+fade*1000, linked:false};
    }else{
      if(previous)this.clear(previous);
      next.video.classList.add("is-current");
      next.caption.classList.add("is-current");
      this.setLink(next.item);
    }
  }

  finishTransition() {
    this.clear(this.transition.previous);
    for(const element of [this.active.video,this.active.caption]){
      element.classList.add("is-current");
      element.classList.remove("is-incoming");
    }
    this.setLink(this.active.item);
    this.transition=null;
  }

  tick(now) {
    this.frame=0;
    if(!this.wanted || !this.onScreen || document.hidden)return;
    if(this.transition){
      this.stopAtEnd(this.transition.previous);
      if(!this.transition.linked && now>=this.transition.mid){
        this.setLink(this.active.item);
        this.transition.linked=true;
      }
      if(now>=this.transition.end)this.finishTransition();
    }
    const current=this.active;
    if(current){
      const position=current.video.currentTime;
      if(position!==current.lastTime || current.video.paused){
        current.lastTime=position;
        current.lastAdvance=now;
      }
      if(!current.done && now-current.lastAdvance>=12000)this.failed.add(current.item.key);
      if(current.video.error || this.failed.has(current.item.key)){
        this.failed.add(current.item.key);
        this.showPoster();
      }else{
        this.stopAtEnd(current);
        if(!current.done && current.video.paused)this.start(current);
      }
    }
    const remaining=this.active && !this.active.done?this.active.end-this.active.video.currentTime:0;
    if(remaining<=Math.max(2.75,this.settings.fade+1.5))this.prepare();
    if(this.pending){
      const slot=this.pending;
      if(!slot.ready && remaining<=1.15)slot.video.preload="auto";
      if(slot.video.error || this.failed.has(slot.item.key) || (!slot.ready && now>=slot.deadline) ||
          (slot.video.readyState>=1 && Number.isFinite(slot.video.duration) && slot.item.start>=slot.video.duration)){
        this.failed.add(slot.item.key);
        this.clear(slot);
        this.pending=null;
      }else{
        const fade=this.motion.matches?0:Math.min(this.settings.fade,(slot.end-slot.item.start)/2);
        if(this.ready(slot) && remaining<=fade+0.02)this.promote(now,fade);
      }
    }else if(!this.transition && (!this.active || this.active.done) &&
        ((!this.settings.repeat && this.hasCycle && !this.queue.length) || this.failed.size===this.settings.items.length)){
      this.wanted=false;
      if(this.failed.size===this.settings.items.length)this.showPoster();
      this.updateButton();
      return;
    }
    this.schedule();
  }
}

const homeReelRoot=document.querySelector("[data-home-reel]");
if(homeReelRoot && "IntersectionObserver" in window){
  const startHomeReel=()=>new HomeReelPlayer(homeReelRoot);
  if(document.readyState==="complete") startHomeReel();
  else window.addEventListener("load",startHomeReel,{once:true});
}
