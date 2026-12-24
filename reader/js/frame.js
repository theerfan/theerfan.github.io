/* Bootstrap for HTML documents that carry scripts. It runs first inside the
   document's sandboxed iframe (sandbox="allow-scripts", no allow-same-origin:
   an opaque origin with no access to the reader's DOM, storage or cookies) and
   talks to the reader only through postMessage (see frame-host.js):

     → host  { type: "ready" | "height" | "link" | "anchor" | "interact" | "image" }
     ← host  { type: "theme" | "locate" | "tops" }

   It also gives the page in-memory localStorage/sessionStorage/cookies (the
   real ones are unavailable to an opaque origin), keeps the frame as tall as
   its content so the reader scrolls it like a normal page, hands link clicks
   to the reader, and runs dark-mode ink over whatever the page draws. */
(function () {
  "use strict";
  var script = document.currentScript;
  var hostOrigin = (script && script.getAttribute("data-host-origin")) || "*";
  var root = document.documentElement;
  var host = window.parent;

  function post(msg) {
    msg.reader = "doc-frame";
    try {
      host.postMessage(msg, hostOrigin);
    } catch (e) {
      /* host gone */
    }
  }

  /* The page's own stylesheets arrive in @layer page (js/html.js), under
     frame.css; styles its scripts add later (a template's runtime CSS, say)
     would land unlayered and override the page's static rules. Put them in
     the same layer, so the page's cascade order is preserved. */
  var LAYERED = /@layer\s+page\s*\{/;
  function layerStyle(el) {
    if (!el || el.localName !== "style" || el.id === "reader-ink") return;
    var css = el.textContent || "";
    if (!css.trim() || LAYERED.test(css) || /@(import|charset|namespace)\b/i.test(css)) return;
    el.textContent = "@layer page {\n" + css + "\n}";
  }
  if (window.MutationObserver) {
    new MutationObserver(function (records) {
      records.forEach(function (r) {
        var t = r.type === "characterData" ? r.target.parentNode : r.target;
        if (t && t.localName === "style") layerStyle(t);
        r.addedNodes.forEach(function (n) {
          if (n.nodeType !== 1) return;
          if (n.localName === "style") layerStyle(n);
          else if (n.querySelectorAll) Array.prototype.forEach.call(n.querySelectorAll("style"), layerStyle);
        });
      });
    }).observe(document, { childList: true, subtree: true, characterData: true });
  }

  /* A srcdoc page can't put URLs in history (scroll-spies that track the current
     section with replaceState would throw): such calls become no-ops. */
  ["pushState", "replaceState"].forEach(function (name) {
    var orig = window.history && window.history[name];
    if (typeof orig !== "function") return;
    try {
      window.history[name] = function () {
        try {
          return orig.apply(window.history, arguments);
        } catch (e) {
          return undefined;
        }
      };
    } catch (e) {
      /* read-only */
    }
  });

  /* Storage stand-ins: pages that remember settings keep working (per view). */
  function memoryStorage() {
    var data = Object.create(null);
    return {
      get length() {
        return Object.keys(data).length;
      },
      key: function (i) {
        var k = Object.keys(data);
        return i < k.length ? k[i] : null;
      },
      getItem: function (k) {
        k = String(k);
        return k in data ? data[k] : null;
      },
      setItem: function (k, v) {
        data[String(k)] = String(v);
      },
      removeItem: function (k) {
        delete data[String(k)];
      },
      clear: function () {
        data = Object.create(null);
      }
    };
  }

  ["localStorage", "sessionStorage"].forEach(function (name) {
    var ok = false;
    try {
      ok = !!window[name];
    } catch (e) {
      ok = false;
    }
    if (ok) return;
    try {
      Object.defineProperty(window, name, {
        configurable: true,
        enumerable: true,
        value: memoryStorage()
      });
    } catch (e) {
      /* leave it throwing */
    }
  });

  try {
    void document.cookie;
  } catch (e) {
    var jar = Object.create(null);
    try {
      Object.defineProperty(document, "cookie", {
        configurable: true,
        get: function () {
          return Object.keys(jar)
            .map(function (k) {
              return k + "=" + jar[k];
            })
            .join("; ");
        },
        set: function (v) {
          var pair = String(v).split(";")[0];
          var i = pair.indexOf("=");
          if (i > 0) jar[pair.slice(0, i).trim()] = pair.slice(i + 1).trim();
        }
      });
    } catch (e2) {
      /* leave it throwing */
    }
  }

  /* Messages from the reader: theme switches and anchor look-ups. */
  window.addEventListener("message", function (ev) {
    if (ev.source !== host) return;
    if (hostOrigin !== "*" && ev.origin !== hostOrigin) return;
    var d = ev.data;
    if (!d || typeof d !== "object" || d.reader !== "doc-host") return;
    if (d.type === "theme" && (d.theme === "dark" || d.theme === "light")) {
      root.setAttribute("data-theme", d.theme);
      if (/^(amoled|obsidian|midnight|light)$/.test(d.palette || "")) root.setAttribute("data-palette", d.palette);
      else root.removeAttribute("data-palette");
      if (/^#[0-9a-f]{6}$/i.test((d.accent || "").trim())) root.style.setProperty("--accent", d.accent.trim());
      else root.style.removeProperty("--accent");
      if (/^#[0-9a-f]{6}$/i.test((d.accentInk || "").trim())) root.style.setProperty("--accent-ink", d.accentInk.trim());
      else root.style.removeProperty("--accent-ink");
      var w = parseInt(d.warmth, 10);
      root.style.setProperty("--warmth", String(w >= 0 && w <= 100 ? w : 0));
      if (/^(literata|sans|legible)$/.test(d.font || "")) root.setAttribute("data-font", d.font);
      else root.removeAttribute("data-font");
      var scale = parseFloat(d.scale);
      if (scale >= 0.85 && scale <= 1.5) root.style.setProperty("--text-scale", String(scale));
      else root.style.removeProperty("--text-scale");
      var lh = parseFloat(d.lineHeight);
      if (lh >= 1.2 && lh <= 2.4) root.style.setProperty("--line-height", String(lh));
      else root.style.removeProperty("--line-height");
    } else if (d.type === "locate") {
      locate(String(d.id || ""), d.seq);
    } else if (d.type === "tops") {
      post({ type: "tops", seq: d.seq, items: headingTops() });
    }
  });

  function findTarget(id) {
    if (!id) return null;
    var el = document.getElementById(id);
    if (el) return el;
    var named = document.getElementsByName(id);
    return named.length ? named[0] : null;
  }

  /* Where each heading is (for the reader's reading-position memory). */
  function headingTops() {
    var out = [];
    var hs = document.querySelectorAll("h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]");
    for (var i = 0; i < hs.length && out.length < 3000; i++) {
      if (!hs[i].getClientRects().length) continue;
      out.push({
        id: hs[i].id,
        top: hs[i].getBoundingClientRect().top + window.scrollY,
        text: (hs[i].textContent || "").replace(/\s+/g, " ").trim().slice(0, 160)
      });
    }
    return out;
  }

  function locate(id, seq) {
    var el = findTarget(id);
    var top = null;
    if (el) {
      var margin = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
      top = el.getBoundingClientRect().top + window.scrollY - margin;
    }
    post({ type: "anchor", seq: seq, id: id, found: !!el, top: top });
  }

  /* Links: the page's own handlers run first; whatever is left (a plain
     navigation) is handed to the reader, which resolves it against the
     document's place in the repo. javascript: links stay inside the frame. */
  function linkFrom(ev) {
    if (ev.defaultPrevented) return null;
    var t = ev.target;
    var a = t && t.closest ? t.closest("a") : null;
    if (!a) return null;
    var href =
      a.getAttribute("href") ||
      a.getAttribute("xlink:href") ||
      a.getAttributeNS("http://www.w3.org/1999/xlink", "href");
    if (!href || /^\s*javascript:/i.test(href)) return null;
    return { a: a, href: href };
  }

  window.addEventListener("click", function (ev) {
    if (ev.button !== 0) return;
    var link = linkFrom(ev);
    if (!link) return;
    ev.preventDefault();
    post({
      type: "link",
      href: link.href,
      newTab: !!(ev.metaKey || ev.ctrlKey || ev.shiftKey)
    });
  });

  /* Images: a tap opens the reader's image viewer (js/lightbox.js) with the
     page's images; images that are links stay links. Only addresses are sent. */
  var SMALL = 48;
  function bigEnough(img) {
    var r = img.getBoundingClientRect();
    return r.width >= SMALL && r.height >= SMALL && !(img.naturalWidth && img.naturalWidth < SMALL && img.naturalHeight < SMALL);
  }
  function viewable(img) {
    if (!img || img.localName !== "img" || !bigEnough(img)) return false;
    if (img.closest("a[href], button, .katex, mjx-container")) return false;
    var src = img.currentSrc || img.src || "";
    return /^https?:\/\//i.test(src) || /^data:image\//i.test(src);
  }
  function largest(set) {
    var best = "", bv = -1;
    String(set || "").split(/,\s+(?=\S)/).forEach(function (part) {
      var bits = part.trim().split(/\s+/);
      var d = bits[1] || "1x";
      var v = parseFloat(d) * (/x$/.test(d) ? 1000 : 1) || 0;
      if (bits[0] && v > bv) { bv = v; best = bits[0]; }
    });
    try { return best ? new URL(best, document.baseURI).href : ""; } catch (e) { return ""; }
  }
  window.addEventListener("click", function (ev) {
    if (ev.defaultPrevented || ev.button !== 0) return;
    var t = ev.target;
    var img = t && t.closest ? t.closest("img") : null;
    if (!viewable(img)) return;
    var all = Array.prototype.filter.call(document.images, function (el) { return el === img || viewable(el); });
    var items = all.slice(0, 300).map(function (el) {
      var fig = el.closest("figure");
      var cap = fig && fig.querySelector("figcaption");
      var src = el.currentSrc || el.src;
      return {
        src: src, full: largest(el.getAttribute("srcset")) || src, alt: el.getAttribute("alt") || "",
        caption: ((cap && cap.textContent) || el.getAttribute("alt") || el.getAttribute("title") || "").slice(0, 1000),
        w: el.naturalWidth || 0, h: el.naturalHeight || 0
      };
    });
    ev.preventDefault();
    post({ type: "image", index: all.indexOf(img), items: items });
  });

  window.addEventListener("auxclick", function (ev) {
    if (ev.button !== 1) return;
    var link = linkFrom(ev);
    if (!link) return;
    ev.preventDefault();
    post({ type: "link", href: link.href, newTab: true });
  });

  /* Height: report the content height so the host sizes the frame to fit.
     Pages sized in vh units would grow forever (the frame's viewport is the
     frame); stop following after a burst of back-to-back growth. */
  var lastHeight = -1;
  var growth = [];
  var frozen = false;

  function measure() {
    if (frozen) return;
    var scrollbar = Math.max(0, window.innerHeight - root.clientHeight);
    var h = Math.ceil(root.getBoundingClientRect().height + scrollbar);
    if (h === lastHeight) return;
    if (h > lastHeight && lastHeight > 0) {
      var now = Date.now();
      growth.push(now);
      growth = growth.filter(function (t) {
        return now - t < 3000;
      });
      if (growth.length > 30) {
        frozen = true;
        return;
      }
    }
    lastHeight = h;
    post({ type: "height", height: h });
  }

  var queued = false;
  function scheduleMeasure() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(function () {
      queued = false;
      measure();
    });
  }

  if (window.ResizeObserver) new ResizeObserver(scheduleMeasure).observe(root);
  [200, 600, 1500, 3000, 6000].forEach(function (ms) {
    setTimeout(measure, ms);
  });

  var told = false;
  ["wheel", "touchstart", "keydown", "mousedown"].forEach(function (type) {
    window.addEventListener(
      type,
      function () {
        if (told) return;
        told = true;
        post({ type: "interact" });
      },
      { capture: true, passive: true }
    );
  });

  document.addEventListener("DOMContentLoaded", function () {
    var body = document.body;
    if (body) {
      body.classList.add("markdown-body", "doc-html");
      if (window.ReaderInk) window.ReaderInk.watch(body, { html: true });
    }
    post({ type: "ready" });
    measure();
  });

  window.addEventListener("load", function () {
    measure();
    if (window.ReaderInk && document.body) {
      setTimeout(function () {
        window.ReaderInk.rescanCanvases(document.body);
      }, 300);
    }
  });
})();
