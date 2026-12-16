// ASTRA scroll-driven 3D intro: four collectibles stand together as one group on a shared ground,
// then lift off and float apart through the chapters.
// Model: assets/models/figures.glb (nodes Ramayana, Luffy, Goku, Spidey; feet at y=0, 1 unit tall, facing +z).
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const intro = document.getElementById("intro");
const canvas = document.getElementById("stageCanvas");
const chapters = [...intro.querySelectorAll(".chapter")];
const chapterIndex = document.getElementById("chapterIndex");
const wordmark = intro.querySelector(".wordmark");
const lede = intro.querySelector(".chapter-hero .chapter-lede");
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

const CHAPTER_STARTS = [0, 0.2, 0.47, 0.74];
const NAMES = ["Ramayana", "Luffy", "Goku", "Spidey"];
// Goku and Spider-Man carry their real print colours all the way round, so they may spin freely.
// Ramayana and Luffy are coloured from front pictures, so they only sway and never show their backs.
const SPINS_FREELY = new Set(["Goku", "Spidey"]);

// ---------------------------------------------------------------------------------------------
// The group (chapter 01). Units are H = one standing figure's height. gx: centre, gz: depth,
// lift: standing on a step (back row on phones), s: size. Ramayana is scaled up so the seated
// family's heads match the standing figures' heads.
const GROUP_DESKTOP = {
  Ramayana: { gx: 0.0, gz: 0.35, lift: 0, s: 1.32, ry: 0 },
  Luffy: { gx: -1.42, gz: 0.05, lift: 0, s: 1.0, ry: 0.3 },
  Goku: { gx: 1.38, gz: 0.05, lift: 0, s: 1.0, ry: -0.28 },
  Spidey: { gx: 1.98, gz: -0.55, lift: 0, s: 0.96, ry: -0.42 },
};
const GROUP_MOBILE = {
  Ramayana: { gx: 0.0, gz: 0.5, lift: 0, s: 1.18, ry: 0 },
  Luffy: { gx: -0.8, gz: -0.7, lift: 0.6, s: 0.92, ry: 0.28 },
  Spidey: { gx: 0.0, gz: -1.0, lift: 0.74, s: 0.88, ry: 0 },
  Goku: { gx: 0.8, gz: -0.7, lift: 0.6, s: 0.92, ry: -0.28 },
};

