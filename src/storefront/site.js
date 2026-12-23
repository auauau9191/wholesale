// Lotwise storefront. Motion grammar: lift (arrive), roll (travel), stack (set down), light (stage crossfade).
// Every move ends at its final state under prefers-reduced-motion.

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
const PHONE = matchMedia("(max-width: 820px)");

// Only the server's rounded demo sheets are supplied to the public page.
const sheets = JSON.parse($("#estimates").textContent);
const aud = (v) => "A$" + v.toFixed(2);
const landed = (qty) => sheets.find((sheet) => sheet.qty === qty);

/* ---------- lift: the parts of a section arrive in reading order, once ---------- */
$$("[data-lift]").forEach((el) => [...el.children].forEach((c, i) => c.style.getPropertyValue("--i") || c.style.setProperty("--i", i)));
$$(".proof__names li").forEach((li, i) => li.style.setProperty("--i", i));
const liftIO = new IntersectionObserver((ents) => ents.forEach((e) => {
  if (e.isIntersecting) { e.target.classList.add("in"); liftIO.unobserve(e.target); }
}), { rootMargin: "0px 0px -12% 0px" });
$$("[data-lift], .proof").forEach((el) => liftIO.observe(el));
// a fast scroll can skip past an observer callback: also check on scroll, so nothing stays unlifted
const lifts = $$("[data-lift], .proof");
function liftCheck() { const b = innerHeight * 0.92; lifts.forEach((el) => { if (!el.classList.contains("in") && el.getBoundingClientRect().top < b) el.classList.add("in"); }); }
addEventListener("scroll", liftCheck, { passive: true });
requestAnimationFrame(liftCheck);
if (!RM) document.documentElement.classList.add("js");

/* ---------- roll: a figure turns its digits like a counter wheel ---------- */
function rollTo(el, text) {
  // the face is decoration (aria-hidden); the real figure is kept as text beside it for readers and copy
  let face = el.querySelector(".roll"), said = el.querySelector(".vh");
  if (!face) { el.textContent = ""; said = document.createElement("span"); said.className = "vh"; face = document.createElement("span"); face.className = "roll"; face.setAttribute("aria-hidden", "true"); el.append(said, face); }
  said.textContent = text;
  const old = [...face.children];
  [...text].forEach((ch, i) => {
    const digit = /\d/.test(ch);
    let cell = old[i];
    if (!cell || cell.className !== (digit ? "d" : "c")) {
      const n = document.createElement("span"); n.className = digit ? "d" : "c";
      if (digit) n.append(document.createElement("span"));
      if (cell) cell.replaceWith(n); else face.append(n);
      cell = n;
    }
    if (digit) cell.firstChild.style.transform = `translateY(${-Number(ch)}em)`; else cell.dataset.ch = ch;
  });
  [...face.children].slice(text.length).forEach((c) => c.remove());
}

/* ---------- the live thing: choose the run, read the landed price, watch the lot stack ---------- */
let jug = null; // the 3D plate, once loaded
function setQty(qty) {
  const L = landed(qty);

  const lines = $("[data-lines]");
  if (lines) lines.replaceChildren(...L.rows.map(([label, price]) => {
    const row = document.createElement("tr");
    row.insertCell().textContent = label;
    row.insertCell().textContent = price;
    return row;
  }));
  $$("[data-landed]").forEach((el) => (RM ? (el.textContent = aud(L.landed)) : rollTo(el, aud(L.landed))));
  $$(".tabs button").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.qty) === qty)));
  // the thermal strip: the marker cools from the hot end as the run grows
  const hot = landed(300).landed, cool = landed(3000).landed;
  $$("[data-heat]").forEach((m) => m.style.setProperty("--x", (4 + 92 * (hot - L.landed) / (hot - cool)).toFixed(1) + "%"));
  currentQty = qty;
  if (useStills) staticPlate();
  else if (jug) jug.setRun(qty);
}
let currentQty = 300;
$$(".tabs button").forEach((b) => b.addEventListener("click", () => setQty(Number(b.dataset.qty))));
$$("[data-landed]").forEach((el) => !RM && rollTo(el, el.textContent.trim()));
$$("[data-heat]").forEach((m) => m.style.setProperty("--x", "4%"));

