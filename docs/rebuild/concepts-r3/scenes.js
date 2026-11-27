// Lotwise scenes: one moment per feature, one material per moment.
// Each scene runs only while it is on screen, and under reduced motion shows its finished state.
{
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const DPR = Math.min(devicePixelRatio || 1, 2);

// run fn(t) every frame while el is on screen
function whileVisible(el, fn, margin = "100px") {
  let raf = 0, on = false;
  const loop = (t) => { raf = requestAnimationFrame(loop); fn(t); };
  new IntersectionObserver(([e]) => {
    if (e.isIntersecting && !on) { on = true; raf = requestAnimationFrame(loop); }
    else if (!e.isIntersecting && on) { on = false; cancelAnimationFrame(raf); }
  }, { rootMargin: margin }).observe(el);
}
function fitCanvas(c) {
  const r = c.getBoundingClientRect(); const w = Math.max(1, Math.round(r.width * DPR)), h = Math.max(1, Math.round(r.height * DPR));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  return [w, h];
}
// draw a video or image to cover a w x h box
function cover(ctx, src, w, h, sx = 0, sy = 0, sw = w, sh = h) {
  const vw = src.videoWidth || src.naturalWidth, vh = src.videoHeight || src.naturalHeight;
  if (!vw) return false;
  const k = Math.max(w / vw, h / vh), dw = vw * k, dh = vh * k;
  ctx.drawImage(src, (w - dw) / 2, (h - dh) / 2, dw, dh);
  return true;
}
// mount footage near the screen (the shared player in site.js only handles plain footage)
function mountVideo(v) {
  if (RM || navigator.connection?.saveData) return;
  new IntersectionObserver(([e]) => {
    if (e.isIntersecting) { if (!v.src) v.src = v.dataset.src; v.play().catch(() => {}); } else v.pause();
  }, { rootMargin: "200px" }).observe(v);
}

/* ---------- hero: fluted glass that clears (the online photo, then the real thing) ---------- */
$$("[data-fluted]").forEach((fig) => {
  if (RM) return;
  const img = $("img", fig);
  const n = innerWidth < 820 ? 10 : 18;
  const box = document.createElement("div"); box.className = "flutes"; box.setAttribute("aria-hidden", "true");
  box.style.setProperty("--n", n);
  for (let i = 0; i < n; i++) {
    const f = document.createElement("div"); f.className = "flute";
    f.style.setProperty("--i", i); f.style.setProperty("--k", ((i % 2 ? 1 : -1) * 3).toString());
    const c = img.cloneNode(); c.alt = ""; c.removeAttribute("loading"); f.append(c); box.append(f);
  }
  const size = () => box.style.setProperty("--W", fig.getBoundingClientRect().width + "px");
  size(); new ResizeObserver(size).observe(fig);
  fig.append(box); fig.classList.add("has-flutes");
  const go = () => requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add("cleared")));
  if (img.complete) go(); else img.addEventListener("load", go, { once: true });
});

/* ---------- iridescent sticker follows the hand ---------- */
$$(".holo").forEach((h) => {
  h.addEventListener("pointermove", (e) => { const r = h.getBoundingClientRect(); h.style.setProperty("--a", Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) + "rad"); });
});