// Floating compositions. x: half-screen widths (−1 … 1). cy: the figure's CENTRE in half-screen
// heights (−1 bottom … 1 top). z: depth. s: size in H. Each one keeps clear of that chapter's text.
const FLOAT_DESKTOP = [
  { p: 0.32, // "Not just merch." — heading top-left, paragraph bottom-right: a diagonal between them
    Ramayana: { x: 0.12, cy: -0.42, z: 0.2, ry: -0.3, rz: 0.03, s: 1.2, float: 0.6 },
    Luffy: { x: -0.72, cy: -0.55, z: 0.0, ry: 0.5, rz: -0.1, s: 0.9, float: 1 },
    Goku: { x: 0.30, cy: 0.48, z: -0.6, ry: -0.9, rz: 0.14, s: 0.88, float: 1 },
    Spidey: { x: 0.74, cy: -0.66, z: -0.4, ry: 2.2, rz: -0.25, s: 0.85, float: 1 } },
  { p: 0.60, // "Made for collectors." — stats on the left: the four gather on the right half
    Ramayana: { x: 0.46, cy: -0.12, z: 0.2, ry: 0.32, rz: -0.02, s: 1.2, float: 0.7 },
    Luffy: { x: 0.22, cy: 0.52, z: -0.7, ry: 0.55, rz: 0.12, s: 0.8, float: 1 },
    Goku: { x: 0.72, cy: 0.52, z: -0.7, ry: 2.0, rz: -0.16, s: 0.8, float: 1 },
    Spidey: { x: 0.74, cy: -0.6, z: -0.3, ry: 3.6, rz: 0.25, s: 0.8, float: 1 } },
  { p: 0.88, // "Start your shelf." — text on the right: they drift away on the left
    Ramayana: { x: -0.48, cy: -0.08, z: -0.4, ry: 0.4, rz: 0.02, s: 1.05, float: 1 },
    Luffy: { x: -0.84, cy: 0.52, z: -2.0, ry: 0.6, rz: -0.22, s: 0.75, float: 1 },
    Goku: { x: -0.18, cy: 0.60, z: -2.6, ry: -1.8, rz: 0.28, s: 0.7, float: 1 },
    Spidey: { x: -0.76, cy: -0.52, z: -1.6, ry: 5.0, rz: 0.45, s: 0.7, float: 1 } },
  { p: 1.0,
    Ramayana: { x: -0.50, cy: 0.00, z: -1.0, ry: 0.5, rz: 0.02, s: 1.0, float: 1 },
    Luffy: { x: -0.90, cy: 0.64, z: -3.0, ry: 0.8, rz: -0.28, s: 0.7, float: 1 },
    Goku: { x: -0.22, cy: 0.74, z: -3.6, ry: -2.2, rz: 0.32, s: 0.65, float: 1 },
    Spidey: { x: -0.86, cy: -0.50, z: -2.6, ry: 5.6, rz: 0.5, s: 0.65, float: 1 } },
];
const FLOAT_MOBILE = [
  { p: 0.32, // heading top, paragraph bottom: the family in the middle, the others around it
    Ramayana: { x: 0.0, cy: -0.04, z: 0.3, ry: -0.3, rz: 0.03, s: 1.1, float: 0.6 },
    Luffy: { x: -0.58, cy: 0.40, z: -0.8, ry: 0.5, rz: -0.12, s: 0.82, float: 1 },
    Goku: { x: 0.58, cy: 0.44, z: -1.0, ry: -1.0, rz: 0.16, s: 0.82, float: 1 },
    Spidey: { x: -0.6, cy: -0.36, z: -0.6, ry: 2.4, rz: -0.25, s: 0.78, float: 1 } },
  { p: 0.60, // stats at the bottom
    Ramayana: { x: 0.0, cy: 0.02, z: 0.1, ry: 0.35, rz: -0.02, s: 1.05, float: 0.7 },
    Luffy: { x: 0.6, cy: 0.36, z: -1.2, ry: -0.6, rz: 0.14, s: 0.75, float: 1 },
    Goku: { x: -0.6, cy: 0.36, z: -1.2, ry: 2.0, rz: -0.16, s: 0.75, float: 1 },
    Spidey: { x: 0.0, cy: 0.34, z: -2.4, ry: 3.6, rz: 0.25, s: 0.72, float: 1 } },
  { p: 1.0, // floating away above the call to action
    Ramayana: { x: 0.0, cy: 0.08, z: -0.6, ry: 0.45, rz: 0.02, s: 0.92, float: 1 },
    Luffy: { x: -0.66, cy: 0.34, z: -3.0, ry: 0.8, rz: -0.28, s: 0.62, float: 1 },
    Goku: { x: 0.66, cy: 0.34, z: -3.4, ry: -2.2, rz: 0.32, s: 0.6, float: 1 },
    Spidey: { x: 0.1, cy: 0.40, z: -4.2, ry: 5.6, rz: 0.5, s: 0.56, float: 1 } },
];
const GROUP_HOLD = 0.08; // the group stays put for a beat before lifting off
const FIELDS = ["X", "Y", "Z", "ry", "rz", "S", "float"];
const smooth = (t) => t * t * (3 - 2 * t);

function scrollProgress() {
  const rect = intro.getBoundingClientRect();
  const total = intro.offsetHeight - window.innerHeight;
  return total > 0 ? Math.min(1, Math.max(0, -rect.top / total)) : 0;
}

let activeChapter = -1;
function updateChapters(p) {
  let index = 0;
  CHAPTER_STARTS.forEach((start, i) => { if (p >= start) index = i; });
  if (index === activeChapter) return;
  activeChapter = index;
  chapters.forEach((el, i) => {
    el.classList.toggle("is-active", i === index);
    el.setAttribute("aria-hidden", String(i !== index));
    el.inert = i !== index;
  });
  chapterIndex.textContent = String(index + 1).padStart(2, "0");
  intro.classList.toggle("is-past-hero", index > 0);
}
const syncChapters = () => updateChapters(scrollProgress());
window.addEventListener("scroll", syncChapters, { passive: true });
window.addEventListener("resize", syncChapters);
syncChapters();