/* ---------- the stage: light changes as the chapter changes ---------- */
const layers = $$(".stage__layer");
const photos = layers.filter((l) => l.dataset.layer === "photos");
let chapter = "photos", photoIx = 0, timer = 0;
const cap = $("[data-cap]");
let plateCaption = "Drag to turn it. The cartons behind it are the run you are pricing.";
let useStills = false;
function staticPlate() {
  useStills = true;
  plateCaption = `Illustration of the sample and cartons for a ${currentQty.toLocaleString("en-AU")}-unit run.`;
  $$(".plate__still").forEach((image) => {
    image.src = `/lotwise/plate-${currentQty}.jpg`;
    image.alt = "Milk jug with cartons stacked for the selected quantity";
    image.hidden = false;
  });
  $$(".plate__cap").forEach((el) => { el.textContent = plateCaption; });
  if (cap && (chapter === "plate" || $(".listing"))) cap.textContent = plateCaption;
}
function show(layer) {
  layers.forEach((l) => l.classList.toggle("on", l === layer));
  if (cap) cap.textContent = layer.dataset.layer === "plate" ? plateCaption : "Illustrative photograph";
}
function setChapter(c) {
  if (PHONE.matches) c = "photos"; // on a phone the plate sits in the page, so the stage keeps its photograph
  if (c === chapter) return;
  chapter = c;
  if (c === "plate") { show(layers.find((l) => l.dataset.layer === "plate")); wakePlate(); }
  else { show(photos[photoIx]); jug?.visible(false); }
}
function cycle() {
  clearInterval(timer);
  if (RM || photos.length < 2) return;
  timer = setInterval(() => {
    if (document.hidden || chapter !== "photos") return;
    photoIx = (photoIx + 1) % photos.length; show(photos[photoIx]);
  }, 6000);
}
cycle();
const chapters = $$("[data-stage]");
const stageIO = new IntersectionObserver(() => {
  // the chapter is whichever section holds the middle of the screen
  const mid = innerHeight / 2;
  const hit = chapters.find((s) => { const r = s.getBoundingClientRect(); return r.top <= mid && r.bottom >= mid; });
  if (hit) setChapter(hit.dataset.stage);
}, { threshold: [0, 0.25, 0.5, 0.75, 1] });
chapters.forEach((s) => stageIO.observe(s));
addEventListener("scroll", () => {
  const mid = innerHeight / 2;
  const hit = chapters.find((s) => { const r = s.getBoundingClientRect(); return r.top <= mid && r.bottom >= mid; });
  if (hit) setChapter(hit.dataset.stage);
}, { passive: true });

/* ---------- the 3D plate: the sample in front, the run stacked behind it ---------- */
let plateLoading = false;
function activePlate() {
  const all = $$("[data-plate]");
  return PHONE.matches ? all.find((p) => p.closest(".mobile-plate")) : all.find((p) => p.closest(".stage"));
}
function wakePlate() {
  const host = activePlate();
  if (!host || useStills) return;
  if (jug) { jug.attach(host); jug.visible(true); return; }
  if (plateLoading) return;
  plateLoading = true;
  // no WebGL (old device, blocked, or switched off): the still photograph stays
  try { const t = document.createElement("canvas"); if (!t.getContext("webgl2")) return staticPlate(); } catch { return staticPlate(); }
  import("./vendor/three.module.min.js").then((T) => {
    jug = makePlate(T);
    jug.attach(activePlate());
    jug.setRun(currentQty, true);
    jug.visible(true);
  }).catch(staticPlate);
}
// the phone plate sits in the flow: wake it when it nears the screen
const plateIO = new IntersectionObserver((ents) => ents.forEach((e) => {
  if (!e.isIntersecting) { if (jug && e.target === jug.host) jug.visible(false); return; }
  if (e.target === activePlate() && (PHONE.matches || chapter === "plate" || $(".listing"))) wakePlate();
}), { rootMargin: "200px" });
$$("[data-plate]").forEach((p) => plateIO.observe(p));
PHONE.addEventListener("change", () => jug && jug.attach(activePlate()));
if ($(".listing")) wakePlate();