/* ---------- visit: a line of text, then pixels, then the floor itself ---------- */
$$('[data-scene="visit"]').forEach((sec) => {
  const v = $("video", sec), c = $("canvas", sec), ctx = c.getContext("2d");
  const poster = new Image(); poster.src = v.poster;
  if (RM) { sec.classList.add("clear"); return; }
  mountVideo(v);
  const tiny = document.createElement("canvas"), tctx = tiny.getContext("2d", { willReadFrequently: true });
  const RAMP = " .,:;-=+*%#@";
  whileVisible(sec, () => {
    const r = sec.getBoundingClientRect(), vh = innerHeight;
    // 0 as the panel enters, 1 once it has held the screen for a moment
    const p = clamp((vh * 0.85 - r.top) / (vh * 0.85 + r.height * 0.35));
    sec.classList.toggle("clear", p > 0.92);
    if (p > 0.92) return;
    const [w, h] = fitCanvas(c);
    const src = v.readyState >= 2 ? v : poster;
    ctx.fillStyle = "#24282b"; ctx.fillRect(0, 0, w, h);
    if (p < 0.5) {
      // ASCII: each cell is the brightness of that patch of the film, as a character
      const cols = innerWidth < 820 ? 48 : 110, cw = w / cols, rows = Math.ceil(h / (cw * 1.6));
      tiny.width = cols; tiny.height = rows;
      if (!cover(tctx, src, cols, rows)) return;
      const d = tctx.getImageData(0, 0, cols, rows).data;
      ctx.fillStyle = "#eef0f0"; ctx.font = `${Math.round(cw * 1.35)}px 'STIX Two Text', serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        const i = (y * cols + x) * 4, l = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255;
        const ch = RAMP[Math.min(RAMP.length - 1, Math.floor(l * RAMP.length))];
        if (ch !== " ") ctx.fillText(ch, (x + 0.5) * cw, (y + 0.5) * cw * 1.6);
      }
    } else {
      // pixel mosaic: blocks shrink as the panel settles, until the film is sharp
      const q = (p - 0.5) / 0.42, block = Math.max(2, Math.round((1 - q) ** 2 * 64 * DPR));
      tiny.width = Math.ceil(w / block); tiny.height = Math.ceil(h / block);
      if (!cover(tctx, src, tiny.width, tiny.height)) return;
      ctx.imageSmoothingEnabled = false; ctx.drawImage(tiny, 0, 0, tiny.width * block, tiny.height * block);
    }
  });
});

/* ---------- shelve: the hub plan, drawn when it arrives ---------- */
$$('[data-scene="shelve"]').forEach((sec) => {
  const NS = "http://www.w3.org/2000/svg", svg = $(".hubplan", sec), racks = $(".plan__racks", svg), labels = $(".plan__labels", svg);
  const rows = ["A", "B", "C", "D"], X0 = 200, BW = 140, RH = 56, Y = [150, 290, 430, 570];
  let k = 0;
  const el = (tag, a, parent) => { const e = document.createElementNS(NS, tag); for (const [n, v] of Object.entries(a)) e.setAttribute(n, v); parent.append(e); return e; };
  rows.forEach((row, r) => {
    for (let b = 0; b < 6; b++) { const e = el("rect", { x: X0 + b * BW, y: Y[r], width: BW, height: RH, pathLength: 1 }, racks); e.style.setProperty("--i", k++); }
    el("text", { x: 150, y: Y[r] + 36, "text-anchor": "middle" }, labels).textContent = row;
  });
  for (let b = 0; b < 6; b++) el("text", { x: X0 + b * BW + BW / 2, y: 132, "text-anchor": "middle" }, labels).textContent = b + 1;
  const set = (sel, a) => { const e = $(sel, svg); for (const [n, v] of Object.entries(a)) e.setAttribute(n, v); };
  set(".plan__b2", { x: X0 + BW + 6, y: Y[1] + 6, width: BW - 12, height: RH - 12 });
  set(".plan__a1", { x: X0 + 6, y: Y[0] + 6, width: BW - 12, height: RH - 12 });
  $$(".plan__line", svg).forEach((p) => p.setAttribute("pathLength", 1));
  el("text", { x: X0 + BW + 6, y: Y[1] - 14, class: "call hot" }, labels).textContent = "B2: your sample, 3 units";
  el("text", { x: X0 + 6, y: Y[0] - 46, class: "call" }, labels).textContent = "A1: the sealed master";
  el("text", { x: 700, y: 730, "text-anchor": "middle", class: "call" }, labels).textContent = "Dock";
  // on a phone the plan is cropped to the end of the hub that holds the sample
  const crop = () => svg.setAttribute("viewBox", innerWidth < 600 ? "100 40 560 700" : "0 0 1200 760");
  crop(); matchMedia("(max-width: 599px)").addEventListener("change", crop);
  new IntersectionObserver(([e], o) => { if (e.isIntersecting) { sec.classList.add("in"); o.disconnect(); } }, { threshold: 0.35 }).observe(sec);
  if (RM) sec.classList.add("in");
});

/* ---------- send: the label's barcode, drawn from the unit code ---------- */
$$(".label__code").forEach((svg) => {
  const code = "CF-CN208-0385-S04"; let x = 0, out = "";
  for (const ch of code + code) { const n = ch.charCodeAt(0); for (let b = 0; b < 3; b++) { const w = 1 + ((n >> b) & 1) * 2 + (b === 2 ? 1 : 0); if ((n + b) % 2 === 0) out += `<rect x="${x}" y="0" width="${w}" height="48"/>`; x += w + 1.4; } }
  svg.setAttribute("viewBox", `0 0 ${Math.ceil(x)} 48`); svg.setAttribute("preserveAspectRatio", "none"); svg.innerHTML = out;
});
$$('[data-scene="send"] video').forEach(mountVideo);

/* ---------- inspect: a loupe with real lens distortion over the floor ---------- */
$$('[data-scene="inspect"]').forEach((sec) => {
  const v = $("video", sec), c = $("canvas", sec), ctx = c.getContext("2d");
  const poster = new Image(); poster.src = v.poster;
  const frame = document.createElement("canvas"), fctx = frame.getContext("2d");
  let px = null, py = null, lx = 0.62, ly = 0.42, last = 0;
  mountVideo(v);
  sec.addEventListener("pointermove", (e) => { const r = c.getBoundingClientRect(); px = (e.clientX - r.left) / r.width; py = (e.clientY - r.top) / r.height; last = performance.now(); });
  const draw = (t) => {
    const [w, h] = fitCanvas(c);
    const src = v.readyState >= 2 ? v : poster;
    frame.width = w; frame.height = h;
    if (!cover(fctx, src, w, h)) return;
    ctx.drawImage(frame, 0, 0);
    // follow the hand; when left alone, the glass drifts slowly over the work
    if (px !== null && t - last < 3000) { lx += (px - lx) * 0.18; ly += (py - ly) * 0.18; }
    else if (!RM) { lx = 0.55 + Math.sin(t / 2600) * 0.18; ly = 0.45 + Math.sin(t / 1900) * 0.12; }
    const R = Math.min(w, h) * (innerWidth < 820 ? 0.24 : 0.2), cx = lx * w, cy = ly * h;
    // barrel distortion: rings drawn from the rim inward, each magnified more than the last
    for (let k = 12; k >= 1; k--) {
      const rr = R * k / 12, m = 1.5 + 0.9 * (1 - (k / 12) ** 2);
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.clip();
      ctx.translate(cx, cy); ctx.scale(m, m); ctx.translate(-cx, -cy); ctx.drawImage(frame, 0, 0); ctx.restore();
    }
    ctx.lineWidth = 8 * DPR; ctx.strokeStyle = "#15130f"; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 2 * DPR; ctx.strokeStyle = "rgba(238,240,240,.7)"; ctx.beginPath(); ctx.arc(cx, cy, R - 6 * DPR, Math.PI * 1.1, Math.PI * 1.45); ctx.stroke();
  };
  if (RM) { poster.onload = () => draw(0); sec.addEventListener("pointermove", () => requestAnimationFrame(draw)); }
  else whileVisible(sec, draw);
});

/* ---------- ship: water that ripples under the hand, and the box moving along the route ---------- */
$$('[data-scene="ship"]').forEach((sec) => {
  const c = $(".sea__water", sec), ctx = c.getContext("2d"), sky = $(".sea__sky", sec);
  const W = 240, H = 90; // simulation grid, scaled up
  let a = new Float32Array(W * H), b = new Float32Array(W * H);
  const base = document.createElement("canvas"); base.width = W; base.height = H; const bctx = base.getContext("2d");
  const out = document.createElement("canvas"); out.width = W; out.height = H; const octx = out.getContext("2d");
  let src = null;
  const makeBase = () => {
    // the sea: the sky reflected and darkened, one hue
    bctx.fillStyle = "#2c3a46"; bctx.fillRect(0, 0, W, H);
    if (sky.naturalWidth) { bctx.save(); bctx.translate(0, H); bctx.scale(1, -1); bctx.globalAlpha = 0.55; bctx.drawImage(sky, 0, sky.naturalHeight * 0.45, sky.naturalWidth, sky.naturalHeight * 0.55, 0, 0, W, H); bctx.restore(); }
    bctx.fillStyle = "rgba(29,52,70,.45)"; bctx.fillRect(0, 0, W, H);
    for (let y = 0; y < H; y += 3) { bctx.fillStyle = `rgba(238,240,240,${0.04 + (y / H) * 0.05})`; bctx.fillRect(0, y, W, 1); }
    src = bctx.getImageData(0, 0, W, H);
  };
  if (sky.complete) makeBase(); else sky.addEventListener("load", makeBase, { once: true });
  const drop = (x, y, s = 380) => { const i = Math.floor(y) * W + Math.floor(x); for (const d of [0, 1, -1, W, -W]) if (i + d > W && i + d < W * H - W) a[i + d] = s; };
  c.addEventListener("pointermove", (e) => { const r = c.getBoundingClientRect(); drop((e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H, 700); });
  c.addEventListener("pointerdown", (e) => { const r = c.getBoundingClientRect(); drop((e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H, 900); });
  let next = 0;
  const step = (t) => {
    if (!src) makeBase();
    if (!RM && t > next) { drop(Math.random() * W, 8 + Math.random() * (H - 16), 1400); next = t + 500 + Math.random() * 700; }
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      b[i] = ((a[i - 1] + a[i + 1] + a[i - W] + a[i + W]) / 2 - b[i]) * 0.965;
    }
    [a, b] = [b, a];
    const img = octx.createImageData(W, H), s = src.data, d = img.data;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x, dx = (a[i - 1] - a[i + 1]) >> 4, dy = (a[i - W] - a[i + W]) >> 4;
      const sx = Math.min(W - 1, Math.max(0, x + dx)), sy = Math.min(H - 1, Math.max(0, y + dy)), j = (sy * W + sx) * 4, o = i * 4, lift = (a[i - 1] - a[i + 1] + a[i - W] - a[i + W]) * 0.22;
      d[o] = s[j] + lift; d[o + 1] = s[j + 1] + lift; d[o + 2] = s[j + 2] + lift; d[o + 3] = 255;
    }
    octx.putImageData(img, 0, 0);
    const [w, h] = fitCanvas(c); ctx.imageSmoothingEnabled = true; ctx.drawImage(out, 1, 1, W - 2, H - 2, 0, 0, w, h);
  };
  if (RM) { const once = () => { makeBase(); step(0); }; if (sky.complete) once(); else sky.addEventListener("load", once, { once: true }); c.addEventListener("pointermove", () => requestAnimationFrame(step)); }
  else whileVisible(sec, step);

  // the box on the route follows the scroll (roll)
  const path = $(".route__path", sec), box = $(".route__box", sec);
  if (path && box) {
    const L = path.getTotalLength();
    const place = () => {
      const r = sec.getBoundingClientRect(), p = clamp((innerHeight - r.top) / (innerHeight + r.height));
      const pt = path.getPointAtLength(L * (RM ? 1 : p)), pt2 = path.getPointAtLength(Math.min(L, L * (RM ? 1 : p) + 1));
      box.setAttribute("transform", `translate(${pt.x} ${pt.y}) rotate(${Math.atan2(pt2.y - pt.y, pt2.x - pt.x) * 180 / Math.PI})`);
    };
    place(); addEventListener("scroll", place, { passive: true });
  }
});

/* ---------- footer: the name, drawn in dots, one for each unit of a large run ---------- */
$$(".foot__word").forEach((box) => {
  const c = $("canvas", box), ctx = c.getContext("2d"), word = $("span", box).textContent;
  let dots = [], mx = -1e9, my = -1e9, settling = 0;
  const build = () => {
    const [w, h] = fitCanvas(c); if (w < 10) return;
    const off = document.createElement("canvas"); off.width = w; off.height = h; const o = off.getContext("2d", { willReadFrequently: true });
    const cs = getComputedStyle(box);
    o.font = `600 ${parseFloat(cs.fontSize) * DPR}px 'STIX Two Text', serif`; o.textBaseline = "alphabetic"; o.fillStyle = "#000";
    o.fillText(word, 0, h * 0.82);
    const d = o.getImageData(0, 0, w, h).data;
    // pick the grid step that gives about 3,000 dots
    const count = (s) => { let n = 0; for (let y = s / 2; y < h; y += s) for (let x = s / 2; x < w; x += s) if (d[(Math.floor(y) * w + Math.floor(x)) * 4 + 3] > 128) n++; return n; };
    let lo = 2, hi = 80; for (let k = 0; k < 18; k++) { const mid = (lo + hi) / 2; if (count(mid) > 3000) lo = mid; else hi = mid; }
    const s = (lo + hi) / 2; dots = [];
    for (let y = s / 2; y < h; y += s) for (let x = s / 2; x < w; x += s) if (d[(Math.floor(y) * w + Math.floor(x)) * 4 + 3] > 128) dots.push({ hx: x, hy: y, x, y, vx: 0, vy: 0 });
    c.dataset.step = s; box.classList.add("dots-on"); draw();
  };
  const draw = () => {
    const s = +c.dataset.step, q = s * 0.8; ctx.clearRect(0, 0, c.width, c.height); ctx.fillStyle = "#ffd400";
    for (const p of dots) ctx.fillRect(p.x - q / 2, p.y - q / 2, q, q);
  };
  const tick = () => {
    let moving = false; const R = 90 * DPR;
    for (const p of dots) {
      const dx = p.x - mx, dy = p.y - my, d2 = dx * dx + dy * dy;
      if (d2 < R * R) { const f = (1 - Math.sqrt(d2) / R) * 6; p.vx += dx / Math.sqrt(d2 + 1) * f; p.vy += dy / Math.sqrt(d2 + 1) * f; }
      // set back down: a spring with heavy damping, no bounce
      p.vx = (p.vx + (p.hx - p.x) * 0.08) * 0.72; p.vy = (p.vy + (p.hy - p.y) * 0.08) * 0.72;
      p.x += p.vx; p.y += p.vy; if (Math.abs(p.vx) + Math.abs(p.vy) > 0.05) moving = true;
    }
    draw(); if (moving || settling-- > 0) requestAnimationFrame(tick); else ticking = false;
  };
  let ticking = false;
  if (!RM) c.addEventListener("pointermove", (e) => { const r = c.getBoundingClientRect(); mx = (e.clientX - r.left) * DPR; my = (e.clientY - r.top) * DPR; settling = 20; if (!ticking) { ticking = true; requestAnimationFrame(tick); } });
  c.addEventListener("pointerleave", () => { mx = my = -1e9; });
  document.fonts.ready.then(build); new ResizeObserver(() => build()).observe(box);
});
}