function webglAvailable() {
  try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); }
  catch { return false; }
}
if (!webglAvailable()) intro.classList.add("no-webgl");
else start();

function start() {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 0, 7.2);

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.7;
  const key = new THREE.DirectionalLight(0xfff0e0, 2.4); key.position.set(2.5, 4, 6); scene.add(key);
  const rim = new THREE.DirectionalLight(0xff6a3a, 2.0); rim.position.set(-4, 2, -3); scene.add(rim);
  const fill = new THREE.DirectionalLight(0xffffff, 0.6); fill.position.set(-3, -1, 4); scene.add(fill);
  scene.add(new THREE.AmbientLight(0xffffff, 0.25));

  // Soft contact shadow, shared by all figures.
  const shadowTex = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 128;
    const g = c.getContext("2d"); const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, "rgba(0,0,0,0.75)"); grad.addColorStop(0.5, "rgba(0,0,0,0.35)"); grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex;
  })();

  const stage = new THREE.Group(); scene.add(stage);
  const figures = {};

  const loader = new GLTFLoader();
  const draco = new DRACOLoader();
  draco.setDecoderPath("https://www.gstatic.com/draco/versioned/decoders/1.5.7/");
  loader.setDRACOLoader(draco);
  loader.load(canvas.dataset.model, (gltf) => {
    NAMES.forEach((name, i) => {
      const node = gltf.scene.getObjectByName(name);
      if (!node) return;
      node.traverse((m) => { if (m.isMesh) { m.frustumCulled = false; m.material.vertexColors = true; m.material.envMapIntensity = 0.9; } });
      const size = new THREE.Box3().setFromObject(node).getSize(new THREE.Vector3());
      const holder = new THREE.Group();
      const spin = new THREE.Group(); spin.position.y = 0.5;
      node.position.set(0, -0.5, 0);
      spin.add(node); holder.add(spin); stage.add(holder);
      const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0 }));
      shadow.rotation.x = -Math.PI / 2; shadow.renderOrder = -1; stage.add(shadow);
      figures[name] = { holder, spin, shadow, width: size.x, depth: size.z, current: null, phase: i * 1.7 };
    });
    mountedAt = performance.now();
    canvas.classList.add("is-ready");
  }, undefined, () => intro.classList.add("no-webgl"));

  let mobile = false;
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    mobile = w < 820;
    measure();
  }

  const halfHeightAt = (z) => Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * (camera.position.z - z);

  // Fit the group into the free band between the wordmark and the intro text.
  const layout = { H: 1, groundY: -1, centreX: 0 };
  function measure() {
    const vw = canvas.clientWidth, vh = canvas.clientHeight; if (!vw || !vh) return;
    const group = mobile ? GROUP_MOBILE : GROUP_DESKTOP;
    const top = wordmark ? wordmark.getBoundingClientRect().bottom + vh * 0.04 : vh * 0.35;
    const bottom = lede ? lede.getBoundingClientRect().top - vh * 0.035 : vh * 0.8;
    const hh = halfHeightAt(0), unitsPerPx = (2 * hh) / vh, hwUnits = hh * camera.aspect;
    let minX = Infinity, maxX = -Infinity, tall = 0;
    for (const name of NAMES) {
      const g = group[name], w = (figures[name]?.width ?? 0.75) * g.s;
      minX = Math.min(minX, g.gx - w / 2); maxX = Math.max(maxX, g.gx + w / 2);
      tall = Math.max(tall, g.lift + g.s);
    }
    const byHeight = ((bottom - top) * unitsPerPx) / tall;
    const byWidth = (hwUnits * 2 * (mobile ? 0.94 : 0.8)) / (maxX - minX);
    layout.H = Math.max(0.3, Math.min(byHeight, byWidth));
    layout.groundY = hh - bottom * unitsPerPx;
    layout.centreX = -((minX + maxX) / 2) * layout.H;
  }
  new ResizeObserver(resize).observe(canvas);
  if (document.fonts) document.fonts.ready.then(measure);
  resize();

  function groupPose(name) {
    const g = (mobile ? GROUP_MOBILE : GROUP_DESKTOP)[name], H = layout.H;
    return { X: layout.centreX + g.gx * H, Y: layout.groundY + g.lift * H, Z: g.gz * H, ry: g.ry, rz: 0, S: g.s * H, float: 0 };
  }
  function floatPose(entry, name) {
    const f = entry[name], hh = halfHeightAt(f.z), S = f.s * layout.H;
    return { X: f.x * hh * camera.aspect * 0.92, Y: f.cy * hh - S / 2, Z: f.z, ry: f.ry, rz: f.rz, S, float: f.float };
  }
  function poseAt(p, name) {
    const floats = mobile ? FLOAT_MOBILE : FLOAT_DESKTOP;
    if (p <= GROUP_HOLD) return groupPose(name);
    const keys = [{ p: GROUP_HOLD, pose: () => groupPose(name) }, ...floats.map((e) => ({ p: e.p, pose: () => floatPose(e, name) }))];
    let a = keys[keys.length - 1], b = a;
    for (let i = 0; i < keys.length - 1; i++) if (p >= keys[i].p && p <= keys[i + 1].p) { a = keys[i]; b = keys[i + 1]; break; }
    const A = a.pose(), B = b.pose(), t = b.p === a.p ? 0 : smooth((p - a.p) / (b.p - a.p));
    const out = {}; for (const k of FIELDS) out[k] = A[k] + (B[k] - A[k]) * t; return out;
  }

  const pointer = { x: 0, y: 0 };
  window.addEventListener("pointermove", (e) => {
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
  }, { passive: true });

  let visible = true;
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible) loop(); }).observe(intro);

  let mountedAt = 0;
  let running = false;
  let measuredOnce = false;
  const clock = new THREE.Clock();
  function loop() { if (running) return; running = true; requestAnimationFrame(frame); }

  function frame() {
    if (!visible) { running = false; return; }
    if (mountedAt && !measuredOnce) { measure(); measuredOnce = true; } // widths are known once the model is in
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;
    const still = reduceMotion.matches;
    const p = scrollProgress();
    updateChapters(p);
    const ease = still ? 1 : 1 - Math.pow(0.002, dt);

    NAMES.forEach((name, i) => {
      const f = figures[name]; if (!f) return;
      const target = poseAt(p, name);
      if (!f.current) f.current = { ...target };
      for (const k of FIELDS) f.current[k] += (target[k] - f.current[k]) * ease;
      const c = f.current;

      // staggered entrance: each figure rises into the group shortly after the last
      const enter = still || !mountedAt ? 1 : smooth(Math.min(1, Math.max(0, (performance.now() - mountedAt - i * 140) / 900)));
      const bob = still ? 0 : c.float * Math.sin(t * 0.9 + f.phase) * 0.08 * c.S;
      f.holder.position.set(c.X, c.Y + bob - (1 - enter) * 0.4 * c.S, c.Z);
      f.holder.scale.setScalar(c.S * (0.9 + 0.1 * enter));

      const drift = still ? 0 : SPINS_FREELY.has(name) ? c.float * t * 0.25 : c.float * Math.sin(t * 0.35 + f.phase) * 0.3;
      f.spin.rotation.set(
        still ? 0 : c.float * Math.sin(t * 0.7 + f.phase) * 0.1,
        c.ry + drift - (1 - enter) * 0.6,
        c.rz + (still ? 0 : c.float * Math.sin(t * 0.5 + f.phase * 2) * 0.07),
      );
      f.holder.visible = enter > 0.001;

      // contact shadow on the ground; fades as the figure lifts off
      const lifted = Math.max(0, Math.min(1, c.float * 1.6));
      f.shadow.position.set(c.X, c.Y - (1 - enter) * 0.4 * c.S + 0.002, c.Z);
      f.shadow.scale.set(f.width * c.S * 1.15, Math.max(f.depth, 0.35) * c.S * 1.1, 1);
      f.shadow.material.opacity = 0.6 * (1 - lifted) * enter;
      f.shadow.visible = f.shadow.material.opacity > 0.01;
    });

    const tx = still ? 0 : pointer.y * 0.025, ty = still ? 0 : pointer.x * 0.05;
    stage.rotation.x += (tx - stage.rotation.x) * 0.05;
    stage.rotation.y += (ty - stage.rotation.y) * 0.05;

    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  loop();
}