function makePlate(T) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power", preserveDrawingBuffer: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;
  renderer.outputColorSpace = T.SRGBColorSpace;
  const canvas = renderer.domElement;
  canvas.addEventListener("webglcontextlost", () => {
    jug?.visible(false);
    canvas.hidden = true;
    staticPlate();
  });
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "3D model of the milk jug in front of the cartons for the run you chose. Drag, or use the arrow keys, to turn it.");
  canvas.tabIndex = 0;
  const scene = new T.Scene();
  const cam = new T.PerspectiveCamera(30, 1, 0.1, 60);

  // a warehouse in light only: grey roof, two soft boxes, a warm bounce from cartons
  const pm = new T.PMREMGenerator(renderer);
  const env = new T.Scene();
  env.add(new T.Mesh(new T.BoxGeometry(24, 24, 24), new T.MeshBasicMaterial({ color: 0x4a4e52, side: T.BackSide })));
  const card = (w, h, x, y, z, c) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: c, side: T.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 1, 0); env.add(m); };
  card(8, 5, -6, 6, 5, 0xffffff); card(5, 9, 7, 3, 2, 0xf2f0ea); card(18, 1.4, 0, 9, -6, 0xffffff); card(12, 3, 0, 1, 9, 0xc6a06d); card(3, 8, -8, 2, -3, 0xe8e6e0);
  scene.environment = pm.fromScene(env, 0.02).texture;
  const sun = new T.DirectionalLight(0xffffff, 1.4); sun.position.set(-3, 6, 4); scene.add(sun);

  // ---- the jug: a lathe profile with a pulled spout and etched measures
  const tc = document.createElement("canvas"); tc.width = 1024; tc.height = 512; const g = tc.getContext("2d");
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, 1024, 512);
  g.strokeStyle = "#55595f"; g.fillStyle = "#55595f"; g.lineWidth = 3; g.font = "600 19px 'STIX Two Text', serif";
  [["600", 300], ["400", 352], ["200", 404]].forEach(([t, y]) => { g.beginPath(); g.moveTo(536, y); g.lineTo(568, y); g.stroke(); g.fillText(t, 574, y + 6); });
  for (let y = 326; y <= 404; y += 52) { g.beginPath(); g.moveTo(536, y); g.lineTo(552, y); g.stroke(); }
  g.fillText("ml", 574, 432);
  const marks = new T.CanvasTexture(tc); marks.colorSpace = T.SRGBColorSpace;
  const prof = [[0, 0], [0.78, 0], [0.84, 0.03], [0.86, 0.12], [0.88, 0.6], [0.86, 1.05], [0.8, 1.45], [0.76, 1.72], [0.78, 1.86], [0.8, 1.9], [0.77, 1.9], [0.74, 1.84], [0.72, 1.7], [0.76, 1.4], [0.82, 1.0], [0.84, 0.5], [0.82, 0.08], [0, 0.06]];
  const geo = new T.LatheGeometry(prof.map(([r, y]) => new T.Vector2(r, y)), 128, Math.PI);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const f = Math.pow(Math.max(0, Math.cos(Math.atan2(z, x))), 10);
    if (y > 1.35) { const k = (y - 1.35) / 0.55; pos.setX(i, x + f * k * k * 0.42); pos.setY(i, y + f * k * k * 0.1); }
  }
  geo.computeVertexNormals();
  const steel = new T.MeshStandardMaterial({ color: 0xeef0f3, metalness: 1, roughness: 0.2, map: marks, side: T.DoubleSide, envMapIntensity: 1.2 });
  const jugG = new T.Group();
  jugG.add(new T.Mesh(geo, steel));
  const handle = new T.Mesh(new T.TorusGeometry(0.46, 0.07, 18, 48, Math.PI * 1.05), new T.MeshStandardMaterial({ color: 0xeef0f3, metalness: 1, roughness: 0.3 }));
  handle.position.set(-0.86, 1.02, 0); handle.rotation.set(0, 0, Math.PI / 2 + 0.05); handle.scale.set(1, 0.72, 1); jugG.add(handle);
  jugG.rotation.y = -0.42; jugG.position.set(-1.15, 0, 1.2);
  scene.add(jugG);
  const loader = new T.TextureLoader();
  const tex = (url, rep) => { const t = loader.load(url, () => (wake = true)); t.colorSpace = T.SRGBColorSpace; if (rep) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rep, rep); } return t; };
  let wake = false;

  // the felt mat the sample stands on at the hub
  const mat = new T.Mesh(new T.BoxGeometry(2.5, 0.05, 2.1), new T.MeshStandardMaterial({ map: tex("/lotwise/tex/felt.jpg", 1.5), roughness: 1, metalness: 0 }));
  mat.position.set(-1.15, 0.025, 1.2); jugG.position.y = 0.05;
  scene.add(mat);

  // contact shadows: soft discs drawn once on a canvas
  const sc = document.createElement("canvas"); sc.width = sc.height = 128; const sg = sc.getContext("2d");
  const grd = sg.createRadialGradient(64, 64, 4, 64, 64, 64); grd.addColorStop(0, "rgba(0,0,0,.6)"); grd.addColorStop(1, "rgba(0,0,0,0)"); sg.fillStyle = grd; sg.fillRect(0, 0, 128, 128);
  const shadowTex = new T.CanvasTexture(sc);
  const shadow = new T.Mesh(new T.PlaneGeometry(2.8, 2.8), new T.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })); // taste-skill-ignore: 3D contact shadow under the jug
  shadow.rotation.x = -Math.PI / 2; shadow.position.set(jugG.position.x, 0.053, jugG.position.z); scene.add(shadow);

  // ---- the run: cartons on a pallet behind the jug, one carton per 50 units
  const kc = document.createElement("canvas"); kc.width = kc.height = 256; const kg = kc.getContext("2d");
  kg.fillStyle = "#c6a06d"; kg.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) { kg.fillStyle = `rgba(80,50,20,${Math.random() * 0.05})`; kg.fillRect(Math.random() * 256, Math.random() * 256, 2, 8); }
  const kraft = new T.CanvasTexture(kc); kraft.colorSpace = T.SRGBColorSpace;
  const tcv = document.createElement("canvas"); tcv.width = tcv.height = 256; const tg = tcv.getContext("2d");
  tg.drawImage(kc, 0, 0); tg.fillStyle = "rgba(255,212,0,.85)"; tg.fillRect(108, 0, 40, 256);
  const taped = new T.CanvasTexture(tcv); taped.colorSpace = T.SRGBColorSpace;
  const side = new T.MeshStandardMaterial({ map: kraft, roughness: 0.92, metalness: 0 });
  const top = new T.MeshStandardMaterial({ map: taped, roughness: 0.85, metalness: 0 });
  const cartonGeo = new T.BoxGeometry(0.66, 0.5, 0.5);
  // the carton's face is printed the way cartons are: one ink, the product in halftone
  const face = new T.MeshStandardMaterial({ map: tex("/lotwise/tex/carton.png"), roughness: 0.9, metalness: 0 });
  const cartonMats = [side, side, top, side, face, side];
  const pallet = new T.Mesh(new T.BoxGeometry(2.9, 0.16, 2.1), new T.MeshStandardMaterial({ color: 0x9c7b52, roughness: 0.95 }));
  pallet.position.set(0.5, 0.08, -1.1); scene.add(pallet);
  const pShadow = new T.Mesh(new T.PlaneGeometry(4.6, 3.6), new T.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.8, depthWrite: false }));
  pShadow.rotation.x = -Math.PI / 2; pShadow.position.set(0.5, 0.001, -1.1); scene.add(pShadow);
  const SLOTS = [];
  for (let layer = 0; layer < 9; layer++) for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++)
    SLOTS.push(new T.Vector3(-0.55 + col * 0.7, 0.16 + 0.25 + layer * 0.5, -1.85 + row * 0.5));
  const cartons = []; // { mesh, from, to, t, leaving }
  const perUnit = 50;
  function setRun(qty, instant) {
    const want = Math.min(SLOTS.length, Math.ceil(qty / perUnit));
    const live = cartons.filter((c) => !c.leaving);
    // stack: new cartons are set down one after another, bottom layer first
    for (let i = live.length; i < want; i++) {
      const m = new T.Mesh(cartonGeo, cartonMats);
      m.rotation.y = (Math.random() - 0.5) * 0.04;
      const to = SLOTS[i].clone();
      const c = { mesh: m, to, from: to.clone().add(new T.Vector3(0, 2.4, 0)), t: instant || RM ? 1 : -(i - live.length) * 0.018, leaving: false };
      m.position.copy(c.t >= 1 ? to : c.from); scene.add(m); cartons.push(c);
    }
    // lift: surplus cartons are picked up off the top
    live.slice(want).reverse().forEach((c, k) => { c.leaving = true; c.from = c.mesh.position.clone(); c.to = c.from.clone().add(new T.Vector3(0, 3, 0)); c.t = RM ? 1 : -k * 0.012; });
    target = want;
    dirty = true;
    frameCam(instant);
  }
  let target = 6;

  // camera: frame the jug and the stack; pull back as the run grows (rolled, never cut)
  let camD = 9, camDTo = 9, camY = 2.2, camYTo = 2.2;
  function frameCam(instant) {
    const layers = Math.ceil(target / 16);
    const k = Math.min(1, cam.aspect || 1);
    camDTo = (9.8 + layers * 0.55) / Math.pow(k, 0.85);
    camYTo = 1.0 + layers * 0.3;
    if (instant || RM) { camD = camDTo; camY = camYTo; }
  }

  // drag to turn the jug, with inertia; idle turn when left alone
  let vel = 0, dragging = false, lastX = 0, idle = !RM, on = false;
  canvas.addEventListener("pointerdown", (e) => { dragging = true; lastX = e.clientX; idle = false; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointermove", (e) => { if (!dragging) return; const dx = e.clientX - lastX; lastX = e.clientX; vel = dx * 0.0085; jugG.rotation.y += vel; });
  canvas.addEventListener("pointercancel", () => { dragging = false; vel = 0; idle = !RM; });
  canvas.addEventListener("pointerup", () => { dragging = false; setTimeout(() => (idle = !RM), 2600); });
  canvas.addEventListener("keydown", (e) => { if (e.key === "ArrowLeft") { jugG.rotation.y -= 0.2; e.preventDefault(); } if (e.key === "ArrowRight") { jugG.rotation.y += 0.2; e.preventDefault(); } });

  let host = null;
  function size() {
    if (!host) return;
    const r = host.getBoundingClientRect(); if (!r.width) return;
    renderer.setSize(r.width, r.height, false); cam.aspect = r.width / r.height; frameCam(); cam.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(() => { size(); dirty = true; });
  let raf = 0, t0 = performance.now();
  const ease = (x) => 1 - Math.pow(1 - x, 5); // set down: quint out, no bounce
  // weak devices (software WebGL): after a few slow frames, stop the idle turn and draw only when something moves
  let slow = 0, lite = false, dirty = true;
  canvas.addEventListener("pointermove", () => (dirty = true));
  canvas.addEventListener("keydown", () => (dirty = true));
  function frame(t) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (t - t0) / 1000); t0 = t;
    const moving = dragging || Math.abs(vel) > 1e-4 || cartons.some((c) => c.t < 1) || Math.abs(camDTo - camD) > 0.01 || (idle && !lite);
    if (!moving && !dirty && !wake) return;
    dirty = false; wake = false;
    if (!dragging) { vel *= RM ? 0 : 0.94; jugG.rotation.y += vel + (idle && !lite ? dt * 0.2 : 0); }
    for (let i = cartons.length - 1; i >= 0; i--) {
      const c = cartons[i];
      if (c.t < 1) { c.t = Math.min(1, c.t + dt * 2.4); const e = ease(Math.max(0, c.t)); c.mesh.position.lerpVectors(c.from, c.to, e); }
      if (c.leaving && c.t >= 1) { scene.remove(c.mesh); cartons.splice(i, 1); }
    }
    camD += (camDTo - camD) * Math.min(1, dt * 3); camY += (camYTo - camY) * Math.min(1, dt * 3);
    cam.position.set(Math.sin(0.22) * camD, camY + camD * 0.16, Math.cos(0.22) * camD); cam.lookAt(-0.4, camY * 0.62, -0.3);
    const r0 = performance.now();
    renderer.render(scene, cam);
    if (!lite && performance.now() - r0 > 60 && ++slow > 4) { lite = true; renderer.setPixelRatio(1); size(); }
  }
  const api = {
    get host() { return host; },
    setRun,
    attach(el) {
      if (!el) return; host = el; el.appendChild(canvas); ro.disconnect(); ro.observe(el); size();
      const still = el.querySelector(".plate__still"); if (still) still.hidden = true; dirty = true;
    },
    visible(v) { if (v && !on) { on = true; t0 = performance.now(); raf = requestAnimationFrame(frame); } else if (!v && on) { on = false; cancelAnimationFrame(raf); } },
  };
  return api;
}

