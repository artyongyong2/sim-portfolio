let activeVideo;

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
  const state = {video, end:null};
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
  video.addEventListener("timeupdate", () => {
    if (state.end === null || video.seeking || video.currentTime < state.end) return;
    const end = state.end;
    state.end = null;
    video.pause();
    if (end < video.duration) video.currentTime = end;
  });
  video.addEventListener("seeking", () => {
    if (state.end !== null && video.currentTime > state.end) state.end = null;
  });
  video.addEventListener("ended", () => { state.end = null; });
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

function play(figure, trigger) {
  const state = players.get(figure) || createPlayer(figure);
  const {video} = state;
  const isRange = trigger.dataset.play === "range";
  const start = isRange ? Number(trigger.dataset.start) : 0;
  state.end = isRange ? Number(trigger.dataset.end) : null;
  video.currentTime = start;
  video.focus({preventScroll:true});
  video.play().catch(() => {
    // Keep native controls available if the browser requires a second gesture.
  });
}

function showImage(anchor) {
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
  const image = anchor.querySelector("img").cloneNode();
  image.loading = "eager";
  image.removeAttribute("width");
  image.removeAttribute("height");
  zoom.onclick = () => {
    const zoomed = dialog.classList.toggle("is-zoomed");
    zoom.textContent = zoomed ? "화면에 맞춤" : "원본 크기";
    viewport.scrollTo(0, 0);
  };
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
      sessionStorage.setItem(workReturnKey, JSON.stringify({from: location.href, to: project.href, top: window.scrollY}));
    } catch {}
  });
  window.addEventListener("pageshow", event => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(workReturnKey));
      if (saved?.from !== location.href) return;
      const returned = event.persisted || performance.getEntriesByType("navigation")[0]?.type === "back_forward";
      if (!returned && !saved.returning) return;
      sessionStorage.removeItem(workReturnKey);
      requestAnimationFrame(() => window.scrollTo(0, saved.top));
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
    showImage(anchor);
  }
});
