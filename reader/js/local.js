/* Open local HTML, Markdown, or text files directly from the user's device.
   Route: #/~local/<id>[#anchor]

   - Files stay 100% on this device (stored in IndexedDB "reader-local-files-v1",
     never uploaded anywhere), so multi-megabyte HTML reports with embedded SVGs,
     images, and charts work offline and survive reloads;
   - HTML files render via ReaderHTML (supporting both Reader style and
     ⋯ → Page style → Original for interactive/styled HTML);
   - Markdown / text files render via ReaderMarkdown with KaTeX math and syntax
     highlighting;
   - Entry points: "Open file from device" button on the catalog home, in the
     ⋯ menu from any page, and drag-and-drop anywhere onto the Reader window. */
(function (global) {
  "use strict";
  const document = global.document;
  const DB_NAME = "reader-local-files-v1";
  const STORE = "files";
  const MAX_BYTES = 50 * 1024 * 1024; /* 50 MB safety cap per file */
  const ACCEPT = ".html,.htm,.md,.markdown,.txt,text/html,text/markdown,text/plain";

  let dbPromise = null;
  const listeners = [];
  const els = {};
  let isCatalogHome = false;
  let toastTimer = 0;

  /* ---- IndexedDB storage ------------------------------------------------- */

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!global.indexedDB) {
        reject(new Error("This browser doesn\u2019t support local file storage (IndexedDB)."));
        return;
      }
      const req = global.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: "id" });
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error("Couldn\u2019t open local file storage.")); };
    });
    return dbPromise;
  }

  function tx(mode, fn) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const t = db.transaction(STORE, mode);
        const s = t.objectStore(STORE);
        let result;
        try {
          result = fn(s);
        } catch (e) {
          reject(e);
          return;
        }
        t.oncomplete = function () { resolve(result && "result" in result ? result.result : result); };
        t.onerror = function () { reject(t.error || new Error("Local storage error.")); };
        t.onabort = function () { reject(t.error || new Error("Local storage aborted.")); };
      });
    });
  }

  async function listMeta() {
    try {
      const all = await tx("readonly", function (s) { return s.getAll(); });
      return (all || [])
        .map(function (r) {
          return {
            id: r.id,
            name: r.name,
            title: r.title,
            kind: r.kind,
            size: r.size,
            added: r.added || 0,
            opened: r.opened || r.added || 0
          };
        })
        .sort(function (a, b) { return b.opened - a.opened; });
    } catch (e) {
      return [];
    }
  }

  async function getFile(id) {
    if (!id) return null;
    try {
      return (await tx("readonly", function (s) { return s.get(id); })) || null;
    } catch (e) {
      return null;
    }
  }

  async function putFile(record) {
    await tx("readwrite", function (s) { return s.put(record); });
    notify();
  }

  async function deleteFile(id, withUndo) {
    const existing = await getFile(id);
    if (!existing) return;
    await tx("readwrite", function (s) { return s.delete(id); });
    notify();
    if (withUndo) {
      toast("Removed \u201c" + (existing.title || existing.name) + "\u201d", function () {
        putFile(existing);
      });
    }
  }

  function notify() {
    renderHome();
    listeners.forEach(function (fn) {
      try { fn(); } catch (e) { /* ignore */ }
    });
  }

  /* ---- File detection & metadata ----------------------------------------- */

  function hashFor(id, anchor) {
    return "#/~local/" + encodeURIComponent(id) + (anchor ? "#" + encodeURIComponent(anchor) : "");
  }

  function makeId() {
    return "f_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  }

  function detectKind(name, mime, content) {
    const n = String(name || "").toLowerCase();
    const m = String(mime || "").toLowerCase();
    if (/\.html?$/.test(n) || m.indexOf("html") !== -1) return "html";
    if (/\.(md|markdown|mdown|mkd)$/.test(n) || m.indexOf("markdown") !== -1) return "markdown";
    const head = String(content || "").replace(/^\uFEFF/, "").trim().slice(0, 600);
    if (/^<!doctype\s+html\b|^<html\b|^<head\b|^<body\b|^<(?:article|main|section|div|style|meta)\b/i.test(head)) {
      return "html";
    }
    return /\.txt$/.test(n) ? "text" : "markdown";
  }

  function cleanFileName(name) {
    return String(name || "Document").replace(/\.(html?|md|markdown|txt)$/i, "").replace(/[_]+/g, " ").trim() || "Document";
  }

  function extractTitle(content, kind, name) {
    const s = String(content || "");
    if (kind === "html") {
      try {
        const doc = new DOMParser().parseFromString(s, "text/html");
        const h1 = doc.querySelector("h1");
        const h1Text = h1 ? (h1.textContent || "").replace(/\s+/g, " ").trim() : "";
        const t = (doc.title || "").replace(/\s+/g, " ").trim();
        if (t && t.length <= 180) return t;
        if (h1Text && h1Text.length <= 180) return h1Text;
      } catch (e) { /* fallback */ }
    } else {
      const m = s.replace(/^\uFEFF/, "").match(/^\s*#\s+(.+?)\s*#*\s*$/m);
      if (m && m[1].trim()) return m[1].trim().slice(0, 180);
    }
    return cleanFileName(name);
  }

  function formatSize(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return Math.round(n / 1024) + " KB";
    return (n / (1024 * 1024)).toFixed(1) + " MB";
  }

  function formatTime(ts) {
    const t = Number(ts) || 0;
    if (!t) return "";
    const diff = Date.now() - t;
    if (diff < 60000) return "just now";
    const mins = Math.floor(diff / 60000);
    if (mins < 60) return mins + "m ago";
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return hrs + "h ago";
    const days = Math.floor(hrs / 24);
    if (days === 1) return "yesterday";
    if (days < 7) return days + "d ago";
    try {
      return new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    } catch (e) {
      return "";
    }
  }

  function readAsText(file) {
    if (file.text) return file.text();
    return new Promise(function (resolve, reject) {
      const r = new FileReader();
      r.onload = function () { resolve(String(r.result || "")); };
      r.onerror = function () { reject(new Error("Couldn\u2019t read that file.")); };
      r.readAsText(file);
    });
  }

  /* Save one or more File objects from an <input type="file"> or drag-and-drop,
     and navigate to the first opened file. */
  async function importFiles(fileList) {
    const files = Array.prototype.slice.call(fileList || []).filter(Boolean);
    if (!files.length) return null;

    let firstId = "";
    let imported = 0;
    const existing = await tx("readonly", function (s) { return s.getAll(); }).catch(function () { return []; });

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (f.size > MAX_BYTES) {
        toast("\u201c" + f.name + "\u201d is larger than 50 MB");
        continue;
      }
      let content;
      try {
        content = await readAsText(f);
      } catch (e) {
        toast("Couldn\u2019t read \u201c" + f.name + "\u201d");
        continue;
      }
      if (!content || !content.trim()) {
        toast("\u201c" + f.name + "\u201d is empty");
        continue;
      }
      const kind = detectKind(f.name, f.type, content);
      const title = extractTitle(content, kind, f.name);
      const now = Date.now();

      /* Reuse the existing entry if the exact same file is opened again. */
      const dup = (existing || []).find(function (e) {
        return e.name === f.name && e.size === f.size && e.content === content;
      });
      if (dup) {
        dup.opened = now;
        dup.title = title;
        await putFile(dup);
        if (!firstId) firstId = dup.id;
        imported++;
        continue;
      }

      const rec = {
        id: makeId(),
        name: String(f.name || "document").slice(0, 240),
        title: title,
        kind: kind,
        size: f.size || content.length,
        content: content,
        added: now,
        opened: now
      };
      await putFile(rec);
      if (!firstId) firstId = rec.id;
      imported++;
    }

    if (firstId) {
      const targetHash = hashFor(firstId);
      if (global.location.hash === targetHash && global.ReaderApp && global.ReaderApp.rerender) {
        global.ReaderApp.rerender();
      } else {
        global.location.hash = targetHash;
      }
      if (imported > 1) toast("Opened " + imported + " files from device");
    }
    return firstId;
  }

  function pickFile() {
    if (!els.input) return;
    els.input.value = "";
    els.input.click();
  }

  /* ---- Rendering a stored local file ------------------------------------- */

  async function render(id) {
    const file = await getFile(id);
    if (!file) {
      const err = new Error("This file isn\u2019t stored in this browser (files stay only on the device where you opened them).");
      err.localMissing = true;
      throw err;
    }
    /* Refresh opened timestamp in background. */
    file.opened = Date.now();
    putFile(file).catch(function () { /* ignore */ });

    const ctx = {
      owner: "",
      repo: "",
      branch: "",
      path: file.id,
      local: file.id,
      localName: file.name
    };

    let wrap;
    if (file.kind === "html") {
      wrap = await global.ReaderHTML.render(file.content, ctx, { sourceText: file.content });
    } else {
      wrap = await global.ReaderMarkdown.render(file.content, ctx);
    }

    const title = (wrap.getAttribute && wrap.getAttribute("data-doc-title")) || file.title || cleanFileName(file.name);
    if (title && title !== file.title) {
      file.title = title;
      putFile(file).catch(function () { /* ignore */ });
    }

    return {
      wrap: wrap,
      title: title,
      name: file.name,
      kind: file.kind,
      size: file.size,
      metaLabel: file.name + " \u00b7 " + formatSize(file.size)
    };
  }

  /* ---- UI: Picker, Drag-and-drop, Catalog "From this device" ------------- */

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function toast(message, undo) {
    if (!els.toast) return;
    els.toast.innerHTML = '<span class="bm-toast-text"></span>';
    els.toast.firstChild.textContent = message;
    if (undo) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = "Undo";
      b.addEventListener("click", function () {
        els.toast.hidden = true;
        undo();
      });
      els.toast.appendChild(b);
    }
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.hidden = true; }, undo ? 5000 : 2600);
  }

  const ICON_X = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';

  async function renderHome() {
    if (!els.home || !els.homeList) return;
    const files = await listMeta();
    els.home.hidden = !isCatalogHome || files.length === 0;
    if (!files.length) {
      els.homeList.innerHTML = "";
      return;
    }
    if (els.homeCount) els.homeCount.textContent = String(files.length);
    els.homeList.innerHTML = files.map(function (f) {
      const badge = f.kind === "html" ? "HTML" : f.kind === "text" ? "TXT" : "MD";
      const meta = [f.name, formatSize(f.size), formatTime(f.opened)].filter(Boolean).join(" \u00b7 ");
      return (
        '<li class="fav-item local-card-item" data-local-id="' + esc(f.id) + '">' +
        '<a class="fav-link" href="' + esc(hashFor(f.id)) + '">' +
        '<span class="local-card-top"><span class="bm-badge">' + badge + '</span></span>' +
        '<span class="fav-title">' + esc(f.title || f.name) + "</span>" +
        '<span class="fav-meta">' + esc(meta) + "</span>" +
        "</a>" +
        '<button type="button" class="fav-remove" data-local-remove="' + esc(f.id) +
        '" aria-label="Remove ' + esc(f.title || f.name) + '" title="Remove from this device">' + ICON_X + "</button>" +
        "</li>"
      );
    }).join("");
  }

  function wireDragDrop() {
    let depth = 0;
    const overlay = document.createElement("div");
    overlay.className = "local-drop-overlay";
    overlay.hidden = true;
    overlay.innerHTML = '<div class="local-drop-box">Drop HTML or Markdown file to read</div>';
    document.body.appendChild(overlay);

    function hasFiles(ev) {
      const dt = ev.dataTransfer;
      if (!dt || !dt.types) return false;
      for (let i = 0; i < dt.types.length; i++) if (dt.types[i] === "Files") return true;
      return false;
    }

    global.addEventListener("dragenter", function (ev) {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      depth++;
      overlay.hidden = false;
    });
    global.addEventListener("dragover", function (ev) {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = "copy";
    });
    global.addEventListener("dragleave", function (ev) {
      if (!hasFiles(ev)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) overlay.hidden = true;
    });
    global.addEventListener("drop", function (ev) {
      depth = 0;
      overlay.hidden = true;
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      if (ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files.length) {
        importFiles(ev.dataTransfer.files);
      }
    });
  }

  function build() {
    /* Shared hidden file input */
    const input = document.createElement("input");
    input.type = "file";
    input.id = "localFileInput";
    input.accept = ACCEPT;
    input.multiple = true;
    input.hidden = true;
    input.addEventListener("change", function () {
      if (input.files && input.files.length) importFiles(input.files);
    });
    document.body.appendChild(input);
    els.input = input;

    /* Catalog hero button (placed in index.html or inserted right after #jumpForm) */
    const heroBtn = document.getElementById("openFileBtn");
    if (heroBtn) heroBtn.addEventListener("click", pickFile);

    /* ⋯ menu action button */
    const menuBtn = document.getElementById("openFileMenuBtn");
    if (menuBtn) {
      menuBtn.addEventListener("click", function () {
        const menu = document.getElementById("moreMenu");
        if (menu) menu.open = false;
        pickFile();
      });
    }

    /* Catalog home: "From this device" section (hidden when empty) */
    const view = document.getElementById("catalogView");
    const anchor = view && (document.getElementById("favoritesSection") || view.querySelector(".saved-heading"));
    if (view && anchor) {
      const sec = document.createElement("section");
      sec.className = "fav-home local-home";
      sec.id = "localFilesSection";
      sec.setAttribute("aria-labelledby", "localFilesHeading");
      sec.hidden = true;
      sec.innerHTML =
        '<h2 class="fav-heading" id="localFilesHeading">From this device <span class="fav-count"></span></h2>' +
        '<ul class="fav-list fav-cards" id="localFilesList"></ul>';
      view.insertBefore(sec, anchor);
      els.home = sec;
      els.homeList = document.getElementById("localFilesList");
      els.homeCount = sec.querySelector(".fav-count");
      els.homeList.addEventListener("click", function (ev) {
        const del = ev.target.closest("[data-local-remove]");
        if (!del) return;
        ev.preventDefault();
        ev.stopPropagation();
        deleteFile(del.getAttribute("data-local-remove"), true);
      });
    }

    const t = document.createElement("div");
    t.className = "bm-toast local-toast";
    t.setAttribute("role", "status");
    t.setAttribute("aria-live", "polite");
    t.hidden = true;
    document.body.appendChild(t);
    els.toast = t;

    wireDragDrop();
  }

  document.addEventListener("DOMContentLoaded", function () {
    build();
    renderHome();
    document.addEventListener("reader:view", function (ev) {
      const d = ev.detail || {};
      isCatalogHome = d.view === "catalog";
      renderHome();
    });
  });

  global.ReaderLocal = {
    hashFor: hashFor,
    pickFile: pickFile,
    importFiles: importFiles,
    list: listMeta,
    get: getFile,
    remove: deleteFile,
    render: render,
    onChange: function (fn) { if (typeof fn === "function") listeners.push(fn); }
  };
})(window);