/* ---------- the seal (Lottie): the carton closes on hover or focus without simulating an order ---------- */
let sealData = null;
async function sealAnim(host) {
  if (!window.lottie) return null;
  if (!sealData) sealData = await fetch("/lotwise/seal.json").then((r) => r.json()).catch(() => null);
  if (!sealData) return null;
  return window.lottie.loadAnimation({ container: host, renderer: "svg", loop: false, autoplay: false, animationData: sealData });
}
$$("[data-seal]").forEach(async (btn) => {
  const host = $(".seal", btn);
  const anim = await sealAnim(host);
  if (!anim) return;
  anim.goToAndStop(RM ? 52 : 0, true);
  if (RM) return;
  const close = () => anim.playSegments([0, 53], true);
  btn.addEventListener("pointerenter", close);
  btn.addEventListener("focus", close);
});

const spec = $("[aria-controls='signed-spec']");
spec?.addEventListener("click", () => {
  const panel = $("#signed-spec");
  panel.hidden = !panel.hidden;
  spec.setAttribute("aria-expanded", String(!panel.hidden));
});

// A local session only changes the navigation hint. The destination verifies access.
let navigationRevision = 0;
async function navigation() {
  const link = $("[data-login]");
  if (!link) return;
  const revision = ++navigationRevision;
  link.href = "/login";
  link.textContent = "Sign in";
  try {
    const token = JSON.parse(localStorage.getItem("wholesale-auth"))?.access_token;
    if (!token) return;
    const response = await fetch("/api/db", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ op: "me" }),
      redirect: "error",
    });
    if (!response.ok) return;
    const { data } = await response.json();
    if (!data || revision !== navigationRevision) return;
    const staff = data.role === "admin" || ["BNE", "SYD", "ALL"].includes(data.hub_code);
    link.href = staff ? "/admin" : "/browse";
    link.textContent = staff ? "Console" : "Catalogue";
  } catch { /* Storage or the session may be unavailable. Keep the sign-in link. */ }
}
navigation();
addEventListener("pageshow", (e) => { if (e.persisted) navigation(); });
addEventListener("storage", (e) => { if (!e.key || e.key === "wholesale-auth") navigation(); });

/* ---------- footage: mounted near the screen, playing only in view, two at most ---------- */
const playing = new Set();
const vidIO = new IntersectionObserver((ents) => ents.forEach((e) => {
  const v = e.target;
  if (e.isIntersecting && !RM && !navigator.connection?.saveData) {
    if (!v.src && v.dataset.src) v.src = v.dataset.src;
    if (playing.size >= 2) { const first = playing.values().next().value; first.pause(); playing.delete(first); }
    v.play().then(() => playing.add(v)).catch(() => {});
  } else { v.pause(); playing.delete(v); }
}), { rootMargin: "0px", threshold: 0.15 });
$$(".film video[data-src], .verb:not([data-scene]) video[data-src]").forEach((v) => vidIO.observe(v));
document.addEventListener("visibilitychange", () => { if (document.hidden) playing.forEach((v) => v.pause()); else playing.forEach((v) => v.play().catch(() => {})); });
