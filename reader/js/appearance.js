/* Appearance, typography and Display Light ("Aa" popover), ported from AgentDeck:
   - Background themes: AMOLED, Obsidian, Midnight, Light (keeps data-theme="dark"|"light"
     in sync so dark-mode diagrams, frames and Android system bars follow automatically).
   - Accent color: 8 quick swatches + Custom… popover for UI accent and Text accent (Auto).
   - Typography: Font family, Font size (A− / slider / A+), Line spacing (Compact / Normal /
     Relaxed), Reading width (Narrow / Normal / Wide / Full), plus Reset.
   - Display light (SecondLight): software Brightness (0–100%) and Tanner Helland blackbody
     Warmth (0–120%) rendered via a full-screen multiply overlay. */
(function (global) {
  "use strict";
  const doc = global.document;
  const root = doc.documentElement;

  const THEME_MODES = [
    { id: "amoled", label: "AMOLED", dark: true },
    { id: "obsidian", label: "Obsidian", dark: true },
    { id: "midnight", label: "Midnight", dark: true },
    { id: "light", label: "Light", dark: false }
  ];

  const ACCENT_PRESETS = [
    { name: "Terracotta", hex: "#d97757" },
    { name: "Ocean", hex: "#5b9cf6" },
    { name: "Violet", hex: "#a78bfa" },
    { name: "Emerald", hex: "#34d399" },
    { name: "Rose", hex: "#fb7185" },
    { name: "Amber", hex: "#f59e0b" },
    { name: "Cyan", hex: "#22d3ee" },
    { name: "Silver", hex: "#e4e4e7" }
  ];

  const FONT_OPTIONS = [
    { id: "serif", label: "Source Serif", stack: '"Source Serif 4", Georgia, serif' },
    { id: "literata", label: "Literata", stack: '"Literata", Georgia, serif' },
    { id: "sans", label: "Plex Sans", stack: '"IBM Plex Sans", system-ui, sans-serif' },
    { id: "legible", label: "Hyperlegible", stack: '"Atkinson Hyperlegible", system-ui, sans-serif' }
  ];

  const LH_OPTIONS = [
    { id: 1.45, label: "Compact" },
    { id: 1.75, label: "Normal" },
    { id: 2.0, label: "Relaxed" }
  ];

  const WIDTH_OPTIONS = [
    { id: "34rem", label: "Narrow" },
    { id: "46rem", label: "Normal" },
    { id: "62rem", label: "Wide" },
    { id: "100%", label: "Full" }
  ];

  const TEXT_DEFAULTS = { font: "serif", scale: 1, lh: 1.75, width: "46rem" };
  const LIGHT_DEFAULTS = { brightness: 100, warmth: 0 };
  const WARMTH_MAX = 120;
  const NEUTRAL_KELVIN = 6500;
  const FLUX_MIN_KELVIN = 1200;

  function $(id) {
    return doc.getElementById(id);
  }

  function readPref(key) {
    if (global.ReaderPrefs && global.ReaderPrefs.read) return global.ReaderPrefs.read(key);
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }

  function writePref(key, value) {
    if (global.ReaderPrefs && global.ReaderPrefs.write) {
      global.ReaderPrefs.write(key, value);
      return;
    }
    try { localStorage.setItem(key, value); } catch (e) { /* ignore */ }
  }

  function removePref(key) {
    try { localStorage.removeItem(key); } catch (e) { /* ignore */ }
    try { sessionStorage.removeItem(key); } catch (e) { /* ignore */ }
    try { doc.cookie = key + "=; Max-Age=0; Path=/; SameSite=Lax"; } catch (e) { /* ignore */ }
  }

  /* ---- Color math (ported from AgentDeck) ----------------------------------- */

  function contrastTextFor(hex) {
    const m = String(hex || "").match(/^#?([0-9a-f]{6})$/i);
    if (!m) return "#ffffff";
    const n = parseInt(m[1], 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return lum > 0.56 ? "#111114" : "#ffffff";
  }

  function readableTextAccent(hex, dark) {
    const m = String(hex || "").match(/^#?([0-9a-f]{6})$/i);
    if (!m) return dark ? "#5eead4" : "#115e59";
    const n = parseInt(m[1], 16);
    let r = (n >> 16) & 255;
    let g = (n >> 8) & 255;
    let b = n & 255;
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    if (!dark) {
      if (lum > 0.62) {
        const f = 0.52 / lum;
        r = Math.round(r * f);
        g = Math.round(g * f);
        b = Math.round(b * f);
      }
    } else if (lum < 0.42) {
      const mix = Math.min(0.68, (0.48 - lum) * 1.45);
      r = Math.round(r + (255 - r) * mix);
      g = Math.round(g + (255 - g) * mix);
      b = Math.round(b + (255 - b) * mix);
    }
    return "#" + [r, g, b].map(function (v) {
      return ("0" + Math.max(0, Math.min(255, v)).toString(16)).slice(-2);
    }).join("");
  }

  /* ---- Blackbody Display Light (ported from AgentDeck / SecondLight) -------- */

  function blackbodyRgb(kelvin) {
    const t = kelvin / 100;
    const clamp = function (v) { return Math.min(255, Math.max(0, v)); };
    const red = t <= 66 ? 255 : clamp(329.698727446 * Math.pow(t - 60, -0.1332047592));
    const green = t <= 66
      ? clamp(99.4708025861 * Math.log(t) - 161.1195681661)
      : clamp(288.1221695283 * Math.pow(t - 60, -0.0755148492));
    let blue;
    if (t >= 66) blue = 255;
    else if (t <= 19) blue = 0;
    else blue = clamp(138.5177312231 * Math.log(t - 10) - 305.0447927307);
    return { red: red, green: green, blue: blue };
  }

  const NEUTRAL_BB = blackbodyRgb(NEUTRAL_KELVIN);

  function relativeWarmthGains(kelvin) {
    const c = blackbodyRgb(kelvin);
    return {
      red: Math.min(1, c.red / NEUTRAL_BB.red),
      green: Math.min(1, c.green / NEUTRAL_BB.green),
      blue: Math.min(1, c.blue / NEUTRAL_BB.blue)
    };
  }

  function warmthGains(percent) {
    const clamped = Math.min(WARMTH_MAX, Math.max(0, Math.round(Number(percent) || 0)));
    const progress = clamped / 100;
    if (progress <= 1) {
      const neutralMired = 1000000 / NEUTRAL_KELVIN;
      const warmestMired = 1000000 / FLUX_MIN_KELVIN;
      const kelvin = 1000000 / (neutralMired + (warmestMired - neutralMired) * progress);
      return relativeWarmthGains(kelvin);
    }
    const warmest = relativeWarmthGains(FLUX_MIN_KELVIN);
    const extend = function (g) { return Math.max(0, 1 - (1 - g) * progress); };
    return { red: extend(warmest.red), green: extend(warmest.green), blue: extend(warmest.blue) };
  }

  function screenLightColor(brightness, warmth) {
    const gains = warmthGains(warmth);
    const dimScale = 1 - (1 - brightness / 100) * 0.94;
    const r = Math.round(255 * gains.red * dimScale);
    const g = Math.round(255 * gains.green * dimScale);
    const b = Math.round(255 * gains.blue * dimScale);
    return "rgb(" + r + ", " + g + ", " + b + ")";
  }

  /* ---- State readers -------------------------------------------------------- */

  function isPalette(id) {
    return THEME_MODES.some(function (t) { return t.id === id; });
  }

  function currentPalette() {
    const attr = root.getAttribute("data-palette");
    if (isPalette(attr)) return attr;
    return root.getAttribute("data-theme") === "dark" ? "obsidian" : "light";
  }

  function isDarkPalette(palette) {
    for (let i = 0; i < THEME_MODES.length; i++) {
      if (THEME_MODES[i].id === palette) return THEME_MODES[i].dark;
    }
    return false;
  }

  function getAccentState() {
    const rawA = String(readPref("reader-accent") || "").trim();
    const rawT = String(readPref("reader-text-accent") || "").trim();
    return {
      accent: /^#[0-9a-f]{6}$/i.test(rawA) ? rawA.toLowerCase() : "",
      textAccent: /^#[0-9a-f]{6}$/i.test(rawT) ? rawT.toLowerCase() : ""
    };
  }

  function getTypography() {
    const font = root.getAttribute("data-font");
    const scale = parseFloat(root.style.getPropertyValue("--text-scale"));
    const lh = parseFloat(root.style.getPropertyValue("--line-height"));
    const width = (root.style.getPropertyValue("--measure") || "").trim();
    return {
      font: FONT_OPTIONS.some(function (f) { return f.id === font; }) ? font : TEXT_DEFAULTS.font,
      scale: scale >= 0.85 && scale <= 1.5 ? scale : TEXT_DEFAULTS.scale,
      lh: LH_OPTIONS.some(function (l) { return Math.abs(l.id - lh) < 0.01; }) ? lh : TEXT_DEFAULTS.lh,
      width: width || TEXT_DEFAULTS.width
    };
  }

  function getScreenLight() {
    let saved = null;
    try { saved = JSON.parse(readPref("reader-screen-light") || "null"); } catch (e) { saved = null; }
    if (!saved || typeof saved !== "object") {
      const legacy = parseInt(readPref("reader-warmth"), 10);
      return {
        brightness: LIGHT_DEFAULTS.brightness,
        warmth: legacy > 0 && legacy <= WARMTH_MAX ? legacy : LIGHT_DEFAULTS.warmth
      };
    }
    const b = Number(saved.brightness);
    const w = Number(saved.warmth);
    return {
      brightness: isFinite(b) ? Math.min(100, Math.max(0, Math.round(b))) : LIGHT_DEFAULTS.brightness,
      warmth: isFinite(w) ? Math.min(WARMTH_MAX, Math.max(0, Math.round(w))) : LIGHT_DEFAULTS.warmth
    };
  }

  /* ---- Appliers ------------------------------------------------------------- */

  function applyPalette(palette, save) {
    const mode = isPalette(palette) ? palette : "obsidian";
    const dark = isDarkPalette(mode);
    root.setAttribute("data-palette", mode);
    root.setAttribute("data-theme", dark ? "dark" : "light");
    if (save) {
      writePref("reader-palette", mode);
      writePref("reader-theme", dark ? "dark" : "light");
    }
    const acc = getAccentState();
    applyAccent(acc.accent, acc.textAccent, false);
    doc.querySelectorAll(".theme-mode-btn[data-palette]").forEach(function (btn) {
      const on = btn.getAttribute("data-palette") === mode;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function applyAccent(accent, textAccent, save) {
    const dark = isDarkPalette(currentPalette());
    const hasAccent = /^#[0-9a-f]{6}$/i.test(String(accent || ""));
    const hasText = /^#[0-9a-f]{6}$/i.test(String(textAccent || ""));
    const hex = hasAccent ? String(accent).toLowerCase() : "";
    const defaultAccent = dark ? "#2dd4bf" : "#0f766e";
    const effectiveAccent = hex || defaultAccent;
    const textHex = hasText
      ? String(textAccent).toLowerCase()
      : (hasAccent ? readableTextAccent(hex, dark) : (dark ? "#5eead4" : "#115e59"));

    if (hasAccent) {
      root.style.setProperty("--accent", hex);
      root.style.setProperty("--accent-text", contrastTextFor(hex));
      root.style.setProperty("--hover-border", hex);
    } else {
      root.style.removeProperty("--accent");
      root.style.removeProperty("--accent-text");
      root.style.removeProperty("--hover-border");
    }
    if (hasAccent || hasText) {
      root.style.setProperty("--accent-ink", textHex);
    } else {
      root.style.removeProperty("--accent-ink");
    }

    if (save) {
      if (hasAccent) writePref("reader-accent", hex);
      else removePref("reader-accent");
      if (hasText) writePref("reader-text-accent", textHex);
      else removePref("reader-text-accent");
    }

    const custom = $("accentCustom");
    if (custom) custom.value = effectiveAccent;
    const hexEl = $("accentHex");
    if (hexEl) hexEl.textContent = hasAccent ? hex : effectiveAccent + " (default)";
    const textCustom = $("textAccentCustom");
    if (textCustom) textCustom.value = textHex;
    const textHexEl = $("textAccentHex");
    if (textHexEl) textHexEl.textContent = hasText ? textHex : textHex + " (auto)";

    doc.querySelectorAll("#accentSwatches .accent-swatch, #textAccentQuickSwatches .accent-swatch").forEach(function (sw) {
      const on = hasAccent && sw.getAttribute("data-hex") === hex;
      sw.classList.toggle("active", on);
      sw.setAttribute("aria-pressed", on ? "true" : "false");
    });
    doc.querySelectorAll("#textAccentSwatches .accent-swatch").forEach(function (sw) {
      const on = hasText && sw.getAttribute("data-hex") === textHex;
      sw.classList.toggle("active", on);
      sw.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function applyTypography(t, save) {
    const next = Object.assign({}, getTypography(), t || {});
    next.scale = Math.round(Math.min(1.5, Math.max(0.85, Number(next.scale) || 1)) * 100) / 100;

    if (next.font === "serif") root.removeAttribute("data-font");
    else root.setAttribute("data-font", next.font);

    if (Math.abs(next.scale - 1) < 0.005) root.style.removeProperty("--text-scale");
    else root.style.setProperty("--text-scale", String(next.scale));

    if (Math.abs(next.lh - TEXT_DEFAULTS.lh) < 0.005) root.style.removeProperty("--line-height");
    else root.style.setProperty("--line-height", String(next.lh));

    if (next.width === TEXT_DEFAULTS.width) root.style.removeProperty("--measure");
    else root.style.setProperty("--measure", next.width);

    if (save) {
      writePref("reader-font", next.font);
      writePref("reader-text-size", String(next.scale));
      writePref("reader-line-height", String(next.lh));
      writePref("reader-text-width", next.width);
    }

    const pct = Math.round(next.scale * 100);
    const range = $("textSizeRange");
    if (range) range.value = String(pct);
    const val = $("textSizeVal");
    if (val) val.textContent = pct + "%";
    const dec = $("textSizeDec");
    if (dec) dec.disabled = next.scale <= 0.85;
    const inc = $("textSizeInc");
    if (inc) inc.disabled = next.scale >= 1.5;

    doc.querySelectorAll("#textFonts .theme-mode-btn").forEach(function (b) {
      const on = b.getAttribute("data-val") === next.font;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    doc.querySelectorAll("#textLh .theme-mode-btn").forEach(function (b) {
      const on = Math.abs(parseFloat(b.getAttribute("data-val")) - next.lh) < 0.01;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    doc.querySelectorAll("#textWidth .theme-mode-btn").forEach(function (b) {
      const on = b.getAttribute("data-val") === next.width;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function applyScreenLight(light, save) {
    const cur = getScreenLight();
    const brightness = Math.min(100, Math.max(0, Math.round(light && light.brightness !== undefined ? Number(light.brightness) : cur.brightness)));
    const warmth = Math.min(WARMTH_MAX, Math.max(0, Math.round(light && light.warmth !== undefined ? Number(light.warmth) : cur.warmth)));
    const active = brightness < 100 || warmth > 0;
    const overlay = $("screenLightOverlay");

    /* Clear legacy dark-only text warmth variable so blackbody Display Light is the single source. */
    root.style.removeProperty("--warmth");

    if (!active) {
      root.classList.remove("has-screen-light");
      root.style.removeProperty("--screen-light-color");
      if (overlay) {
        overlay.hidden = true;
        overlay.style.backgroundColor = "";
      }
    } else {
      const color = screenLightColor(brightness, warmth);
      root.classList.add("has-screen-light");
      root.style.setProperty("--screen-light-color", color);
      if (overlay) {
        overlay.style.backgroundColor = color;
        overlay.hidden = false;
      }
    }

    if (save) {
      writePref("reader-screen-light", JSON.stringify({ brightness: brightness, warmth: warmth }));
      if (warmth === 0) removePref("reader-warmth");
    }

    const bRange = $("lightBrightnessRange");
    if (bRange) bRange.value = String(brightness);
    const bVal = $("lightBrightnessVal");
    if (bVal) bVal.textContent = brightness + "%";
    const wRange = $("lightWarmthRange");
    if (wRange) wRange.value = String(warmth);
    const wVal = $("lightWarmthVal");
    if (wVal) wVal.textContent = warmth + "%";
    const btn = $("textBtn");
    if (btn) btn.classList.toggle("light-on", active);
  }

  /* ---- Popover positioning & wiring ----------------------------------------- */

  function closePopovers() {
    const tp = $("textPopover");
    const ap = $("themePopover");
    if (tp) tp.hidden = true;
    if (ap) ap.hidden = true;
    const btn = $("textBtn");
    if (btn) btn.setAttribute("aria-expanded", "false");
  }

  function closeOtherMenus() {
    ["moreMenu", "bookmarkMenu"].forEach(function (id) {
      const el = $(id);
      if (el && el.open) el.open = false;
    });
  }

  function positionPopover(pop, anchor) {
    const r = anchor.getBoundingClientRect();
    pop.style.left = "0px";
    pop.style.top = "0px";
    pop.hidden = false;
    const pr = pop.getBoundingClientRect();
    const vw = global.innerWidth || doc.documentElement.clientWidth;
    const vh = global.innerHeight || doc.documentElement.clientHeight;
    const left = Math.max(8, Math.min(r.right - pr.width, vw - pr.width - 8));
    const top = Math.max(8, Math.min(r.bottom + 8, vh - pr.height - 8));
    pop.style.left = left + "px";
    pop.style.top = top + "px";
  }

  function makeBtn(cls, label, attrs, onClick) {
    const b = doc.createElement("button");
    b.type = "button";
    b.className = cls;
    if (label) b.textContent = label;
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "style") b.style.cssText = attrs[k];
      else b.setAttribute(k, attrs[k]);
    });
    b.addEventListener("click", onClick);
    return b;
  }

  function init() {
    const textBtn = $("textBtn");
    const textPopover = $("textPopover");
    const themePopover = $("themePopover");
    if (!textBtn || !textPopover || !themePopover) return;

    function renderModes(container) {
      if (!container) return;
      container.textContent = "";
      THEME_MODES.forEach(function (m) {
        container.appendChild(makeBtn("theme-mode-btn", m.label, { "data-palette": m.id }, function () {
          applyPalette(m.id, true);
        }));
      });
    }
    renderModes($("textThemeModes"));
    renderModes($("themeModes"));

    function renderAccentSwatches(container, forText) {
      if (!container) return;
      container.textContent = "";
      ACCENT_PRESETS.forEach(function (p) {
        container.appendChild(makeBtn("accent-swatch", "", {
          "data-hex": p.hex,
          title: p.name + " (" + p.hex + ")",
          "aria-label": forText ? p.name + " text" : p.name,
          style: "background:" + p.hex
        }, function () {
          const cur = getAccentState();
          if (forText) applyAccent(cur.accent, p.hex, true);
          else applyAccent(p.hex, cur.textAccent, true);
        }));
      });
    }
    renderAccentSwatches($("textAccentQuickSwatches"), false);
    renderAccentSwatches($("accentSwatches"), false);
    renderAccentSwatches($("textAccentSwatches"), true);

    const fontsEl = $("textFonts");
    if (fontsEl) {
      fontsEl.textContent = "";
      FONT_OPTIONS.forEach(function (f) {
        fontsEl.appendChild(makeBtn("theme-mode-btn", f.label, {
          "data-val": f.id,
          style: "font-family:" + f.stack
        }, function () {
          applyTypography({ font: f.id }, true);
        }));
      });
    }

    const lhEl = $("textLh");
    if (lhEl) {
      lhEl.textContent = "";
      LH_OPTIONS.forEach(function (l) {
        lhEl.appendChild(makeBtn("theme-mode-btn", l.label, { "data-val": String(l.id) }, function () {
          applyTypography({ lh: l.id }, true);
        }));
      });
    }

    const widthEl = $("textWidth");
    if (widthEl) {
      widthEl.textContent = "";
      WIDTH_OPTIONS.forEach(function (w) {
        widthEl.appendChild(makeBtn("theme-mode-btn", w.label, { "data-val": w.id }, function () {
          applyTypography({ width: w.id }, true);
        }));
      });
    }

    /* Custom… accent popover controls */
    $("textOpenAppearance").addEventListener("click", function (ev) {
      ev.stopPropagation();
      textPopover.hidden = true;
      positionPopover(themePopover, textBtn);
    });
    $("accentCustom").addEventListener("input", function (ev) {
      const cur = getAccentState();
      applyAccent(ev.target.value, cur.textAccent, true);
    });
    $("accentReset").addEventListener("click", function () {
      applyAccent("", "", true);
    });
    $("textAccentCustom").addEventListener("input", function (ev) {
      const cur = getAccentState();
      applyAccent(cur.accent, ev.target.value, true);
    });
    $("textAccentSync").addEventListener("click", function () {
      const cur = getAccentState();
      applyAccent(cur.accent, "", true);
    });

    /* Font size controls */
    $("textSizeRange").addEventListener("input", function (ev) {
      applyTypography({ scale: Number(ev.target.value) / 100 }, true);
    });
    $("textSizeDec").addEventListener("click", function () {
      applyTypography({ scale: getTypography().scale - 0.08 }, true);
    });
    $("textSizeInc").addEventListener("click", function () {
      applyTypography({ scale: getTypography().scale + 0.08 }, true);
    });
    $("textReset").addEventListener("click", function () {
      applyTypography(TEXT_DEFAULTS, true);
    });

    /* Display Light controls */
    $("lightBrightnessRange").addEventListener("input", function (ev) {
      applyScreenLight({ brightness: Number(ev.target.value) }, true);
    });
    $("lightBrightnessDec").addEventListener("click", function () {
      applyScreenLight({ brightness: getScreenLight().brightness - 10 }, true);
    });
    $("lightBrightnessInc").addEventListener("click", function () {
      applyScreenLight({ brightness: getScreenLight().brightness + 10 }, true);
    });
    $("lightWarmthRange").addEventListener("input", function (ev) {
      applyScreenLight({ warmth: Number(ev.target.value) }, true);
    });
    $("lightWarmthDec").addEventListener("click", function () {
      applyScreenLight({ warmth: getScreenLight().warmth - 10 }, true);
    });
    $("lightWarmthInc").addEventListener("click", function () {
      applyScreenLight({ warmth: getScreenLight().warmth + 10 }, true);
    });
    $("lightReset").addEventListener("click", function () {
      applyScreenLight(LIGHT_DEFAULTS, true);
    });

    /* Open / close popovers */
    textBtn.addEventListener("click", function (ev) {
      ev.stopPropagation();
      const wasOpen = !textPopover.hidden || !themePopover.hidden;
      closePopovers();
      if (wasOpen) return;
      closeOtherMenus();
      positionPopover(textPopover, textBtn);
      textBtn.setAttribute("aria-expanded", "true");
    });

    ["moreMenu", "bookmarkMenu"].forEach(function (id) {
      const m = $(id);
      if (m) m.addEventListener("toggle", function () { if (m.open) closePopovers(); });
    });

    doc.addEventListener("pointerdown", function (ev) {
      if (textPopover.hidden && themePopover.hidden) return;
      if (textPopover.contains(ev.target) || themePopover.contains(ev.target) || textBtn.contains(ev.target)) return;
      closePopovers();
    });

    doc.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && (!textPopover.hidden || !themePopover.hidden)) {
        closePopovers();
      }
    });

    global.addEventListener("resize", function () {
      if (!textPopover.hidden) positionPopover(textPopover, textBtn);
      if (!themePopover.hidden) positionPopover(themePopover, textBtn);
    });

    /* Initial hydration */
    applyPalette(currentPalette(), false);
    applyTypography(getTypography(), false);
    applyScreenLight(getScreenLight(), false);
  }

  global.ReaderAppearance = {
    close: closePopovers,
    isOpen: function () {
      const tp = $("textPopover");
      const ap = $("themePopover");
      return !!(tp && !tp.hidden) || !!(ap && !ap.hidden);
    },
    applyPalette: applyPalette,
    applyScreenLight: applyScreenLight,
    screenLightColor: screenLightColor
  };

  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", init);
  else init();
})(window);
