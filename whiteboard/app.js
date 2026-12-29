import * as db from "./db.js";

const host = document.querySelector("main");
const dialogEl = document.querySelector("#wb-dialog");
const menu = document.querySelector(".wb-menu");

const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem("board:" + key)) ?? fallback; }
    catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem("board:" + key, JSON.stringify(value)); }
    catch { /* Preferences are optional. Board data lives in IndexedDB. */ }
  },
};

function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (value !== false && value != null) node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.filter(child => child != null && child !== false));
  return node;
}

function closeMenu() {
  menu.hidden = true;
  menu.replaceChildren();
}

function openAnchoredMenu(anchor, items) {
  menu.replaceChildren(...items.filter(Boolean));
  menu.hidden = false;
  const box = anchor.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, box.right - menu.offsetWidth)) + "px";
  menu.style.top = Math.max(8, Math.min(innerHeight - menu.offsetHeight - 8, box.bottom + 5)) + "px";
  menu.querySelector("button")?.focus({ preventScroll: true });
}

document.addEventListener("pointerdown", e => {
  if (!menu.hidden && !menu.contains(e.target)) {
    closeMenu();
    if (e.target.matches("canvas")) e.stopPropagation();
  }
}, true);
window.addEventListener("resize", closeMenu);
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && !dialogEl.open) {
    if (!menu.hidden) closeMenu();
    else if (document.body.classList.contains("focus-mode")) toggleFull();
  }
});

function askConfirm(title, message, action) {
  return new Promise(resolve => {
    dialogEl.returnValue = "";
    dialogEl.addEventListener("close", () => resolve(dialogEl.returnValue === "yes"), { once: true });
    showModal(title, [message], [
      el("button", { type: "button", onclick: closeModal }, "Cancel"),
      el("button", { type: "button", class: "danger", onclick: () => dialogEl.close("yes") }, action),
    ]);
  });
}

function openPenShortcutDialog() {
  const enabled = el("input", { type: "checkbox", checked: penShortcutEnabled });
  showModal("Pen shortcut", [
    el("label", { class: "wb-switch-row" }, "Switch between pen and eraser with the stylus button", enabled),
  ], [
    el("button", { type: "button", onclick: closeModal }, "Cancel"),
    el("button", { type: "button", class: "primary", onclick: () => {
      penShortcutEnabled = enabled.checked;
      store.set(penShortcutKey, penShortcutEnabled);
      closeModal();
    } }, "Save"),
  ]);
}

const light = store.get("light", { brightness: 100, warmth: 0 });
// Match AgentDeck's 6500–1200 K range. Interpolate in reciprocal
// temperature and normalize the green and blue channels to neutral white.
// In this range the red channel stays at full strength (Tanner Helland).
function warmthColor(percent) {
  const fraction = percent / 100;
  const kelvin = 1 / ((1 - fraction) / 6500 + fraction / 1200);
  // The approximation uses hundreds of kelvins.
  const green = t => 99.4708025861 * Math.log(t) - 161.1195681661;
  const blue = t => t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  const channel = fn => Math.round(255 * fn(kelvin / 100) / fn(6500 / 100));
  return `rgb(255, ${channel(green)}, ${channel(blue)})`;
}

function applyLight() {
  host.style.filter = light.brightness < 100 ? "brightness(" + light.brightness + "%)" : "";
  if (light.warmth > 0) host.style.setProperty("--warmth", warmthColor(light.warmth));
  else host.style.removeProperty("--warmth");
  document.body.classList.toggle("has-screen-light", light.brightness < 100 || light.warmth > 0);
}
applyLight();

function onDisplayLight() {
  const slider = (name, label, min) => {
    const input = el("input", { type: "range", min, max: 100, value: light[name] });
    input.oninput = () => {
      light[name] = input.valueAsNumber;
      applyLight();
      store.set("light", light);
    };
    return el("label", { class: "wb-switch-row" }, label, input);
  };
  showModal("Brightness and warmth", [
    slider("brightness", "Brightness", 35),
    slider("warmth", "Warmth", 0),
    el("div", { class: "muted small" }, "These settings only affect your screen. Saved ink and PNG exports keep their original colors."),
  ], [
    el("button", { type: "button", onclick: () => {
      Object.assign(light, { brightness: 100, warmth: 0 });
      store.set("light", light);
      applyLight();
      closeModal();
    } }, "Reset"),
    el("button", { type: "button", class: "primary", onclick: closeModal }, "Done"),
  ]);
}

function fullButton() {
  const active = document.fullscreenElement || document.body.classList.contains("focus-mode");
  const label = active ? "Exit full screen" : "Enter full screen";
  return el("button", {
    type: "button", class: "ghost icon-btn wb-full-btn",
    title: label, "aria-label": label, onclick: toggleFull,
  }, svgIcon(active ? ICONS.exitFull : ICONS.full));
}

function updateFullButton() {
  host.querySelector(".wb-full-btn")?.replaceWith(fullButton());
}
document.addEventListener("fullscreenchange", updateFullButton);

async function toggleFull() {
  if (document.fullscreenElement) return document.exitFullscreen();
  if (document.fullscreenEnabled && !document.body.classList.contains("focus-mode")) {
    try { await document.documentElement.requestFullscreen(); return; }
    catch { /* Use a minimal toolbar when the browser blocks fullscreen. */ }
  }
  document.body.classList.toggle("focus-mode");
  updateFullButton();
}

const INK_COLORS = [
  { id: "ADAPTIVE", label: "Auto (Black/White)", light: "#18181b", dark: "#ffffff" },
  { id: "BLUE", label: "Blue", light: "#1d4ed8", dark: "#60a5fa" },
  { id: "RED", label: "Red", light: "#dc2626", dark: "#f87171" },
  { id: "GREEN", label: "Green", light: "#15803d", dark: "#4ade80" },
  { id: "ORANGE", label: "Orange", light: "#ea580c", dark: "#fb923c" },
  { id: "PURPLE", label: "Purple", light: "#7e22ce", dark: "#c084fc" },
  { id: "YELLOW", label: "Yellow", light: "#ca8a04", dark: "#facc15" },
  { id: "CYAN", label: "Cyan", light: "#0e7490", dark: "#22d3ee" },
];

const STICKY_PALETTE = [
  { argb: 0xfffff59d, hex: "#fff59d", label: "Yellow" },
  { argb: 0xffffccbc, hex: "#ffccbc", label: "Peach" },
  { argb: 0xffc8e6c9, hex: "#c8e6c9", label: "Mint" },
  { argb: 0xffbbdefb, hex: "#bbdefb", label: "Sky" },
  { argb: 0xffe1bee7, hex: "#e1bee7", label: "Lavender" },
];

const PEN_WIDTHS = [2.5, 5, 9, 15];
const HIGHLIGHTER_WIDTHS = [18, 28, 40];
const TEXT_SIZE_PRESETS = [
  { label: "S", size: 18 },
  { label: "M", size: 24 },
  { label: "L", size: 34 },
  { label: "XL", size: 46 },
];

const CANVAS_COLORS = {
  lightBg: "#fafafa",
  lightDot: "#cbd5e1",
  lightGrid: "#e2e8f0",
  darkBg: "#000000",
  darkDot: "#3f3f46",
  darkGrid: "#1f1f23",
};

const PATTERN_LABELS = { BLANK: "Blank", DOTTED: "Dotted", GRID: "Grid" };
function canvasSubtitle(doc) {
  const paper = doc.canvasTheme === "DARK" ? "Black" : "White";
  return `${Math.round(doc.viewportZoom * 100)}% · ${PATTERN_LABELS[doc.backgroundPattern] || "Dotted"} · ${paper}`;
}

const ICONS = {
  back: '<path d="M10 3.5L5.5 8 10 12.5"/>',
  full: '<path d="M6 3H3v3M10 3h3v3M6 13H3v-3M10 13h3v-3"/>',
  exitFull: '<path d="M6 2.5V6H2.5M10 2.5V6h3.5M6 13.5V10H2.5M10 13.5V10h3.5"/>',
  close: '<path d="M4 4l8 8M12 4l-8 8"/>',
  plus: '<path d="M8 3v10M3 8h10"/>',
  more: '<circle cx="3.5" cy="8" r="1.15" fill="currentColor" stroke="none"/><circle cx="8" cy="8" r="1.15" fill="currentColor" stroke="none"/><circle cx="12.5" cy="8" r="1.15" fill="currentColor" stroke="none"/>',
  undo: '<path d="M6 2.5l-4 4 4 4M2 6.5h8a3.5 3.5 0 0 1 0 7H7"/>',
  redo: '<path d="M10 2.5l4 4-4 4M14 6.5H6a3.5 3.5 0 0 0 0 7h3"/>',
  moon: '<path d="M13.9 9.6A6.1 6.1 0 0 1 6.4 2.1a6.1 6.1 0 1 0 7.5 7.5Z"/>',
  display: '<rect x="1.5" y="2.5" width="13" height="9" rx="1.6"/><path d="M8 11.5v2.3m-3 0h6M4 7h2m2 0h4m-2-1.5v3"/>',
  sun: '<circle cx="8" cy="8" r="2.8"/><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1"/>',
  grid: '<rect x="2.5" y="2.5" width="11" height="11" rx="1.2"/><path d="M6.2 2.5v11M9.8 2.5v11M2.5 6.2h11M2.5 9.8h11"/>',
  tune: '<path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11"/><circle cx="5.5" cy="4.5" r="1.4" fill="currentColor"/><circle cx="10.5" cy="8" r="1.4" fill="currentColor"/><circle cx="6.5" cy="11.5" r="1.4" fill="currentColor"/>',
  stylus: '<path d="M3 13l1.2-3.8L11 2.4a1.4 1.4 0 0 1 2 2L6.2 11.2zM9.6 3.8l2.6 2.6"/>',
  touch: '<path d="M5.7 9V3.5a1.15 1.15 0 0 1 2.3 0v3l4 1a1.8 1.8 0 0 1 1.3 2l-1 4.4H6L2.4 9.8c-.9-1 .4-2.3 1.4-1.8L5.7 9M3.4 4.7a3.5 3.5 0 1 1 7 0"/>',
  chevUp: '<path d="M4 10l4-4 4 4"/>',
  chevDown: '<path d="M4 6l4 4 4-4"/>',
  pen: '<path d="M3 13l1.1-3.6L10.8 2.7a1.5 1.5 0 0 1 2.1 2.1L6.2 11.5z"/>',
  highlighter: '<path d="M9.8 2.6l3.6 3.6-6.2 6.2-3.6-3.6zM3.6 8.8L2.2 13.4l4.6-1.4"/>',
  eraser: '<path d="M6.2 13h7.3M3.2 9.8l5.6-5.6a1.5 1.5 0 0 1 2.1 0l2.2 2.2a1.5 1.5 0 0 1 0 2.1L8.5 13H5.4L3.2 10.8a1.4 1.4 0 0 1 0-1z"/>',
  text: '<path d="M3 4h10M8 4v9M5.8 13h4.4"/>',
  sticky: '<path d="M3 3h10v7l-3 3H3zM10 10h3"/>',
  pan: '<path d="M8 2v12M2 8h12M6 4l2-2 2 2M6 12l2 2 2-2M4 6L2 8l2 2M12 6l2 2-2 2"/>',
};

