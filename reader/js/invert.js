/* Per-image color inversion (same button style and sync logic as x-shell).
   Places a contrast toggle button in the top-right corner of every content
   image in #article, and a matching toggle button inside the full-screen image
   viewer (.lb, js/lightbox.js), keeping both views in sync. */
(function (global) {
  "use strict";
  const doc = global.document;

  const INVERT_SVG =
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">' +
    '<path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18V4c4.41 0 8 3.59 8 8s-3.59 8-8 8z"/>' +
    "</svg>";
  const SKIP_INSIDE =
    ".katex, .MathJax, mjx-container, .doc-pager, .restyle-head, .restyle-byline, button, .lb, " +
    ".embedded-post-publication-logo, .ss-card-kind, nav, header.site, .file-list";
  const SKIP_CLASS =
    /(^|\s)(emoji|wp-smiley|mwe-math-fallback-image-(inline|display)|tex|latex|icon|avatar|logo)(\s|$)/i;
  const MIN_SIDE = 48;
  const invertedImages = Object.create(null);

  function normalizeKey(url) {
    if (!url) return "";
    const s = String(url).trim();
    if (!s) return "";
    if (s.indexOf("data:") === 0) return s.slice(0, 128) + "#" + s.length;
    try {
      const u = new URL(s, global.location.href);
      u.hash = "";
      return u.toString();
    } catch (e) {
      return s;
    }
  }

  function keyOf(img) {
    if (!img) return "";
    return normalizeKey(img.currentSrc || img.getAttribute("src") || "");
  }

  function candidate(img) {
    if (!img || !img.isConnected || img.localName !== "img") return false;
    if (img.closest(SKIP_INSIDE)) return false;
    if (SKIP_CLASS.test(img.className || "") || /^\\/.test(img.getAttribute("alt") || "")) return false;
    if (!(img.currentSrc || img.getAttribute("src"))) return false;
    const r = img.getBoundingClientRect();
    if (r.width < MIN_SIDE || r.height < MIN_SIDE) return false;
    if (img.naturalWidth && img.naturalWidth < MIN_SIDE && img.naturalHeight < MIN_SIDE) return false;
    return true;
  }

  function applyState(wrap, btn, inverted) {
    const on = !!inverted;
    if (wrap && wrap.classList.contains("reader-img-inverted") !== on) {
      wrap.classList.toggle("reader-img-inverted", on);
    }
    if (btn) {
      if (btn.classList.contains("reader-inverted") !== on) {
        btn.classList.toggle("reader-inverted", on);
      }
      const pressed = on ? "true" : "false";
      if (btn.getAttribute("aria-pressed") !== pressed) btn.setAttribute("aria-pressed", pressed);
      const label = on ? "Restore image colors" : "Invert image colors";
      if (btn.getAttribute("aria-label") !== label) {
        btn.setAttribute("aria-label", label);
        btn.setAttribute("title", label);
      }
    }
  }

  function findDirectBtn(wrap) {
    if (!wrap || !wrap.children) return null;
    for (let i = 0; i < wrap.children.length; i++) {
      if (wrap.children[i].classList && wrap.children[i].classList.contains("reader-img-invert-btn")) {
        return wrap.children[i];
      }
    }
    return null;
  }

  function sync() {
    const root = doc.getElementById("article");
    if (!root) return;
    const imgs = root.querySelectorAll("img");
    for (let i = 0; i < imgs.length; i++) {
      const img = imgs[i];
      if (!candidate(img)) continue;
      const target = (img.parentElement && img.parentElement.localName === "picture") ? img.parentElement : img;
      if (!target.parentNode) continue;
      let wrap = target.parentElement && target.parentElement.classList.contains("reader-img-wrap")
        ? target.parentElement
        : null;
      if (!wrap) {
        let isBlock = false;
        try {
          isBlock = getComputedStyle(target).display === "block";
        } catch (e) { /* ignore */ }
        wrap = doc.createElement("span");
        wrap.className = isBlock ? "reader-img-wrap reader-img-wrap-block" : "reader-img-wrap";
        target.parentNode.insertBefore(wrap, target);
        wrap.appendChild(target);
      }
      let btn = findDirectBtn(wrap);
      if (!btn) {
        btn = doc.createElement("button");
        btn.type = "button";
        btn.className = "reader-img-invert-btn";
        btn.setAttribute("aria-label", "Invert image colors");
        btn.setAttribute("title", "Invert image colors");
        btn.setAttribute("aria-pressed", "false");
        btn.innerHTML = INVERT_SVG;
        wrap.appendChild(btn);
      }
      const key = keyOf(img);
      if (key) {
        wrap.dataset.readerImgKey = key;
        btn.dataset.readerImgKey = key;
        applyState(wrap, btn, !!invertedImages[key]);
      }
    }
  }

  let lbBtn = null;
  let lbSlideObs = null;

  function currentLightboxItem() {
    const lb = global.ReaderLightbox;
    const st = lb && lb._state;
    if (!st || !st.open || !st.items) return null;
    return st.items[st.index] || null;
  }

  function syncLightbox() {
    const lbRoot = doc.querySelector(".lb");
    const top = lbRoot && lbRoot.querySelector(".lb-top");
    if (!top) return;
    if (!lbBtn || !lbBtn.isConnected) {
      lbBtn = top.querySelector(".lb-invert-btn");
      if (!lbBtn) {
        lbBtn = doc.createElement("button");
        lbBtn.type = "button";
        lbBtn.className = "lb-btn lb-invert-btn";
        lbBtn.setAttribute("aria-label", "Invert image colors");
        lbBtn.setAttribute("title", "Invert image colors");
        lbBtn.setAttribute("aria-pressed", "false");
        lbBtn.innerHTML = INVERT_SVG;
        lbBtn.addEventListener("click", function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          const item = currentLightboxItem();
          if (!item || item.kind !== "img") return;
          const key = (item.el && keyOf(item.el)) || normalizeKey(item.src);
          if (!key) return;
          const next = !invertedImages[key];
          if (next) invertedImages[key] = true;
          else delete invertedImages[key];
          sync();
          const media = lbRoot.querySelector(".lb-media");
          if (item.el) {
            const f = getComputedStyle(item.el).filter;
            item.filter = f;
            if (media) media.style.filter = (f && f !== "none") ? f : "";
          } else if (media) {
            item.filter = next ? "invert(1)" : "";
            media.style.filter = item.filter;
          }
          applyState(null, lbBtn, next);
        });
        const closeBtn = top.querySelector(".lb-close");
        top.insertBefore(lbBtn, closeBtn || null);
      }
    }
    if (!lbSlideObs) {
      const slide = lbRoot.querySelector(".lb-slide");
      if (slide) {
        lbSlideObs = new MutationObserver(function () { syncLightbox(); });
        lbSlideObs.observe(slide, { childList: true });
      }
    }
    const item = currentLightboxItem();
    if (!item || item.kind !== "img") {
      lbBtn.hidden = true;
      return;
    }
    lbBtn.hidden = false;
    const key = (item.el && keyOf(item.el)) || normalizeKey(item.src);
    const on = !!(key && invertedImages[key]);
    applyState(null, lbBtn, on);
  }

  function setInverted(url, on) {
    const key = normalizeKey(url);
    if (!key) return;
    if (on) invertedImages[key] = true;
    else delete invertedImages[key];
    sync();
    syncLightbox();
  }

  function install() {
    let timer = 0;
    function schedule() {
      if (timer) return;
      timer = setTimeout(function () {
        timer = 0;
        sync();
      }, 40);
    }

    /* Capture on window so tapping the button never opens the lightbox or follows a link. */
    global.addEventListener("click", function (ev) {
      const t = ev.target;
      if (!t || !t.closest) return;
      const btn = t.closest(".reader-img-invert-btn");
      if (!btn) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (typeof ev.stopImmediatePropagation === "function") ev.stopImmediatePropagation();
      const wrap = btn.closest(".reader-img-wrap") || btn.parentElement;
      const img = wrap && wrap.querySelector("img");
      const key = (btn.dataset && btn.dataset.readerImgKey) ||
        (wrap && wrap.dataset && wrap.dataset.readerImgKey) ||
        keyOf(img);
      const next = !(wrap && wrap.classList.contains("reader-img-inverted"));
      if (key) {
        if (next) invertedImages[key] = true;
        else delete invertedImages[key];
        sync();
      } else {
        applyState(wrap, btn, next);
      }
    }, true);

    /* Prevent lightbox long-press handler from firing on the invert button. */
    global.addEventListener("pointerdown", function (ev) {
      const t = ev.target;
      if (t && t.closest && t.closest(".reader-img-invert-btn")) {
        ev.stopPropagation();
      }
    }, true);

    const root = doc.getElementById("article");
    if (root) {
      root.addEventListener("load", function (ev) {
        if (ev.target && ev.target.localName === "img") schedule();
      }, true);
      new MutationObserver(function (records) {
        for (let i = 0; i < records.length; i++) {
          const rec = records[i];
          if (rec.target && rec.target.closest && rec.target.closest(".reader-img-invert-btn")) continue;
          for (let j = 0; j < rec.addedNodes.length; j++) {
            const n = rec.addedNodes[j];
            if (n.nodeType !== 1) continue;
            if (n.classList && (n.classList.contains("reader-img-wrap") || n.classList.contains("reader-img-invert-btn"))) continue;
            schedule();
            return;
          }
        }
      }).observe(root, { childList: true, subtree: true });
    }

    doc.addEventListener("reader:view", schedule);
    doc.addEventListener("reader:lightbox", function (ev) {
      if (ev && ev.detail && ev.detail.open) syncLightbox();
    });
    schedule();
  }

  global.ReaderImageInvert = { sync: sync, setInverted: setInverted };

  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", install);
  else install();
})(window);
