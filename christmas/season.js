import {christmasActive, christmasSettings} from "./settings.js";

const source = document.querySelector("[data-christmas]");
if (source) initialize(source);

function initialize(source) {
  const asset = name => new URL(name, import.meta.url).href;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let settings = christmasSettings(JSON.parse(source.dataset.christmas));
  let background, header, lightsCanvas, lightsPromise, lights, frame = 0, time = 0, last = 0, painted = 0;
  let width = 0, height = 0, dpr = 1, mobile = false, orbs = [], snow = [];
  const sprite = (rgb, edge, rim = false) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 96;
    const ctx = canvas.getContext("2d");
    const gradient = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
    for (const [stop, alpha] of [[0, .75], [edge * .8, .8], [edge, rim ? 1 : .7], [1, 0]]) {
      gradient.addColorStop(stop, `rgba(${rgb},${alpha})`);
    }
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 96, 96);
    return canvas;
  };
  const palette = ["255,183,92", "255,220,157", "255,240,208", "222,139,71"];
  const bokeh = palette.map(rgb => [.45, .73, .88].map(edge => sprite(rgb, edge, edge > .8)));
  const flakes = [sprite("239,244,255", .72), sprite("255,246,228", .4)];
  const rand = (i, salt) => {
    const n = Math.sin((i + 1) * 12.9898 + salt * 78.233) * 43758.5453;
    return n - Math.floor(n);
  };

  function fit(canvas, w, h, ratio) {
    const pw = Math.max(1, Math.round(w * ratio)), ph = Math.max(1, Math.round(h * ratio));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    const context = canvas.getContext("2d");
    context.setTransform(pw / w, 0, 0, ph / h, 0, 0);
    context.clearRect(0, 0, w, h);
    return context;
  }

  function resize() {
    width = document.documentElement.clientWidth;
    height = innerHeight;
    mobile = width < 700;
    dpr = mobile ? 1 : Math.min(devicePixelRatio || 1, 1.5);
    const area = width * height;
    const count = Math.min(mobile ? 30 : 96, Math.max(18, Math.round(area / (mobile ? 14000 : 12500))));
    orbs = Array.from({length: count}, (_, i) => {
      const depth = rand(i, 2), edge = depth > .8 ? 0 : i % 2 + 1;
      const scale = Math.min(1.4, Math.max(.65, Math.sqrt(area / 920000)));
      return {x: rand(i, 1) * width, y: rand(i, 3) * height, phase: rand(i, 4) * 6.28,
        size: (5 + depth ** 2.3 * 225) * scale,
        alpha: (.075 + rand(i, 5) * .23) * (depth > .8 ? .62 : 1), sprite: bokeh[i % palette.length][edge]};
    });
    const snowCount = Math.min(mobile ? 85 : 320, Math.max(45, Math.round(area / (mobile ? 4900 : 4700))));
    const columns = Math.max(1, Math.round(Math.sqrt(snowCount * width / Math.max(1, height))));
    const rows = Math.ceil(snowCount / columns);
    snow = Array.from({length: snowCount}, (_, i) => ({
      x: ((i % columns + rand(i, 6)) / columns) * width,
      y: ((Math.floor(i / columns) + rand(i, 7)) / rows) * height,
      depth: rand(i, 8), phase: rand(i, 9) * 6.28
    }));
    wake();
  }

  function drawLights() {
    if (!header || !lights || header.getBoundingClientRect().bottom <= 0) return;
    const {width, height, points, emission} = lights;
    const ctx = fit(lightsCanvas, width, height, dpr);
    for (const [i, light] of points.entries()) {
      const {x, y, type, radius, intensity, period, color} = light;
      const age = time * settings.lightSpeed;
      const cycle = age / (period * 1.4) + rand(i, 17);
      const interval = Math.floor(cycle);
      const phase = cycle - interval;
      const peak = .27 + .43 * rand(i + interval * 17, 19);
      const distance = Math.abs(phase - peak) / (phase < peak ? .16 : .29);
      const glint = Math.max(0, 1 - distance ** 2) ** 2;
      const pulse = type === "lantern" ? .35 + .47 * glint + .07 * Math.sin(age * 3.1 + i) : .2 + .8 * glint;
      const power = intensity * settings.lightPower * pulse;
      const spread = radius * 1.28;
      const halo = ctx.createRadialGradient(x, y, 0, x, y, spread);
      halo.addColorStop(0, color + "dd");
      halo.addColorStop(.32, color + "67");
      halo.addColorStop(1, color + "00");
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = Math.min(1, power);
      ctx.fillStyle = halo;
      ctx.fillRect(x - spread, y - spread, spread * 2, spread * 2);
      const extent = type === "bulb" ? 6 : type === "star" ? 13 : 12;
      const left = Math.max(0, x - extent), top = Math.max(0, y - extent);
      const w = Math.min(width - left, extent * 2), h = Math.min(height - top, extent * 2);
      ctx.globalAlpha = Math.min(1, power * 1.35);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(emission, left, top, w, h, left, top, w, h);
    }
  }

  function render(now) {
    frame = 0;
    if (!background || document.hidden) return;
    const animate = !motion.matches;
    if (animate && now - painted < 31) { wake(); return; }
    painted = now;
    const dt = animate && last ? Math.min(.075, (now - last) / 1000) : 0;
    last = now;
    time += dt;
    const ctx = fit(background, Math.max(1, width), Math.max(1, height), dpr);
    const orbCount = Math.round(orbs.length * settings.bokehDensity / 1.5);
    for (const orb of orbs.slice(0, orbCount)) {
      const size = orb.size * settings.bokehSize;
      ctx.globalAlpha = orb.alpha * settings.bokehPower * (.87 + .13 * Math.sin(time * .24 + orb.phase));
      ctx.drawImage(orb.sprite, orb.x - size / 2, orb.y - size / 2, size, size);
    }
    const flakeCount = Math.round(snow.length * settings.snowDensity / 1.5);
    const stride = snow.length / Math.max(1, flakeCount);
    for (let i = 0; i < flakeCount; i++) {
      const flake = snow[Math.floor(i * stride)];
      const z = flake.depth, near = z > .88;
      flake.y = (flake.y + height + dt * (8 + 27 * z * z) * settings.snowSpeed) % Math.max(1, height);
      const x = flake.x + Math.sin(time * (.32 + z * .2) + flake.phase) * (4 + z * 12);
      const size = (.8 + 2.6 * z + (near ? 2.1 : 0)) * settings.snowSize;
      ctx.globalAlpha = (.19 + .44 * z) * settings.snowPower;
      ctx.drawImage(flakes[Number(near)], x - size / 2, flake.y - size / 2, size, size);
    }
    drawLights();
    if (animate) wake();
  }

  function wake() {
    if (!frame && background && !document.hidden) frame = requestAnimationFrame(render);
  }

  function sync() {
    if (!christmasActive(settings)) {
      background?.remove(); header?.remove();
      background = header = null;
      cancelAnimationFrame(frame);
      frame = last = 0;
      return;
    }
    if (!background) {
      background = document.createElement("canvas");
      background.className = "christmas-background";
      background.setAttribute("aria-hidden", "true");
      document.body.prepend(background);
      resize();
    }
    if (!settings.header) {
      header?.remove();
      header = null;
    } else {
      if (!header) {
        header = document.createElement("div");
        header.className = "christmas-header";
        header.setAttribute("aria-hidden", "true");
        const artwork = new Image();
        artwork.alt = "";
        artwork.src = asset("Christmas_Header_Display.png");
        artwork.srcset = artwork.src + " 640w, " + asset("Christmas_Header_Display_4X.png") + " 2560w";
        artwork.sizes = "(max-width: 720px) 100vw, 800px";
        lightsCanvas = document.createElement("canvas");
        lightsCanvas.className = "christmas-emission";
        const stage = document.createElement("div");
        stage.className = "christmas-artwork";
        stage.append(artwork, lightsCanvas);
        header.append(stage);
        document.querySelector("header.bar").before(header);
        lightsPromise ??= Promise.all([
          fetch(asset("Christmas_Lights.json")).then(response => response.json()),
          new Promise((resolve, reject) => {
            const image = new Image();
            image.onload = () => resolve(image);
            image.onerror = reject;
            image.src = asset("Christmas_Header_Display_Emission.png");
          })
        ]).then(([data, emission]) => {
          lights = {width: data.width, height: data.height, points: data.lights, emission};
          wake();
        }).catch(() => { lightsPromise = null; });
      }
      header.style.setProperty("--christmas-width", Math.round(768 * settings.headerSize) + "px");
    }
    wake();
  }

  addEventListener("resize", resize);
  motion.addEventListener("change", wake);
  document.addEventListener("visibilitychange", () => {
    cancelAnimationFrame(frame);
    frame = last = 0;
    sync();
  });
  if (source.hasAttribute("data-christmas-editor") && parent !== window) {
    addEventListener("message", event => {
      if (event.origin !== location.origin || event.source !== parent || event.data?.type !== "christmas-preview") return;
      settings = christmasSettings(event.data.settings);
      sync();
    });
  }
  sync();
}