function svgIcon(pathMarkup, cls = "") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  if (cls) svg.setAttribute("class", cls);
  svg.innerHTML = pathMarkup;
  return svg;
}

function resolveInkHex(colorId, theme) {
  const entry = INK_COLORS.find((c) => c.id === colorId) || INK_COLORS[0];
  return theme === "DARK" ? entry.dark : entry.light;
}

function argbToHex(argb) {
  const hex = (Number(argb) >>> 0).toString(16).padStart(8, "0").slice(2);
  return `#${hex}`;
}

function fmtShortDate(ts, withTime = false) {
  if (!ts) return "";
  try {
    const d = new Date(ts);
    return withTime
      ? d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })
      : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  } catch {
    return "";
  }
}

function uuid() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

// Check the entire path swept by the eraser between samples. Fast pen
// movements can travel much farther than the eraser diameter in one frame.
function strokeIntersectsEraser(stroke, from, to, radius) {
  const hit = radius + (stroke.baseWidth || 5) * 0.6;
  const pts = stroke.points || [];
  const left = Math.min(from.x, to.x) - hit, right = Math.max(from.x, to.x) + hit;
  const top = Math.min(from.y, to.y) - hit, bottom = Math.max(from.y, to.y) + hit;
  const side = (a, b, p) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[i + 1] || a;
    if (Math.max(a.x, b.x) < left || Math.min(a.x, b.x) > right ||
        Math.max(a.y, b.y) < top || Math.min(a.y, b.y) > bottom) continue;
    // Two segments either cross or their minimum distance is at an endpoint.
    if (side(a, b, from) * side(a, b, to) < 0 && side(from, to, a) * side(from, to, b) < 0) return true;
    if (distToSegment(a.x, a.y, from.x, from.y, to.x, to.y) <= hit ||
        distToSegment(b.x, b.y, from.x, from.y, to.x, to.y) <= hit ||
        distToSegment(from.x, from.y, a.x, a.y, b.x, b.y) <= hit ||
        distToSegment(to.x, to.y, a.x, a.y, b.x, b.y) <= hit) return true;
  }
  return false;
}
// ---- Drawing primitives (shared by live canvas & PNG exporter) --------------

function drawBackground(ctx, width, height, pattern, theme, offsetX, offsetY, zoom) {
  ctx.fillStyle = theme === "DARK" ? CANVAS_COLORS.darkBg : CANVAS_COLORS.lightBg;
  ctx.fillRect(0, 0, width, height);
  if (pattern === "BLANK") return;

  let baseWorldSpacing = 48;
  while (baseWorldSpacing * zoom < 22) baseWorldSpacing *= 2;
  while (baseWorldSpacing * zoom > 96) baseWorldSpacing /= 2;

  const screenSpacing = baseWorldSpacing * zoom;
  const startX = offsetX - Math.floor(offsetX / screenSpacing) * screenSpacing;
  const startY = offsetY - Math.floor(offsetY / screenSpacing) * screenSpacing;

  if (pattern === "DOTTED") {
    ctx.fillStyle = theme === "DARK" ? CANVAS_COLORS.darkDot : CANVAS_COLORS.lightDot;
    const dotRadius = 1.45 * Math.max(0.75, Math.min(1.8, zoom));
    for (let x = startX; x <= width; x += screenSpacing) {
      for (let y = startY; y <= height; y += screenSpacing) {
        ctx.beginPath();
        ctx.arc(x, y, dotRadius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (pattern === "GRID") {
    ctx.strokeStyle = theme === "DARK" ? CANVAS_COLORS.darkGrid : CANVAS_COLORS.lightGrid;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let x = startX; x <= width; x += screenSpacing) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = startY; y <= height; y += screenSpacing) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
  }
}

function drawSmoothStroke(ctx, stroke, theme) {
  const pts = stroke.points;
  if (!pts || !pts.length) return;
  const color = resolveInkHex(stroke.color, theme);
  ctx.save();
  ctx.globalAlpha = stroke.isHighlighter ? 0.36 : 1;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (pts.length === 1) {
    const r = (stroke.baseWidth * (0.6 + (pts[0].pressure ?? 0.5) * 0.8)) / 2;
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  const hasPressure = !stroke.isHighlighter && pts.some((p) => Math.abs((p.pressure ?? 0.5) - 0.5) > 0.01);
  if (!hasPressure) {
    ctx.lineWidth = stroke.baseWidth;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      ctx.quadraticCurveTo(prev.x, prev.y, (prev.x + curr.x) / 2, (prev.y + curr.y) / 2);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
  } else {
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      const avgP = Math.max(0.15, Math.min(1, ((prev.pressure ?? 0.5) + (curr.pressure ?? 0.5)) / 2));
      ctx.lineWidth = stroke.baseWidth * (0.45 + avgP * 1.15);
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.lineTo(curr.x, curr.y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function renderBoard(doc, preview = false) {
  const padding = 120;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const s of doc.strokes || []) {
    for (const p of s.points || []) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  for (const t of doc.textItems || []) {
    const sz = t.fontSizeSp || 24;
    const lines = String(t.text || "").split("\n");
    const maxLen = Math.max(4, ...lines.map((l) => l.length));
    minX = Math.min(minX, t.x);
    minY = Math.min(minY, t.y);
    maxX = Math.max(maxX, t.x + maxLen * sz * 0.72);
    maxY = Math.max(maxY, t.y + lines.length * sz * 1.4);
  }
  for (const n of doc.stickyNotes || []) {
    const w = n.width || 240;
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + w);
    maxY = Math.max(maxY, n.y + w * 0.9);
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 1280;
    maxY = 720;
  }

  const w = maxX - minX + padding * 2;
  const h = maxY - minY + padding * 2;
  const scale = preview ? Math.min(640 / w, 360 / h) : Math.min(1, 4096 / Math.max(w, h));
  const off = document.createElement("canvas");
  off.width = preview ? 640 : Math.ceil(Math.max(800, w * scale));
  off.height = preview ? 360 : Math.ceil(Math.max(600, h * scale));
  const ctx = off.getContext("2d");
  const x = (off.width - (minX + maxX) * scale) / 2;
  const y = (off.height - (minY + maxY) * scale) / 2;
  drawBackground(ctx, off.width, off.height, doc.backgroundPattern, doc.canvasTheme, x, y, scale);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  for (const n of doc.stickyNotes || []) {
    const w = n.width || 240;
    const h = Math.max(w * 0.85, 110);
    ctx.fillStyle = argbToHex(n.colorArgb);
    ctx.beginPath();
    ctx.roundRect(n.x, n.y, w, h, 14);
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.1)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = "#18181b";
    ctx.font = "16px ui-sans-serif, system-ui, -apple-system, sans-serif";
    let ly = n.y + 30;
    for (const line of String(n.text || "").split("\n")) {
      ctx.fillText(line, n.x + 14, ly, w - 28);
      ly += 22;
    }
  }

  for (const s of doc.strokes || []) {
    drawSmoothStroke(ctx, s, doc.canvasTheme);
  }

  for (const t of doc.textItems || []) {
    const sz = t.fontSizeSp || 24;
    ctx.fillStyle = resolveInkHex(t.color, doc.canvasTheme);
    ctx.font = `500 ${sz}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
    let ly = t.y + sz;
    for (const line of String(t.text || "").split("\n")) {
      ctx.fillText(line, t.x, ly);
      ly += sz * 1.28;
    }
  }

  ctx.restore();
  return off;
}

function renderBoardToPngBlob(doc) {
  return new Promise((resolve, reject) => {
    const off = renderBoard(doc);
    off.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Failed to encode PNG"));
    }, "image/png");
  });
}

// Brush choices belong to this browser, independent of a board or host.
const saved = store.get("whiteboardBrushes", {});
const savedColor = (tool) => INK_COLORS.find(c => c.id === saved?.colors?.[tool])?.id || "ADAPTIVE";
const wb = {
  activeBoard: null,

  // Canvas tool state
  selectedTool: "PEN", // PEN | HIGHLIGHTER | ERASER | TEXT | NOTE | PAN
  colors: { PEN: savedColor("PEN"), HIGHLIGHTER: savedColor("HIGHLIGHTER"), TEXT: savedColor("TEXT") },
  get selectedColor() { return this.colors[this.selectedTool] || this.colors.PEN; },
  penWidth: PEN_WIDTHS.includes(saved?.penWidth) ? saved.penWidth : 5,
  highlighterWidth: HIGHLIGHTER_WIDTHS.includes(saved?.highlighterWidth) ? saved.highlighterWidth : 28,
  stylusOnlyMode: saved?.stylusOnlyMode === true,
  topBarCollapsed: false,
  brushScroll: 0,
  styleBarState: "EXPANDED", // EXPANDED | COLLAPSED | CLOSED
  toolsBarState: "EXPANDED", // EXPANDED | COLLAPSED | CLOSED

  // Undo/redo (max 60 snapshots)
  undoStack: [],
  redoStack: [],
  eraseSnapshotTaken: false,

  // Live stroke & pointer state
  activeStroke: null,
  eraserScreenPos: null,
  spacePanning: false,
  // Status toast
  toast: null,
  toastTimer: null,

  // Timers & canvas refs
  canvasEl: null,
  canvasCtx: null,
  overlaysEl: null,
  resizeObs: null,
  rafPending: false,
  cancelGesture: null,
};

function showToast(text, opts = {}) {
  clearTimeout(wb.toastTimer);
  wb.toast = text ? { text, err: Boolean(opts.err) } : null;
  updateToastBar();
  if (text && opts.ms !== 0) {
    wb.toastTimer = setTimeout(() => {
      wb.toast = null;
      updateToastBar();
    }, opts.ms || 4200);
  }
}

function updateToastBar() {
  const bar = host.querySelector(".wb-toast");
  if (!bar) return;
  if (!wb.toast) {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  bar.classList.toggle("err", wb.toast.err);
  bar.replaceChildren(
    el("span", {}, wb.toast.text),
    el(
      "div",
      { class: "wb-toast-actions" },
      el(
        "button",
        {
          type: "button",
          class: "ghost icon-btn",
          title: "Dismiss",
          onclick: () => showToast(""),
        },
        svgIcon(ICONS.close),
      ),
    ),
  );
}

function clearHistory() {
  wb.undoStack = [];
  wb.redoStack = [];
}

function snapshotDoc(doc) {
  return {
    strokes: doc.strokes.map((s) => ({ ...s, points: s.points.map((p) => ({ ...p })) })),
    textItems: doc.textItems.map((t) => ({ ...t })),
    stickyNotes: doc.stickyNotes.map((n) => ({ ...n })),
  };
}

function pushUndoSnapshot(doc) {
  wb.undoStack.push(snapshotDoc(doc));
  while (wb.undoStack.length > 60) wb.undoStack.shift();
  wb.redoStack = [];
}

function mutateBoard(recordUndo, fn) {
  const doc = wb.activeBoard;
  if (!doc) return;
  if (recordUndo) pushUndoSnapshot(doc);
  fn(doc);
  doc.updatedAt = Date.now();
  scheduleSaveBoard();
}

function undo() {
  const doc = wb.activeBoard;
  if (!doc || !wb.undoStack.length) return;
  wb.redoStack.push(snapshotDoc(doc));
  const prev = wb.undoStack.pop();
  doc.strokes = prev.strokes;
  doc.textItems = prev.textItems;
  doc.stickyNotes = prev.stickyNotes;
  doc.updatedAt = Date.now();
  scheduleSaveBoard();
  syncCanvasOverlayAndToolbar();
}

function redo() {
  const doc = wb.activeBoard;
  if (!doc || !wb.redoStack.length) return;
  wb.undoStack.push(snapshotDoc(doc));
  const next = wb.redoStack.pop();
  doc.strokes = next.strokes;
  doc.textItems = next.textItems;
  doc.stickyNotes = next.stickyNotes;
  doc.updatedAt = Date.now();
  scheduleSaveBoard();
  syncCanvasOverlayAndToolbar();
}

async function exportBoardPng() {
  const doc = wb.activeBoard;
  if (!doc) return;
  try {
    const blob = await renderBoardToPngBlob(doc);
    const safe = (doc.title || "whiteboard").replace(/[^a-zA-Z0-9_-]/g, "_") || "whiteboard";
    const fileName = `${safe}_${Date.now()}.png`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    showToast(`Exported ${fileName}`, { ms: 2600 });
  } catch (e) {
    showToast(e.message || "Export failed", { err: true });
  }
}

function showModal(title, bodyNodes, actions) {
  dialogEl.replaceChildren(
    el(
      "form",
      {
        method: "dialog",
        onsubmit: (e) => e.preventDefault(),
      },
      el("h2", { style: "padding:16px 18px 0;margin:0;font-size:17px" }, title),
      el("div", { class: "wb-dialog-body" }, ...bodyNodes),
      el("div", { class: "dialog-actions", style: "padding:10px 18px 16px" }, ...actions),
    ),
  );
  if (!dialogEl.open) dialogEl.showModal();
}

function closeModal() {
  if (dialogEl.open) dialogEl.close();
}

const penShortcutKey = "whiteboardPenShortcut";
let penShortcutEnabled = store.get(penShortcutKey, false) === true;
window.addEventListener("storage", (e) => {
  if (e.key === "board:" + penShortcutKey || e.key === null) {
    penShortcutEnabled = store.get(penShortcutKey, false) === true;
  }
});

function togglePenShortcut() {
  if (!penShortcutEnabled || !wb.activeBoard ||
      !wb.canvasEl?.getClientRects().length || document.querySelector("dialog:modal")) return;
  togglePenTool();
}

function openNewBoardDialog() {
  let theme = preferredTheme;
  let pattern = "DOTTED";
  const titleInput = el("input", { type: "text", placeholder: "Untitled Board", maxlength: "120" });
  const themeRow = el("div", { class: "wb-chip-row" });
  const patternRow = el("div", { class: "wb-chip-row" });

  const syncChips = () => {
    themeRow.replaceChildren(
      ...[
        ["DARK", "Black (Blackboard)"],
        ["LIGHT", "White (Whiteboard)"],
      ].map(([id, lbl]) =>
        el(
          "button",
          {
            type: "button",
            class: `wb-chip${theme === id ? " active" : ""}`,
            onclick: () => {
              theme = id;
              syncChips();
            },
          },
          lbl,
        ),
      ),
    );
    patternRow.replaceChildren(
      ...Object.entries(PATTERN_LABELS).map(([id, lbl]) =>
        el(
          "button",
          {
            type: "button",
            class: `wb-chip${pattern === id ? " active" : ""}`,
            onclick: () => {
              pattern = id;
              syncChips();
            },
          },
          lbl,
        ),
      ),
    );
  };
  syncChips();

  const submit = () => {
    closeModal();
    void createBoard(titleInput.value.trim() || "Untitled Board", theme, pattern);
  };
  titleInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  });

  showModal(
    "New Whiteboard",
    [
      el("label", { class: "field" }, el("span", {}, "Title (optional)"), titleInput),
      el("div", {}, el("div", { class: "muted small", style: "margin-bottom:6px" }, "Canvas Background"), themeRow),
      el("div", {}, el("div", { class: "muted small", style: "margin-bottom:6px" }, "Pattern"), patternRow),
    ],
    [
      el("button", { type: "button", class: "ghost", onclick: closeModal }, "Cancel"),
      el("button", { type: "button", class: "primary", onclick: submit }, "Create"),
    ],
  );
  setTimeout(() => titleInput.focus(), 20);
}

function openRenameBoardDialog(id, currentTitle) {
  const inp = el("input", { type: "text", value: currentTitle || "", maxlength: "120" });
  const submit = () => {
    closeModal();
    void renameBoard(id, inp.value);
  };
  inp.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  });
  showModal(
    "Rename Whiteboard",
    [el("label", { class: "field" }, el("span", {}, "Board Title"), inp)],
    [
      el("button", { type: "button", class: "ghost", onclick: closeModal }, "Cancel"),
      el("button", { type: "button", class: "primary", onclick: submit }, "Save"),
    ],
  );
  setTimeout(() => {
    inp.focus();
    inp.select();
  }, 20);
}

function openTextItemDialog(item, isExisting) {
  const doc = wb.activeBoard;
  if (!doc) return;
  let color = item.color || wb.selectedColor;
  let fontSizeSp = item.fontSizeSp || 24;
  const ta = el("textarea", { placeholder: "Type text…", rows: "3" }, item.text || "");
  const colorRow = el("div", { class: "wb-chip-row" });
  const sizeRow = el("div", { class: "wb-chip-row" });

  const syncPickers = () => {
    colorRow.replaceChildren(
      ...INK_COLORS.map((c) =>
        el("button", {
          type: "button",
          class: `wb-color-dot${color === c.id ? " active" : ""}`,
          title: c.label,
          style: `background:${resolveInkHex(c.id, doc.canvasTheme)}`,
          onclick: () => {
            color = c.id;
            syncPickers();
          },
        }),
      ),
    );
    sizeRow.replaceChildren(
      ...TEXT_SIZE_PRESETS.map((p) =>
        el(
          "button",
          {
            type: "button",
            class: `wb-chip${fontSizeSp === p.size ? " active" : ""}`,
            onclick: () => {
              fontSizeSp = p.size;
              syncPickers();
            },
          },
          p.label,
        ),
      ),
    );
  };
  syncPickers();

  const save = () => {
    const trimmed = ta.value.trim();
    closeModal();
    if (!trimmed) {
      if (isExisting) {
        mutateBoard(true, (d) => {
          d.textItems = d.textItems.filter((x) => x.id !== item.id);
        });
        syncCanvasOverlayAndToolbar();
      }
      return;
    }
    mutateBoard(true, (d) => {
      const nextItem = { ...item, text: trimmed, color, fontSizeSp };
      if (d.textItems.some((x) => x.id === item.id)) {
        d.textItems = d.textItems.map((x) => (x.id === item.id ? nextItem : x));
      } else {
        d.textItems = [...d.textItems, nextItem];
      }
    });
    syncCanvasOverlayAndToolbar();
  };

  const actions = [];
  if (isExisting) {
    actions.push(
      el(
        "button",
        {
          type: "button",
          class: "ghost danger",
          style: "margin-right:auto",
          onclick: () => {
            closeModal();
            mutateBoard(true, (d) => {
              d.textItems = d.textItems.filter((x) => x.id !== item.id);
            });
            syncCanvasOverlayAndToolbar();
          },
        },
        "Delete",
      ),
    );
  }
  actions.push(
    el("button", { type: "button", class: "ghost", onclick: closeModal }, "Cancel"),
    el("button", { type: "button", class: "primary", onclick: save }, "Done"),
  );

  showModal(
    isExisting ? "Edit Text" : "Add Text",
    [
      ta,
      el("div", {}, el("div", { class: "muted small", style: "margin-bottom:6px" }, "Color"), colorRow),
      el("div", {}, el("div", { class: "muted small", style: "margin-bottom:6px" }, "Size"), sizeRow),
    ],
    actions,
  );
  setTimeout(() => ta.focus(), 20);
}

function openStickyNoteDialog(note, isExisting) {
  let colorArgb = note.colorArgb || STICKY_PALETTE[0].argb;
  const ta = el("textarea", { placeholder: "Write sticky note…", rows: "4" }, note.text || "");
  const colorRow = el("div", { class: "wb-chip-row" });

  const syncColors = () => {
    colorRow.replaceChildren(
      ...STICKY_PALETTE.map((p) =>
        el("button", {
          type: "button",
          class: `wb-color-dot${colorArgb === p.argb ? " active" : ""}`,
          title: p.label,
          style: `background:${p.hex}`,
          onclick: () => {
            colorArgb = p.argb;
            syncColors();
          },
        }),
      ),
    );
  };
  syncColors();

  const save = () => {
    closeModal();
    mutateBoard(true, (d) => {
      const nextNote = { ...note, text: ta.value, colorArgb };
      if (d.stickyNotes.some((x) => x.id === note.id)) {
        d.stickyNotes = d.stickyNotes.map((x) => (x.id === note.id ? nextNote : x));
      } else {
        d.stickyNotes = [...d.stickyNotes, nextNote];
      }
    });
    syncCanvasOverlayAndToolbar();
  };

  const actions = [];
  if (isExisting) {
    actions.push(
      el(
        "button",
        {
          type: "button",
          class: "ghost danger",
          style: "margin-right:auto",
          onclick: () => {
            closeModal();
            mutateBoard(true, (d) => {
              d.stickyNotes = d.stickyNotes.filter((x) => x.id !== note.id);
            });
            syncCanvasOverlayAndToolbar();
          },
        },
        "Delete",
      ),
    );
  }
  actions.push(
    el("button", { type: "button", class: "ghost", onclick: closeModal }, "Cancel"),
    el("button", { type: "button", class: "primary", onclick: save }, "Save"),
  );

  showModal(
    isExisting ? "Edit Sticky Note" : "New Sticky Note",
    [ta, el("div", {}, el("div", { class: "muted small", style: "margin-bottom:6px" }, "Note Color"), colorRow)],
    actions,
  );
  setTimeout(() => ta.focus(), 20);
}

function requestCanvasRedraw() {
  if (wb.rafPending) return;
  wb.rafPending = true;
  requestAnimationFrame(() => {
    wb.rafPending = false;
    drawCanvasFrame();
  });
}

function drawCanvasFrame() {
  const canvas = wb.canvasEl;
  const ctx = wb.canvasCtx;
  const doc = wb.activeBoard;
  if (!canvas || !ctx || !doc) return;

  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;

  const needW = Math.floor(width * dpr);
  const needH = Math.floor(height * dpr);
  if (canvas.width !== needW || canvas.height !== needH) {
    canvas.width = needW;
    canvas.height = needH;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawBackground(ctx, width, height, doc.backgroundPattern, doc.canvasTheme, doc.viewportOffsetX, doc.viewportOffsetY, doc.viewportZoom);

  ctx.save();
  ctx.translate(doc.viewportOffsetX, doc.viewportOffsetY);
  ctx.scale(doc.viewportZoom, doc.viewportZoom);

  for (const stroke of doc.strokes) {
    drawSmoothStroke(ctx, stroke, doc.canvasTheme);
  }
  if (wb.activeStroke && wb.activeStroke.points.length) {
    drawSmoothStroke(ctx, wb.activeStroke, doc.canvasTheme);
  }
  ctx.restore();

  if (wb.eraserScreenPos) {
    ctx.save();
    ctx.strokeStyle = doc.canvasTheme === "DARK" ? "rgba(255,255,255,0.72)" : "rgba(0,0,0,0.52)";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(wb.eraserScreenPos.x, wb.eraserScreenPos.y, 24, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

function renderCanvasOverlays() {
  const wrap = wb.overlaysEl;
  const doc = wb.activeBoard;
  if (!wrap || !doc) return;

  const nodes = [];
  const zoom = doc.viewportZoom;
  const ox = doc.viewportOffsetX;
  const oy = doc.viewportOffsetY;

  const wireDraggableOverlay = (node, item, isSticky) => {
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let dx = 0;
    let dy = 0;

    node.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      e.stopPropagation();
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      dx = 0;
      dy = 0;
      try {
        node.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    });
    node.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      e.stopPropagation();
      dx = e.clientX - startX;
      dy = e.clientY - startY;
      if (Math.hypot(dx, dy) > 6) moved = true;
      const sx = item.x * doc.viewportZoom + doc.viewportOffsetX + dx;
      const sy = item.y * doc.viewportZoom + doc.viewportOffsetY + dy;
      node.style.transform = `translate(${Math.round(sx)}px, ${Math.round(sy)}px)`;
    });
    const finish = (e, cancelled = false) => {
      if (!dragging) return;
      dragging = false;
      e.stopPropagation();
      try {
        if (node.hasPointerCapture(e.pointerId)) node.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      if (cancelled) {
        renderCanvasOverlays();
        return;
      }
      if (moved) {
        const newX = item.x + dx / doc.viewportZoom;
        const newY = item.y + dy / doc.viewportZoom;
        mutateBoard(false, (d) => {
          if (isSticky) {
            d.stickyNotes = d.stickyNotes.map((n) => (n.id === item.id ? { ...n, x: newX, y: newY } : n));
          } else {
            d.textItems = d.textItems.map((t) => (t.id === item.id ? { ...t, x: newX, y: newY } : t));
          }
        });
        renderCanvasOverlays();
      } else {
        if (isSticky) openStickyNoteDialog(item, true);
        else openTextItemDialog(item, true);
      }
    };
    node.addEventListener("pointerup", (e) => finish(e, false));
    node.addEventListener("pointercancel", (e) => finish(e, true));
  };

  for (const note of doc.stickyNotes) {
    const sx = note.x * zoom + ox;
    const sy = note.y * zoom + oy;
    const w = Math.max(80, (note.width || 240) * zoom);
    const fontPx = Math.max(8, Math.min(48, 16 * zoom));
    const box = el(
      "div",
      {
        class: `wb-sticky-item${note.text.trim() ? "" : " empty"}`,
        style: `transform:translate(${Math.round(sx)}px, ${Math.round(sy)}px);width:${Math.round(w)}px;font-size:${fontPx.toFixed(1)}px;background:${argbToHex(note.colorArgb)}`,
      },
      note.text.trim() ? note.text : "Tap to edit note…",
    );
    wireDraggableOverlay(box, note, true);
    nodes.push(box);
  }

  for (const item of doc.textItems) {
    const sx = item.x * zoom + ox;
    const sy = item.y * zoom + oy;
    const fontPx = Math.max(10, Math.min(96, (item.fontSizeSp || 24) * zoom));
    const box = el(
      "div",
      {
        class: "wb-text-item",
        style: `transform:translate(${Math.round(sx)}px, ${Math.round(sy)}px);font-size:${fontPx.toFixed(1)}px;color:${resolveInkHex(item.color, doc.canvasTheme)}`,
      },
      item.text,
    );
    wireDraggableOverlay(box, item, false);
    nodes.push(box);
  }

  wrap.replaceChildren(...nodes);
}

function updateCanvasSubtitle() {
  const sub = host.querySelector(".wb-canvas-sub");
  const doc = wb.activeBoard;
  if (sub && doc) {
    sub.textContent = canvasSubtitle(doc);
  }
  const undoBtn = host.querySelector(".wb-undo-btn");
  const redoBtn = host.querySelector(".wb-redo-btn");
  if (undoBtn) undoBtn.disabled = wb.undoStack.length === 0;
  if (redoBtn) redoBtn.disabled = wb.redoStack.length === 0;
}

function syncCanvasOverlayAndToolbar() {
  requestCanvasRedraw();
  renderCanvasOverlays();
  updateCanvasSubtitle();
}

function wireCanvasInteractions(canvas, view) {
  const pointers = new Map(); // pointerId -> { x, y, type }
  let isMultiTouch = false;
  let prevCentroid = null;
  let prevSpan = 1;

  let activePointerId = null;
  const board = wb.activeBoard;
  const penActive = () => pointers.get(activePointerId)?.type === "pen";
  // WebKit can expose the same Pencil contact through both event APIs.
  // Keep one owner, preferring Pointer Events for coalesced samples.
  const touchPen = Symbol("stylus touch");
  let stylusTouchId = null;
  let ignoreTouchUntil = 0;
  // iPad finger contacts can be as wide as a palm. Only use size to
  // absorb the initial jitter when two wide contacts land together.
  let settlingPinch = false;
  const broadTouch = (e) => e.pointerType === "touch" && Math.max(e.width, e.height) >= 48;
  let effectiveTool = "PEN";
  let downPos = null;
  let lastPanPos = null;
  let movedBeyondSlop = false;

  const getLocalPos = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const screenToWorld = (pos) => {
    const doc = wb.activeBoard;
    return {
      x: (pos.x - doc.viewportOffsetX) / doc.viewportZoom,
      y: (pos.y - doc.viewportOffsetY) / doc.viewportZoom,
    };
  };

  const eraseTo = (pos) => {
    const doc = wb.activeBoard;
    if (!doc) return;
    const from = screenToWorld(wb.eraserScreenPos || pos);
    const to = screenToWorld(pos);
    wb.eraserScreenPos = pos;
    const radiusWorld = 24 / doc.viewportZoom;
    const before = doc.strokes.length;
    const remaining = doc.strokes.filter((s) => !strokeIntersectsEraser(s, from, to, radiusWorld));
    if (remaining.length !== before) {
      if (!wb.eraseSnapshotTaken) {
        pushUndoSnapshot(doc);
        wb.eraseSnapshotTaken = true;
      }
      doc.strokes = remaining;
      doc.updatedAt = Date.now();
      deferSave();
      updateCanvasSubtitle();
    }
  };

  function appendInk(e, final = false) {
    const points = wb.activeStroke.points;
    const last = points[points.length - 1];
    const { x, y } = screenToWorld(getLocalPos(e));
    if (Math.hypot(x - last.x, y - last.y) < (final ? 0.1 : 1.5)) return;
    const pressure = e.pointerType === "pen" && e.pressure > 0
      ? Math.max(0.15, Math.min(1, e.pressure)) : last.pressure;
    points.push({ x, y, pressure });
  }

  // An arm resting on a dock button can generate a click when lifted,
  // even after the Pencil has finished several strokes.
  let buttonTouch = null;
  view.addEventListener("pointerdown", (e) => {
    const button = e.target.closest(".wb-bottom-dock button");
    if (!button) return;
    buttonTouch = e.pointerType === "touch" ? { button, palm: penActive() } : null;
  }, true);
  view.addEventListener("keydown", () => { buttonTouch = null; });
  view.addEventListener("click", (e) => {
    if (!buttonTouch?.button.contains(e.target)) return;
    if (buttonTouch.palm) {
      e.preventDefault();
      e.stopPropagation();
    }
    buttonTouch = null;
  }, true);

  function startPointer(e) {
    const doc = wb.activeBoard;
    if (!doc) return;
    if (e.pointerType === "mouse" && e.button !== 0 && e.button !== 1) return;
    if (e.pointerType !== "pen" && penActive()) return;
    if (e.pointerType === "pen" && buttonTouch) buttonTouch.palm = true;
    if (e.pointerId !== touchPen) {
      e.preventDefault();
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // The contact may already have ended.
      }
    }
    if (e.pointerType === "pen" && pointers.size) {
      if (activePointerId === touchPen) {
        // touchstart preceded pointerdown. Continue the existing line.
        pointers.set(e.pointerId, pointers.get(touchPen));
        pointers.delete(touchPen);
        activePointerId = e.pointerId;
        return;
      }
      if (penActive()) endPointer({ pointerId: activePointerId }, true);
      pointers.clear();
      wb.activeStroke = null;
      wb.eraserScreenPos = null;
      canvas.classList.remove("panning");
    }

    const pos = getLocalPos(e);
    pointers.set(e.pointerId, { x: pos.x, y: pos.y, type: e.pointerType, wide: broadTouch(e) });

    if (pointers.size >= 2) {
      // Enter pinch-to-zoom & pan, cancelling any accidental single-finger stroke
      isMultiTouch = true;
      activePointerId = null;
      wb.activeStroke = null;
      wb.eraserScreenPos = null;
      wb.eraseSnapshotTaken = false;
      const pts = [...pointers.values()];
      settlingPinch = pts[0].wide && pts[1].wide;
      prevCentroid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      prevSpan = Math.max(1, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      requestCanvasRedraw();
      return;
    }

    // During the gap between letters keep a new finger available for
    // pinch-to-zoom, but don't start ink, erasing or a one-finger pan.
    if (e.pointerType === "touch" && performance.now() < ignoreTouchUntil) return;
    isMultiTouch = false;
    activePointerId = e.pointerId;
    downPos = pos;
    lastPanPos = pos;
    movedBeyondSlop = false;

    // Determine effective tool (hardware stylus eraser, stylus-only palm rejection, middle mouse / space pan)
    const isHardwareEraser = e.pointerType === "pen" && (e.button === 5 || (e.buttons & 32) !== 0);
    if (isHardwareEraser) {
      effectiveTool = "ERASER";
    } else if ((wb.stylusOnlyMode && e.pointerType === "touch") || e.button === 1 || wb.spacePanning) {
      effectiveTool = "PAN";
    } else {
      effectiveTool = wb.selectedTool;
    }

    if (effectiveTool === "PAN") canvas.classList.add("panning");

    if (effectiveTool === "PEN" || effectiveTool === "HIGHLIGHTER") {
      const isHl = effectiveTool === "HIGHLIGHTER";
      const worldPt = screenToWorld(pos);
      const pressure = e.pointerType === "pen" && e.pressure > 0 ? Math.max(0.15, Math.min(1, e.pressure)) : 0.5;
      wb.activeStroke = {
        id: uuid(),
        points: [{ x: worldPt.x, y: worldPt.y, pressure }],
        color: wb.selectedColor,
        baseWidth: isHl ? wb.highlighterWidth : wb.penWidth,
        isHighlighter: isHl,
      };
      requestCanvasRedraw();
    } else if (effectiveTool === "ERASER") {
      wb.eraseSnapshotTaken = false;
      eraseTo(pos);
      requestCanvasRedraw();
    }
  }

  function movePointer(e) {
    const doc = wb.activeBoard;
    if (!doc) return;
    if (!pointers.has(e.pointerId)) {
      // Recover a missed down or interrupted stream, but never draw on hover.
      const tipDown = e.pointerType === "pen" && (e.buttons & (1 | 32)); // tip or hardware eraser
      if (tipDown && (!penActive() || activePointerId === touchPen)) {
        startPointer(e);
      }
      if (!pointers.has(e.pointerId)) return;
    }
    if (e.pointerId !== touchPen) e.preventDefault();
    const pos = getLocalPos(e);
    pointers.set(e.pointerId, { x: pos.x, y: pos.y, type: e.pointerType, wide: broadTouch(e) });

    if (isMultiTouch && pointers.size >= 2) {
      const pts = [...pointers.values()];
      const centroid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      const span = Math.max(1, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      if (settlingPinch) {
        settlingPinch = false;
        prevCentroid = centroid;
        prevSpan = span;
        return;
      }
      const zoomChange = span / prevSpan;
      const oldZoom = doc.viewportZoom;
      const newZoom = Math.max(0.25, Math.min(5, oldZoom * zoomChange));
      const actualScale = newZoom / oldZoom;
      const panDx = centroid.x - prevCentroid.x;
      const panDy = centroid.y - prevCentroid.y;

      doc.viewportOffsetX = centroid.x - (centroid.x - doc.viewportOffsetX) * actualScale + panDx;
      doc.viewportOffsetY = centroid.y - (centroid.y - doc.viewportOffsetY) * actualScale + panDy;
      doc.viewportZoom = newZoom;

      prevCentroid = centroid;
      prevSpan = span;
      deferSave();
      syncCanvasOverlayAndToolbar();
      return;
    }

    if (isMultiTouch || e.pointerId !== activePointerId) return;

    if (downPos && Math.hypot(pos.x - downPos.x, pos.y - downPos.y) > 10) {
      movedBeyondSlop = true;
    }

    if ((effectiveTool === "PEN" || effectiveTool === "HIGHLIGHTER") && wb.activeStroke) {
      for (const sample of e.getCoalescedEvents?.() || []) appendInk(sample);
      appendInk(e);
      requestCanvasRedraw();
    } else if (effectiveTool === "ERASER") {
      eraseTo(pos);
      requestCanvasRedraw();
    } else if (effectiveTool === "PAN" && lastPanPos) {
      doc.viewportOffsetX += pos.x - lastPanPos.x;
      doc.viewportOffsetY += pos.y - lastPanPos.y;
      lastPanPos = pos;
      deferSave();
      requestCanvasRedraw();
      renderCanvasOverlays();
    }
  }

  function endPointer(e, cancelled = false) {
    const doc = wb.activeBoard;
    const isPen = pointers.get(e.pointerId)?.type === "pen";
    if (!pointers.delete(e.pointerId)) return;
    if (isPen) {
      // A palm lifting often registers as a fresh finger contact.
      ignoreTouchUntil = performance.now() + 350;
      stylusTouchId = null;
    }
    canvas.classList.remove("panning");

    if (isMultiTouch) {
      if (pointers.size === 0) {
        isMultiTouch = false;
        prevCentroid = null;
      }
      return;
    }
    if (e.pointerId !== activePointerId) return;
    activePointerId = null;

    // Preserve pen samples on cancellation. A cancelled finger stroke
    // may have been the start of a pinch.
    if (doc && wb.activeStroke && (!cancelled || isPen)) {
      if (!cancelled) appendInk(e, true);
      const committed = wb.activeStroke;
      wb.activeStroke = null;
      mutateBoard(true, (d) => {
        d.strokes = [...d.strokes, committed];
      });
      syncCanvasOverlayAndToolbar();
    } else if (!cancelled && doc) {
      if (effectiveTool === "ERASER") {
        eraseTo(getLocalPos(e));
        wb.eraseSnapshotTaken = false;
        wb.eraserScreenPos = null;
        requestCanvasRedraw();
      } else if (!movedBeyondSlop && downPos) {
        const worldPt = screenToWorld(downPos);
        if (effectiveTool === "TEXT") {
          openTextItemDialog(
            { id: uuid(), x: worldPt.x, y: worldPt.y, text: "", color: wb.selectedColor, fontSizeSp: 24 },
            false,
          );
        } else if (effectiveTool === "NOTE") {
          openStickyNoteDialog(
            { id: uuid(), x: worldPt.x, y: worldPt.y, text: "", colorArgb: STICKY_PALETTE[0].argb, width: 240 },
            false,
          );
        }
      }
    } else {
      wb.activeStroke = null;
      wb.eraserScreenPos = null;
      wb.eraseSnapshotTaken = false;
      requestCanvasRedraw();
    }
  }

  function interruptPointer(e) {
    if (e.pointerId === activePointerId && penActive() && stylusTouchId !== null) {
      // The pen pointer was cancelled, but WebKit still tracks the touch.
      pointers.set(touchPen, pointers.get(activePointerId));
      pointers.delete(activePointerId);
      activePointerId = touchPen;
    } else {
      endPointer(e, true);
    }
  }

  // A barrel press can arrive as a pointermove if the tip is already
  // touching. Switch once per press, leaving the current stroke intact.
  let barrelDown = false;
  function handlePenButton(e) {
    if (e.pointerType !== "pen") return false;
    const pressed = Boolean(e.buttons & 2) || (e.type === "pointerdown" && e.button === 2);
    if (pressed && !barrelDown) togglePenShortcut();
    barrelDown = pressed;
    if (!pressed || (e.buttons & (1 | 32))) return false;
    // A button pressed while hovering must never leave a dot or erase ink.
    if (penShortcutEnabled) e.preventDefault();
    if (pointers.has(e.pointerId)) endPointer(e, true);
    return true;
  }
  canvas.addEventListener("pointerdown", e => { if (!handlePenButton(e)) startPointer(e); });
  canvas.addEventListener("pointermove", e => { if (!handlePenButton(e)) movePointer(e); });
  canvas.addEventListener("pointerup", e => {
    if (e.pointerType === "pen") barrelDown = false;
    endPointer(e);
    void flush();
  });
  canvas.addEventListener("pointercancel", e => {
    if (e.pointerType === "pen") barrelDown = false;
    interruptPointer(e);
  });
  canvas.addEventListener("lostpointercapture", interruptPointer);
  canvas.addEventListener("contextmenu", e => {
    if (penShortcutEnabled && e.pointerType === "pen") e.preventDefault();
  });

  // A resting palm may be touches[0]. Follow the Pencil's own identifier
  // and target, even if it is the second or third contact on the page.
  function stylusTouch(e) {
    // Canvas gestures are handled here. Keep Safari from starting a
    // viewport gesture when the palm reaches the screen before the tip.
    if (e.type === "touchstart" && e.cancelable) e.preventDefault();
    // Recover if WebKit cancelled a pointer without ending its Pencil touch.
    if (e.type === "touchstart" && activePointerId === touchPen && e.touches &&
        !Array.from(e.touches).some(t => t.identifier === stylusTouchId && t.touchType === "stylus")) {
      endPointer({ pointerId: touchPen }, true);
    }
    for (const touch of e.changedTouches) {
      if (touch.target !== canvas) continue;
      if (e.type === "touchstart" ? touch.touchType !== "stylus" : touch.identifier !== stylusTouchId) continue;
      if (e.type === "touchmove" && e.cancelable) e.preventDefault();
      const sample = {
        pointerType: "pen", pointerId: touchPen, buttons: 1, pressure: touch.force,
        clientX: touch.clientX, clientY: touch.clientY,
      };
      if (e.type === "touchstart") {
        if (stylusTouchId !== null && stylusTouchId !== touch.identifier) {
          endPointer({ pointerId: activePointerId }, true);
        }
        if (!penActive()) startPointer(sample);
        stylusTouchId = touch.identifier;
      } else if (e.type === "touchmove") {
        if (activePointerId === touchPen) movePointer(sample);
      } else {
        endPointer({ ...sample, pointerId: activePointerId }, e.type === "touchcancel");
      }
    }
  }
  for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"]) {
    canvas.addEventListener(type, stylusTouch, { passive: false });
  }

  wb.cancelGesture = () => {
    barrelDown = false;
    if (penActive() && wb.activeBoard === board) endPointer({ pointerId: activePointerId }, true);
    buttonTouch = null;
    stylusTouchId = null;
    pointers.clear();
    activePointerId = null;
    isMultiTouch = false;
    wb.activeStroke = wb.eraserScreenPos = null;
    wb.eraseSnapshotTaken = false;
    wb.spacePanning = false;
    canvas.className = canvasCursor();
    requestCanvasRedraw();
  };

  // Desktop mouse wheel zoom (or pan)
  canvas.addEventListener(
    "wheel",
    (e) => {
      const doc = wb.activeBoard;
      if (!doc) return;
      e.preventDefault();
      const pos = getLocalPos(e);
      const factor = Math.exp(-e.deltaY * 0.0018);
      const oldZoom = doc.viewportZoom;
      const newZoom = Math.max(0.25, Math.min(5, oldZoom * factor));
      const scale = newZoom / oldZoom;
      doc.viewportOffsetX = pos.x - (pos.x - doc.viewportOffsetX) * scale;
      doc.viewportOffsetY = pos.y - (pos.y - doc.viewportOffsetY) * scale;
      doc.viewportZoom = newZoom;
      deferSave();
      syncCanvasOverlayAndToolbar();
    },
    { passive: false },
  );
}

// ---- Render Views ----
// Existing boards keep their own paper and ink. The library preference
// also supplies the default for new boards.
let preferredTheme = store.get("theme", "LIGHT");

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').content = theme === "DARK" ? "#15161b" : "#f9f9f7";
}
applyTheme(preferredTheme);

function setBoardTheme(theme) {
  preferredTheme = theme;
  store.set("theme", theme);
  applyTheme(theme);
  if (!wb.activeBoard) {
    host.querySelector(".wb-theme-btn")?.replaceWith(themeButton(theme));
    return;
  }
  if (wb.activeBoard.canvasTheme === theme) return;
  mutateBoard(false, doc => { doc.canvasTheme = theme; });
  renderCanvasViewChromeOnly();
  syncCanvasOverlayAndToolbar();
}

function themeButton(theme) {
  const dark = theme === "DARK";
  const label = dark ? "Switch to light mode" : "Switch to dark mode";
  return el("button", {
    type: "button", class: "ghost icon-btn wb-theme-btn",
    title: label, "aria-label": label,
    onclick: () => setBoardTheme(dark ? "LIGHT" : "DARK"),
  }, svgIcon(dark ? ICONS.sun : ICONS.moon), el("span", {}, dark ? "Light" : "Dark"));
}

function lightButton() {
  return el("button", {
    type: "button", class: "ghost icon-btn wb-light-btn",
    "aria-label": "Brightness and warmth", title: "Brightness and warmth",
    "aria-haspopup": "dialog", "aria-controls": "wb-dialog", onclick: onDisplayLight,
  }, svgIcon(ICONS.display), el("span", {}, "Display"));
}

// Keep this button mounted across tool changes. Its label names the next
// action, so the same spot always alternates between drawing and erasing.
function updateQuickTool(button) {
  const erase = wb.selectedTool === "PEN";
  button.title = erase ? "Switch to eraser" : "Switch to pen";
  button.setAttribute("aria-label", button.title);
  button.replaceChildren(svgIcon(erase ? ICONS.eraser : ICONS.pen));
}

function togglePenTool() {
  selectCanvasTool(wb.selectedTool === "PEN" ? "ERASER" : "PEN");
}

function buildCanvasTopBar(doc) {
  const full = fullButton();
  const quick = el("button", {
    type: "button",
    class: "wb-quick-tool",
    onclick: togglePenTool,
  });
  updateQuickTool(quick);
  if (wb.topBarCollapsed) {
    const expand = el(
      "button",
      {
        type: "button",
        class: "ghost icon-btn",
        title: "Expand Top Bar", "aria-label": "Expand toolbar",
        onclick: () => {
          wb.topBarCollapsed = false;
          renderCanvasViewChromeOnly();
        },
      },
      svgIcon(ICONS.chevDown),
    );
    return el("div", { class: "wb-topbar wb-topbar-collapsed" }, quick, themeButton(doc.canvasTheme), expand, full);
  }
  const anyBarClosed = wb.styleBarState === "CLOSED" || wb.toolsBarState === "CLOSED";
  return el(
    "div",
    { class: "wb-topbar", role: "group", "aria-label": "Whiteboard controls" },
    el(
      "button",
      {
        type: "button",
        class: "ghost icon-btn",
        title: "Back to Boards",
        "aria-label": "Back to Boards",
        onclick: closeBoard,
      },
      svgIcon(ICONS.back), el("span", {}, "Boards"),
    ),
    el(
      "button",
      {
        type: "button",
        class: "wb-topbar-title",
        title: "Rename board",
        onclick: () => openRenameBoardDialog(doc.id, doc.title),
      },
      el("b", {}, doc.title),
      el(
        "span",
        { class: "wb-canvas-sub" },
        canvasSubtitle(doc),
      ),
    ),
    quick,
    themeButton(doc.canvasTheme),
    lightButton(),
    full,
    el(
      "div",
      { class: "wb-topbar-controls" },
      el(
        "button",
        {
          type: "button",
          class: "ghost icon-btn wb-undo-btn",
          title: "Undo (Ctrl+Z)", "aria-label": "Undo",
          disabled: wb.undoStack.length === 0,
          onclick: () => undo(),
        },
        svgIcon(ICONS.undo),
      ),
      el(
        "button",
        {
          type: "button",
          class: "ghost icon-btn wb-redo-btn",
          title: "Redo (Ctrl+Shift+Z)", "aria-label": "Redo",
          disabled: wb.redoStack.length === 0,
          onclick: () => redo(),
        },
        svgIcon(ICONS.redo),
      ),
      el("span", { class: "wb-top-sep" }),
      el(
        "button",
        {
          type: "button",
          class: "ghost icon-btn",
          title: "Background Pattern & Canvas Color", "aria-haspopup": "menu",
          onclick: (e) => {
            e.stopPropagation();
            openAnchoredMenu(e.currentTarget, [
              el("div", { class: "wb-popover-section" }, "Background Pattern"),
              ...Object.entries(PATTERN_LABELS).map(([id, lbl]) =>
                el(
                  "button",
                  {
                    type: "button",
                    role: "menuitem",
                    style: doc.backgroundPattern === id ? "color:var(--text-accent,var(--accent));font-weight:600" : "",
                    onclick: () => {
                      closeMenu();
                      mutateBoard(false, (d) => {
                        d.backgroundPattern = id;
                      });
                      syncCanvasOverlayAndToolbar();
                    },
                  },
                  `${doc.backgroundPattern === id ? "✓ " : ""}${lbl}`,
                ),
              ),
              el("div", { class: "ctx-sep" }),
              el("div", { class: "wb-popover-section" }, "Canvas Color"),
              ...[
                ["LIGHT", "White (Black Ink/Text)"],
                ["DARK", "Black (White Ink/Text)"],
              ].map(([id, lbl]) =>
                el(
                  "button",
                  {
                    type: "button",
                    role: "menuitem",
                    style: doc.canvasTheme === id ? "color:var(--text-accent,var(--accent));font-weight:600" : "",
                    onclick: () => {
                      closeMenu();
                      setBoardTheme(id);
                    },
                  },
                  `${doc.canvasTheme === id ? "✓ " : ""}${lbl}`,
                ),
              ),
            ]);
          },
        },
        svgIcon(ICONS.grid), el("span", {}, "Canvas"),
      ),
      el(
        "button",
        {
          type: "button",
          class: `ghost icon-btn${anyBarClosed ? " on" : ""}`,
          title: "Bottom Toolbars (Open / Mini / Close)", "aria-label": "Bottom toolbars", "aria-haspopup": "menu",
          onclick: (e) => {
            e.stopPropagation();
            const makeBarRow = (label, current, onPick) =>
              el(
                "div",
                {},
                el("div", { class: "wb-popover-section" }, label),
                el(
                  "div",
                  { class: "wb-seg-row" },
                  ...[
                    ["EXPANDED", "Open"],
                    ["COLLAPSED", "Mini"],
                    ["CLOSED", "Close"],
                  ].map(([st, txt]) =>
                    el(
                      "button",
                      {
                        type: "button",
                        class: `wb-seg-btn${current === st ? " active" : ""}`,
                        onclick: () => {
                          onPick(st);
                          closeMenu();
                          renderCanvasViewChromeOnly();
                        },
                      },
                      txt,
                    ),
                  ),
                ),
              );
            openAnchoredMenu(e.currentTarget, [
              makeBarRow("Color & Size Bar", wb.styleBarState, (st) => (wb.styleBarState = st)),
              el("div", { class: "ctx-sep" }),
              makeBarRow("Tools Bar", wb.toolsBarState, (st) => (wb.toolsBarState = st)),
              el("div", { class: "ctx-sep" }),
              el("button", { type: "button", role: "menuitem", onclick: () => { wb.styleBarState = "EXPANDED"; wb.toolsBarState = "EXPANDED"; closeMenu(); renderCanvasViewChromeOnly(); } }, "Show Both"),
              el("button", { type: "button", role: "menuitem", onclick: () => { wb.styleBarState = "COLLAPSED"; wb.toolsBarState = "COLLAPSED"; closeMenu(); renderCanvasViewChromeOnly(); } }, "Collapse Both"),
              el("button", { type: "button", role: "menuitem", onclick: () => { wb.styleBarState = "CLOSED"; wb.toolsBarState = "CLOSED"; closeMenu(); renderCanvasViewChromeOnly(); } }, "Close Both"),
            ]);
          },
        },
        svgIcon(ICONS.tune), el("span", {}, "Tools"),
      ),
      el(
        "button",
        {
          type: "button",
          class: `ghost icon-btn${wb.stylusOnlyMode ? " on" : ""}`,
          "aria-pressed": String(wb.stylusOnlyMode),
          "aria-label": "Stylus-only mode",
          title: wb.stylusOnlyMode ? "Stylus-only mode ON (fingers pan)" : "Stylus-only mode OFF (touch & stylus draw)",
          onclick: () => {
            wb.stylusOnlyMode = !wb.stylusOnlyMode;
            saveBrushes();
            renderCanvasViewChromeOnly();
            showToast(
              wb.stylusOnlyMode
                ? "Stylus-only mode ON (fingers pan canvas)"
                : "Stylus-only mode OFF (touch & stylus draw)",
              { ms: 2600 },
            );
          },
        },
        svgIcon(wb.stylusOnlyMode ? ICONS.stylus : ICONS.touch),
        el("span", {}, wb.stylusOnlyMode ? "Pen only" : "Touch"),
      ),
      el("span", { class: "wb-top-sep" }),
      el(
        "button",
        {
          type: "button",
          class: "ghost icon-btn",
          title: "More options", "aria-label": "More options", "aria-haspopup": "menu",
          onclick: (e) => {
            e.stopPropagation();
            openAnchoredMenu(e.currentTarget, [
              el("button", {
                type: "button", role: "menuitem",
                onclick: () => { closeMenu(); openPenShortcutDialog(); },
              }, "Pen shortcut", el("span", { class: "muted", style: "margin-left:auto" }, penShortcutEnabled ? "On" : "Off")),
              el(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  onclick: () => {
                    closeMenu();
                    mutateBoard(false, (d) => {
                      d.viewportOffsetX = 0;
                      d.viewportOffsetY = 0;
                      d.viewportZoom = 1;
                    });
                    syncCanvasOverlayAndToolbar();
                  },
                },
                "Reset View (100%)",
              ),
              el(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  onclick: () => {
                    closeMenu();
                    void exportBoardPng();
                  },
                },
                "Export as PNG",
              ),
              el("div", { class: "ctx-sep" }),
              el(
                "button",
                {
                  type: "button",
                  role: "menuitem",
                  class: "danger",
                  onclick: async () => {
                    closeMenu();
                    const ok = await askConfirm(
                      "Clear Canvas?",
                      "This clears all strokes, text, and notes on this board. You can still Undo immediately after.",
                      "Clear",
                    );
                    if (!ok) return;
                    mutateBoard(true, (d) => {
                      d.strokes = [];
                      d.textItems = [];
                      d.stickyNotes = [];
                    });
                    syncCanvasOverlayAndToolbar();
                  },
                },
                "Clear Canvas",
              ),
            ]);
          },
        },
        svgIcon(ICONS.more),
      ),
      el(
        "button",
        {
          type: "button",
          class: "ghost icon-btn",
          title: "Collapse Top Bar", "aria-label": "Collapse toolbar",
          onclick: () => {
            wb.topBarCollapsed = true;
            renderCanvasViewChromeOnly();
          },
        },
        svgIcon(ICONS.chevUp),
      ),
    ),
  );
}

function renderCanvasView() {
  const doc = wb.activeBoard;
  const view = el("div", { class: "wb-canvas-view" });
  const canvas = document.createElement("canvas");
  canvas.className = canvasCursor();
  const overlays = el("div", { class: "wb-overlays" });

  wb.canvasEl = canvas;
  wb.canvasCtx = canvas.getContext("2d");
  wb.overlaysEl = overlays;
  wireCanvasInteractions(canvas, view);

  wb.resizeObs?.disconnect();
  wb.resizeObs = new ResizeObserver(() => requestCanvasRedraw());
  wb.resizeObs.observe(view);

  const topBarNode = buildCanvasTopBar(doc);
  const bottomDock = buildCanvasBottomDock(doc);
  const toastBar = el("div", {
    class: "wb-toast",
    hidden: true,
  });

  view.append(canvas, overlays, topBarNode, toastBar, bottomDock);
  host.replaceChildren(view);
  updateToastBar();
  syncCanvasOverlayAndToolbar();
}

function buildCanvasBottomDock(doc, includeTools = true) {
  const dock = el("div", { class: "wb-bottom-dock" });
  const toolSupportsColor = wb.selectedTool === "PEN" || wb.selectedTool === "HIGHLIGHTER" || wb.selectedTool === "TEXT";
  const showStyleBar = toolSupportsColor && wb.styleBarState !== "CLOSED";
  const showToolsBar = includeTools && wb.toolsBarState !== "CLOSED";
  const bothCollapsed = showStyleBar && wb.styleBarState === "COLLAPSED" && showToolsBar && wb.toolsBarState === "COLLAPSED";

  const currentToolIcon = () => {
    const map = {
      PEN: ICONS.pen,
      HIGHLIGHTER: ICONS.highlighter,
      ERASER: ICONS.eraser,
      TEXT: ICONS.text,
      NOTE: ICONS.sticky,
      PAN: ICONS.pan,
    };
    return map[wb.selectedTool] || ICONS.pen;
  };

  const miniColorBtn = () =>
    el(
      "button",
      {
        type: "button",
        class: "wb-mini-pill-btn",
        title: "Expand Color & Size Bar",
        onclick: () => {
          wb.styleBarState = "EXPANDED";
          renderCanvasViewChromeOnly();
        },
      },
      el("span", { class: "wb-mini-swatch", style: `background:${resolveInkHex(wb.selectedColor, doc.canvasTheme)}` }),
      svgIcon(ICONS.chevUp),
    );

  const miniToolBtn = () =>
    el(
      "button",
      {
        type: "button",
        class: "wb-mini-pill-btn",
        title: "Expand Tools Bar",
        onclick: () => {
          wb.toolsBarState = "EXPANDED";
          renderCanvasViewChromeOnly();
        },
      },
      svgIcon(currentToolIcon()),
      svgIcon(ICONS.chevUp),
    );

  if (bothCollapsed) {
    dock.append(el("div", { class: "wb-dock-pill" }, miniColorBtn(), el("span", { class: "wb-dock-sep" }), miniToolBtn()));
    return dock;
  }

  if (showStyleBar) {
    if (wb.styleBarState === "COLLAPSED") {
      dock.append(el("div", { class: "wb-dock-pill" }, miniColorBtn()));
    } else {
      const scrollItems = INK_COLORS.map((c) =>
        el("button", {
          type: "button",
          class: `wb-color-dot${wb.selectedColor === c.id ? " active" : ""}`,
          title: c.label,
          "data-color": c.id,
          "aria-pressed": String(wb.selectedColor === c.id),
          style: `background:${resolveInkHex(c.id, doc.canvasTheme)}`,
          onclick: () => {
            wb.colors[wb.selectedTool] = c.id;
            saveBrushes();
            syncBrushButtons();
          },
        }),
      );
      if (wb.selectedTool === "PEN" || wb.selectedTool === "HIGHLIGHTER") {
        scrollItems.push(el("span", { class: "wb-dock-sep" }));
        const widths = wb.selectedTool === "PEN" ? PEN_WIDTHS : HIGHLIGHTER_WIDTHS;
        const activeW = wb.selectedTool === "PEN" ? wb.penWidth : wb.highlighterWidth;
        widths.forEach((w, idx) => {
          const dotPx = 8 + idx * 4;
          scrollItems.push(
            el(
              "button",
              {
                type: "button",
                class: `wb-width-btn${activeW === w ? " active" : ""}`,
                title: `Thickness ${w}px`,
                "data-width": w,
                "aria-pressed": String(activeW === w),
                onclick: () => {
                  if (wb.selectedTool === "PEN") wb.penWidth = w;
                  else wb.highlighterWidth = w;
                  saveBrushes();
                  syncBrushButtons();
                },
              },
              el("span", {
                style: `width:${dotPx}px;height:${dotPx}px;background:${resolveInkHex(wb.selectedColor, doc.canvasTheme)}`,
              }),
            ),
          );
        });
      }
      dock.append(
        el(
          "div",
          { class: "wb-dock-pill wb-brush-row" },
          el("div", { class: "wb-dock-scroll" }, ...scrollItems),
          el("span", { class: "wb-dock-sep" }),
          el(
            "button",
            {
              type: "button",
              class: "ghost wb-dock-ctrl",
              title: "Collapse Color Bar",
              onclick: () => {
                wb.styleBarState = "COLLAPSED";
                renderCanvasViewChromeOnly();
              },
            },
            svgIcon(ICONS.chevDown),
          ),
          el(
            "button",
            {
              type: "button",
              class: "ghost wb-dock-ctrl",
              title: "Close Color Bar",
              onclick: () => {
                wb.styleBarState = "CLOSED";
                renderCanvasViewChromeOnly();
              },
            },
            svgIcon(ICONS.close),
          ),
        ),
      );
    }
  }

  if (showToolsBar) {
    if (wb.toolsBarState === "COLLAPSED") {
      dock.append(el("div", { class: "wb-dock-pill" }, miniToolBtn()));
    } else {
      const tools = [
        ["PEN", "Pen", ICONS.pen],
        ["HIGHLIGHTER", "Highlight", ICONS.highlighter],
        ["ERASER", "Eraser", ICONS.eraser],
        ["TEXT", "Text", ICONS.text],
        ["NOTE", "Note", ICONS.sticky],
        ["PAN", "Pan", ICONS.pan],
      ];
      dock.append(
        el(
          "div",
          { class: "wb-dock-pill wb-tool-row" },
          el(
            "div",
            { class: "wb-dock-scroll" },
            ...tools.map(([id, lbl, ico]) =>
              el(
                "button",
                {
                  type: "button",
                  class: `wb-tool-btn${wb.selectedTool === id ? " active" : ""}`,
                  "data-tool": id,
                  "aria-pressed": String(wb.selectedTool === id),
                  onclick: () => selectCanvasTool(id),
                },
                svgIcon(ico),
                el("span", {}, lbl),
              ),
            ),
          ),
          el("span", { class: "wb-dock-sep" }),
          el(
            "button",
            {
              type: "button",
              class: "ghost wb-dock-ctrl",
              title: "Collapse Tools Bar",
              onclick: () => {
                wb.toolsBarState = "COLLAPSED";
                renderCanvasViewChromeOnly();
              },
            },
            svgIcon(ICONS.chevDown),
          ),
          el(
            "button",
            {
              type: "button",
              class: "ghost wb-dock-ctrl",
              title: "Close Tools Bar",
              onclick: () => {
                wb.toolsBarState = "CLOSED";
                renderCanvasViewChromeOnly();
              },
            },
            svgIcon(ICONS.close),
          ),
        ),
      );
    }
  }

  return dock;
}

function canvasCursor() {
  if (wb.spacePanning || wb.selectedTool === "PAN") return "wb-canvas pan-cursor";
  return wb.selectedTool === "TEXT" ? "wb-canvas text-cursor" : "wb-canvas draw-cursor";
}

function setPressed(button, active) {
  button.classList.toggle("active", active);
  button.setAttribute("aria-pressed", String(active));
}

function saveBrushes() {
  const { colors, penWidth, highlighterWidth, stylusOnlyMode } = wb;
  store.set("whiteboardBrushes", { colors, penWidth, highlighterWidth, stylusOnlyMode });
}

function syncBrushButtons() {
  const width = wb.selectedTool === "PEN" ? wb.penWidth : wb.highlighterWidth;
  for (const button of host.querySelectorAll(".wb-color-dot")) {
    setPressed(button, button.dataset.color === wb.selectedColor);
  }
  for (const button of host.querySelectorAll(".wb-width-btn")) {
    setPressed(button, Number(button.dataset.width) === width);
    button.firstElementChild.style.background = resolveInkHex(wb.selectedColor, wb.activeBoard.canvasTheme);
  }
}

function selectCanvasTool(tool) {
  if (!wb.activeBoard || tool === wb.selectedTool) return;
  wb.selectedTool = tool;
  wb.canvasEl.className = canvasCursor();
  updateQuickTool(host.querySelector(".wb-quick-tool"));
  const dock = host.querySelector(".wb-bottom-dock");
  const row = dock.querySelector(".wb-tool-row");
  if (!row) {
    dock.replaceWith(buildCanvasBottomDock(wb.activeBoard));
    return;
  }
  // Keep the tool row, its focus and its horizontal scroll position intact.
  for (const button of row.querySelectorAll(".wb-tool-btn")) {
    setPressed(button, button.dataset.tool === tool);
  }
  const previous = dock.querySelector(".wb-brush-row .wb-dock-scroll");
  if (previous) wb.brushScroll = previous.scrollLeft;
  if (row.previousElementSibling) row.previousElementSibling.remove();
  const brush = buildCanvasBottomDock(wb.activeBoard, false).firstElementChild;
  if (brush) {
    dock.prepend(brush);
    const scroller = brush.querySelector(".wb-dock-scroll");
    if (scroller) scroller.scrollLeft = wb.brushScroll || 0;
  }
}

function renderCanvasViewChromeOnly() {
  const view = host.querySelector(".wb-canvas-view");
  const doc = wb.activeBoard;
  if (!doc) return;
  if (!view) return renderCanvasView();
  const oldTop = view.querySelector(".wb-topbar");
  const oldDock = view.querySelector(".wb-bottom-dock");
  if (oldTop && oldDock) {
    const scrollers = [".wb-topbar-controls", ".wb-brush-row .wb-dock-scroll", ".wb-tool-row .wb-dock-scroll"];
    const offsets = scrollers.map((sel) => view.querySelector(sel)?.scrollLeft || 0);
    oldTop.replaceWith(buildCanvasTopBar(doc));
    oldDock.replaceWith(buildCanvasBottomDock(doc));
    scrollers.forEach((sel, i) => {
      const row = view.querySelector(sel);
      if (row) row.scrollLeft = offsets[i];
    });
    return;
  }
  renderCanvasView();
}


// With a finger resting on the canvas, a second finger gets pointer events
// but no native click. Activate only a short tap ending on the same button.
// Leave primary taps, scrolling, keyboard and pen clicks to the browser.
let secondaryTap = null;
document.addEventListener("pointerdown", (e) => {
  if (e.pointerType !== "touch" || e.isPrimary) return;
  const button = e.target.closest(".wb-topbar button, .wb-bottom-dock button, .wb-menu button");
  if (!button || button.disabled) return;
  secondaryTap = { id: e.pointerId, button, x: e.clientX, y: e.clientY };
});
document.addEventListener("pointercancel", (e) => {
  if (secondaryTap?.id === e.pointerId) secondaryTap = null;
});
document.addEventListener("pointerup", (e) => {
  if (secondaryTap?.id !== e.pointerId) return;
  const { button, x, y } = secondaryTap;
  secondaryTap = null;
  if (Math.hypot(e.clientX - x, e.clientY - y) > 10) return;
  if (button.contains(document.elementFromPoint(e.clientX, e.clientY))) button.click();
});

// Losing the window during a gesture can swallow both pointerup and keyup.
window.addEventListener("blur", () => {
  secondaryTap = null;
  wb.cancelGesture?.();
});

// ---- Keyboard shortcuts on Canvas ----
document.addEventListener("keydown", (e) => {
  if (e.defaultPrevented) return;
  if (!wb.activeBoard || document.querySelector("dialog:modal")) return;
  const tag = document.activeElement?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || document.activeElement?.isContentEditable) return;

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
    e.preventDefault();
    redo();
    return;
  }
  if (e.code === "Space" && !wb.spacePanning && tag !== "BUTTON") {
    wb.spacePanning = true;
    wb.canvasEl?.classList.add("pan-cursor");
    return;
  }
  const toolMap = { "1": "PEN", "2": "HIGHLIGHTER", "3": "ERASER", "4": "TEXT", "5": "NOTE", "6": "PAN" };
  if (!e.ctrlKey && !e.metaKey && !e.altKey && toolMap[e.key]) {
    selectCanvasTool(toolMap[e.key]);
  } else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === "0") {
    mutateBoard(false, (d) => {
      d.viewportOffsetX = 0;
      d.viewportOffsetY = 0;
      d.viewportZoom = 1;
    });
    syncCanvasOverlayAndToolbar();
  }
});
document.addEventListener("keyup", (e) => {
  if (e.code === "Space" && wb.spacePanning) {
    wb.spacePanning = false;
    if (wb.canvasEl && wb.selectedTool !== "PAN") wb.canvasEl.classList.remove("pan-cursor");
  }
});

// Save completed strokes immediately. Batch rapid pan, zoom and erase events.
let dirty = false;
let saving = null;
let saveTimer;
const warning = document.getElementById("warning");
function reportError(error) {
  console.error(error);
  warning.hidden = false;
  warning.textContent = wb.activeBoard
    ? "Couldn’t save this board. Keep it open and export a PNG. Tap to retry."
    : "Can’t access board storage. Check your browser’s site data settings. Tap to retry.";
}
warning.onclick = () => wb.activeBoard ? flush() : location.reload();

async function saveChanges() {
  while (dirty) {
    const doc = wb.activeBoard;
    dirty = false;
    try {
      const saved = await db.save(doc);
      doc.revision = saved.revision;
      if (doc.id !== saved.id) {
        doc.id = saved.id;
        doc.title = saved.title;
        store.set("lastBoard", doc.id);
        updateTitle();
        showToast("This board changed in another tab. Saved your edits as a separate copy.");
      }
      warning.hidden = true;
    } catch (error) {
      dirty = true;
      reportError(error);
      return false;
    }
  }
  return true;
}

function flush() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!saving && dirty) saving = saveChanges().finally(() => { saving = null; });
  return saving || Promise.resolve(true);
}

function scheduleSaveBoard() {
  dirty = true;
  void flush();
}

function deferSave() {
  dirty = true;
  saveTimer ??= setTimeout(flush, 160);
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) void flush();
});
window.addEventListener("pagehide", flush);

function updateTitle() {
  const title = wb.activeBoard.title;
  document.title = title + " · Whiteboard";
  const label = host.querySelector(".wb-topbar-title b");
  if (label) label.textContent = title;
}

function render() {
  wb.cancelGesture = null;
  wb.resizeObs?.disconnect();
  wb.canvasEl = wb.canvasCtx = wb.overlaysEl = null;
  clearHistory();
  showToast("");
  wb.topBarCollapsed = false;
  applyTheme(wb.activeBoard?.canvasTheme ?? preferredTheme);
  if (wb.activeBoard) {
    store.set("lastBoard", wb.activeBoard.id);
    renderCanvasView();
    updateTitle();
  } else {
    store.set("lastBoard", null);
    document.title = "Whiteboard";
    document.body.classList.remove("focus-mode");
    void gallery();
  }
}

async function closeBoard() {
  wb.cancelGesture?.();
  host.inert = true;
  const saved = await flush();
  host.inert = false;
  if (!saved) return;
  wb.activeBoard = null;
  render();
}

async function createBoard(title, canvasTheme = preferredTheme, backgroundPattern = "DOTTED") {
  const now = Date.now();
  try {
    wb.activeBoard = await db.save({
      id: uuid(), title, createdAt: now, updatedAt: now, canvasTheme, backgroundPattern,
      strokes: [], textItems: [], stickyNotes: [],
      viewportOffsetX: 0, viewportOffsetY: 0, viewportZoom: 1,
    });
    render();
  } catch (error) { reportError(error); }
}

async function openBoard(id) {
  try {
    wb.activeBoard = await db.load(id) || null;
    render();
  } catch (error) { reportError(error); }
}

async function renameBoard(id, name) {
  const title = name.trim() || "Untitled Board";
  if (wb.activeBoard?.id === id) {
    mutateBoard(false, doc => { doc.title = title; });
    updateTitle();
    return;
  }
  try {
    const doc = await db.load(id);
    if (doc) await db.save({ ...doc, title, updatedAt: Date.now() });
    await gallery();
  } catch (error) { reportError(error); }
}

function boardMenu(anchor, board) {
  function action(label, fn, danger = false) {
    return el("button", { role: "menuitem", class: danger ? "danger" : "", onclick: async () => {
      closeMenu();
      try { await fn(); } catch (error) { reportError(error); }
    } }, label);
  }
  openAnchoredMenu(anchor, [
    action("Rename", () => openRenameBoardDialog(board.id, board.title)),
    action("Duplicate", async () => {
      const now = Date.now();
      await db.save({ ...board, id: uuid(), revision: undefined, title: board.title + " (copy)", createdAt: now, updatedAt: now });
      await gallery();
    }),
    action("Delete", async () => {
      if (!await askConfirm("Delete board?", "“" + board.title + "” will be permanently deleted from this browser.", "Delete")) return;
      await db.remove(board.revision);
      await gallery();
    }, true),
  ]);
}

async function gallery() {
  try {
    const docs = await db.list();
    if (wb.activeBoard) return;
    const grid = el("div", { class: "grid" });
    const create = el("button", { class: "primary", onclick: openNewBoardDialog }, svgIcon(ICONS.plus), "New board");
    const heading = el("header", {}, el("img", { src: "./icon.svg", width: 40, height: 40, alt: "" }),
      el("h1", {}, "Whiteboard"), create, themeButton(preferredTheme), fullButton());
    host.replaceChildren(el("section", { class: "library" }, heading,
      el("p", { class: "muted" }, "Saved in this browser only. Clearing site data deletes your boards."), grid));
    if (!docs.length) grid.append(el("button", { class: "start", onclick: openNewBoardDialog },
      svgIcon(ICONS.plus), "Create your first board"));
    for (const doc of docs.sort((a, b) => b.updatedAt - a.updatedAt)) {
      const open = el("button", { class: "card-open", onclick: () => openBoard(doc.id) },
        renderBoard(doc, true), el("strong", {}, doc.title), el("span", {}, fmtShortDate(doc.updatedAt, true)));
      const options = el("button", { class: "card-menu", "aria-label": "Options for " + doc.title,
        onclick: e => boardMenu(e.currentTarget, doc) }, svgIcon(ICONS.more));
      grid.append(el("article", {}, open, options));
    }
  } catch (error) { reportError(error); }
}

async function start() {
  await db.connect();
  const last = store.get("lastBoard", null);
  if (last) return openBoard(last);
  if (!store.get("visited", false) && !(await db.list()).length) {
    store.set("visited", true);
    return createBoard("Untitled Board");
  }
  await gallery();
}
start().catch(reportError);

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(error => console.warn("Offline cache unavailable", error));
}
