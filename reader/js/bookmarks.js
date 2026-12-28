/* Local bookmarks & recently read places (stored only in this browser).
   - Bookmark button in the top bar (next to Favorites), always available on
     both catalog and document views;
   - Save / update bookmarks at your exact reading spot (section + scroll
     position + optional note), and automatically track your latest read pages;
   - Clicking any bookmark or recent entry opens that document and restores the
     exact saved place (via js/resume.js);
   - Export / Import JSON tools let readers back up or load their stored places
     locally without any server or account.
   Driven by the "reader:view" event from js/app.js and save hooks from js/resume.js. */
(function (global) {
  "use strict";
  const doc = global.document;
  const BM_KEY = "reader-bookmarks-v1";
  const RECENT_KEY = "reader-recent-v1";
  const MAX_BM = 200;
  const MAX_RECENT = 50;
  const PANEL_LIMIT = 6;
  const HOME_LIMIT = 4;

  const els = {};
  const listeners = [];
  let current = null; /* { hash, title, source, view } of the open document */
  let isCatalogHome = false;
  let livePos = null; /* latest measured position of current page for the popover preview */
  let showAllBm = false;
  let showAllRecent = false;
  let toastTimer = 0;

  /* ---- Helpers ----------------------------------------------------------- */

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function norm(hash) {
    let h = String(hash || "");
    try { h = decodeURIComponent(h); } catch (e) { /* keep */ }
    return h.toLowerCase();
  }

  function pageHash(hash) {
    const h = String(hash || "").replace(/^#\/?/, "");
    const cut = h.indexOf("#");
    return "#/" + (cut === -1 ? h : h.slice(0, cut));
  }

  function validHash(h) {
    return typeof h === "string" && /^#\/./.test(h) && h.length < 2048;
  }

  function inferMeta(hash) {
    let h = pageHash(hash).replace(/^#\//, "");
    try { h = decodeURIComponent(h); } catch (e) { /* keep */ }
    const parts = h.split("/").filter(Boolean);
    if (!parts.length) return { title: "Document", source: "" };
    if (parts[0] === "~wiki") {
      return { title: (parts.slice(2).join("/") || parts[1] || "Article").replace(/_/g, " "), source: "Wikipedia" };
    }
    if (parts[0] === "~raypeat") {
      const name = (parts[parts.length - 1] || "Article").replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ");
      return { title: name, source: "Ray Peat" };
    }
    if (parts[0] === "~aaronson") {
      return { title: "Post " + (parts[2] || parts[1] || ""), source: "Shtetl-Optimized" };
    }
    if (parts[0] === "~gemini") {
      return { title: "Gemini Report", source: "Gemini" };
    }
    if (parts[0] === "~local") {
      return { title: "Local file", source: "This device" };
    }
    if (parts[0] === "~substack") {
      const slug = parts[3] || parts[2] || parts[1] || "Post";
      return { title: slug.replace(/-/g, " "), source: parts[1] || "Substack" };
    }
    if (parts[0] === "~web") {
      const u = parts.slice(1).join("/");
      let host = "";
      try { host = new URL(u).hostname.replace(/^www\./, ""); } catch (e) { /* ignore */ }
      return { title: host || u.slice(0, 60), source: host };
    }
    const file = (parts[parts.length - 1] || h).replace(/\.(md|markdown|html?|txt)$/i, "");
    const src = parts.length >= 2 ? parts[0] + "/" + parts[1] : "";
    return { title: file || h, source: src };
  }

  function clamp(n, lo, hi) {
    const x = Number(n);
    if (!isFinite(x)) return lo;
    return Math.max(lo, Math.min(hi, x));
  }

  function cleanPos(p) {
    if (!p || typeof p !== "object") return { a: "", s: "", r: 0, o: 0, f: 0, end: false };
    return {
      a: typeof p.a === "string" ? p.a.slice(0, 300) : "",
      s: typeof p.s === "string" ? p.s.replace(/\s+/g, " ").trim().slice(0, 160) : "",
      r: Math.round(clamp(p.r, 0, 1) * 10000) / 10000,
      o: Math.max(0, Math.round(Number(p.o) || 0)),
      f: Math.round(clamp(p.f, 0, 1) * 10000) / 10000,
      end: !!p.end
    };
  }

  function makeId() {
    return "bm_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  }

  function hrefOf(hash, pos) {
    const base = pageHash(hash);
    return pos && pos.a ? base + "#" + encodeURIComponent(pos.a) : base;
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
      const d = new Date(t);
      const sameYear = d.getFullYear() === new Date().getFullYear();
      return d.toLocaleDateString(undefined, sameYear
        ? { month: "short", day: "numeric" }
        : { month: "short", day: "numeric", year: "numeric" });
    } catch (e) {
      return "";
    }
  }

  function formatSpot(pos, isRecent) {
    if (!pos) return isRecent ? "Opened" : "Top";
    const parts = [];
    if (pos.s) parts.push("\u00a7 " + pos.s);
    if (pos.end) {
      parts.push(isRecent ? "Finished" : "End");
    } else if (pos.f >= 0.01) {
      parts.push(Math.round(pos.f * 100) + "%");
    } else if (!pos.s) {
      parts.push(isRecent ? "Opened" : "Top");
    }
    return parts.join(" \u00b7 ");
  }

  /* ---- Storage (100% browser localStorage) ------------------------------- */

  function sanitizeBookmark(raw) {
    if (!raw || typeof raw !== "object" || !validHash(raw.hash)) return null;
    const hash = pageHash(raw.hash);
    const inferred = inferMeta(hash);
    const updated = Number(raw.updated) || Number(raw.created) || Date.now();
    const created = Number(raw.created) || updated;
    return {
      id: typeof raw.id === "string" && raw.id.trim() ? raw.id.slice(0, 64) : makeId(),
      hash: hash,
      title: String(raw.title || "").trim().slice(0, 300) || inferred.title,
      source: String(raw.source || "").trim().slice(0, 200) || inferred.source,
      note: String(raw.note || "").replace(/\s+/g, " ").trim().slice(0, 160),
      pos: cleanPos(raw.pos),
      created: created,
      updated: updated
    };
  }

  function sanitizeRecent(raw) {
    if (!raw || typeof raw !== "object" || !validHash(raw.hash)) return null;
    const hash = pageHash(raw.hash);
    const inferred = inferMeta(hash);
    return {
      hash: hash,
      title: String(raw.title || "").trim().slice(0, 300) || inferred.title,
      source: String(raw.source || "").trim().slice(0, 200) || inferred.source,
      pos: cleanPos(raw.pos),
      updated: Number(raw.updated) || Date.now()
    };
  }

  function loadBookmarks() {
    let list;
    try {
      list = JSON.parse(global.localStorage.getItem(BM_KEY) || "[]");
    } catch (e) {
      list = [];
    }
    if (!Array.isArray(list)) return [];
    const out = [];
    for (let i = 0; i < list.length && out.length < MAX_BM; i++) {
      const item = sanitizeBookmark(list[i]);
      if (item) out.push(item);
    }
    out.sort(function (a, b) { return b.updated - a.updated; });
    return out;
  }

  function saveBookmarks(list) {
    const clean = list.slice(0, MAX_BM);
    clean.sort(function (a, b) { return b.updated - a.updated; });
    try {
      global.localStorage.setItem(BM_KEY, JSON.stringify(clean));
    } catch (e) {
      /* ignore quota */
    }
    changed();
  }

  function loadRecent() {
    let raw = null;
    try {
      raw = global.localStorage.getItem(RECENT_KEY);
    } catch (e) {
      raw = null;
    }
    /* One-time seed from existing reading positions (reader-resume-v1). */
    if (raw === null && global.ReaderResume && global.ReaderResume.allEntries) {
      const entries = global.ReaderResume.allEntries();
      const seeded = Object.keys(entries)
        .filter(validHash)
        .map(function (k) {
          const e = entries[k];
          const meta = inferMeta(k);
          return sanitizeRecent({
            hash: k,
            title: meta.title,
            source: meta.source,
            pos: e,
            updated: (e && e.t) || 0
          });
        })
        .filter(Boolean)
        .sort(function (a, b) { return b.updated - a.updated; })
        .slice(0, MAX_RECENT);
      if (seeded.length) {
        try { global.localStorage.setItem(RECENT_KEY, JSON.stringify(seeded)); } catch (e) { /* ignore */ }
      }
      return seeded;
    }
    let list;
    try {
      list = JSON.parse(raw || "[]");
    } catch (e) {
      list = [];
    }
    if (!Array.isArray(list)) return [];
    const out = [];
    for (let i = 0; i < list.length && out.length < MAX_RECENT; i++) {
      const item = sanitizeRecent(list[i]);
      if (item) out.push(item);
    }
    out.sort(function (a, b) { return b.updated - a.updated; });
    return out;
  }

  function saveRecent(list) {
    const clean = list.slice(0, MAX_RECENT);
    clean.sort(function (a, b) { return b.updated - a.updated; });
    try {
      global.localStorage.setItem(RECENT_KEY, JSON.stringify(clean));
    } catch (e) {
      /* ignore quota */
    }
    changed();
  }

  function findBookmarkIndex(list, hash) {
    const want = norm(hash);
    for (let i = 0; i < list.length; i++) if (norm(list[i].hash) === want) return i;
    return -1;
  }

  function findRecentIndex(list, hash) {
    const want = norm(hash);
    for (let i = 0; i < list.length; i++) if (norm(list[i].hash) === want) return i;
    return -1;
  }

  /* ---- Actions ----------------------------------------------------------- */

  function measureNow() {
    if (global.ReaderResume && global.ReaderResume.snapshotAsync) {
      return global.ReaderResume.snapshotAsync().then(cleanPos);
    }
    if (global.ReaderResume && global.ReaderResume.snapshot) {
      return Promise.resolve(cleanPos(global.ReaderResume.snapshot()));
    }
    return Promise.resolve(cleanPos(null));
  }

  function saveCurrentBookmark(asNew) {
    if (!current) return;
    const noteText = els.noteInput ? els.noteInput.value.replace(/\s+/g, " ").trim().slice(0, 160) : "";
    const snapPage = current;
    measureNow().then(function (pos) {
      const list = loadBookmarks();
      const now = Date.now();
      const idx = asNew ? -1 : findBookmarkIndex(list, snapPage.hash);
      if (idx !== -1) {
        const existing = list[idx];
        existing.title = snapPage.title || existing.title;
        existing.source = snapPage.source || existing.source;
        existing.pos = pos;
        if (noteText) existing.note = noteText;
        existing.updated = now;
        saveBookmarks(list);
        toast("Updated bookmark \u00b7 " + formatSpot(pos, false));
      } else {
        list.unshift({
          id: makeId(),
          hash: snapPage.hash,
          title: snapPage.title || inferMeta(snapPage.hash).title,
          source: snapPage.source || inferMeta(snapPage.hash).source,
          note: noteText,
          pos: pos,
          created: now,
          updated: now
        });
        saveBookmarks(list);
        toast("Saved bookmark \u00b7 " + formatSpot(pos, false));
      }
      if (els.noteInput) els.noteInput.value = "";
      livePos = pos;
      renderAll();
    });
  }

  function bookmarkRecentItem(hash) {
    const rec = loadRecent();
    const ri = findRecentIndex(rec, hash);
    if (ri === -1) return;
    const item = rec[ri];
    const list = loadBookmarks();
    const now = Date.now();
    const bi = findBookmarkIndex(list, item.hash);
    if (bi !== -1) {
      list[bi].pos = cleanPos(item.pos);
      list[bi].title = item.title || list[bi].title;
      list[bi].source = item.source || list[bi].source;
      list[bi].updated = now;
      saveBookmarks(list);
      toast("Updated bookmark for \u201c" + item.title + "\u201d");
    } else {
      list.unshift({
        id: makeId(),
        hash: item.hash,
        title: item.title,
        source: item.source,
        note: "",
        pos: cleanPos(item.pos),
        created: now,
        updated: now
      });
      saveBookmarks(list);
      toast("Bookmarked \u201c" + item.title + "\u201d");
    }
  }

  function removeBookmark(id, withUndo) {
    const list = loadBookmarks();
    const i = list.findIndex(function (b) { return b.id === id; });
    if (i === -1) return;
    const gone = list.splice(i, 1)[0];
    saveBookmarks(list);
    if (withUndo) {
      toast("Removed bookmark \u201c" + gone.title + "\u201d", function () {
        const again = loadBookmarks();
        if (again.some(function (b) { return b.id === gone.id; })) return;
        again.push(gone);
        saveBookmarks(again);
      });
    }
  }

  function removeRecent(hash, withUndo) {
    const list = loadRecent();
    const i = findRecentIndex(list, hash);
    if (i === -1) return;
    const gone = list.splice(i, 1)[0];
    saveRecent(list);
    if (withUndo) {
      toast("Removed from recent", function () {
        const again = loadRecent();
        if (findRecentIndex(again, gone.hash) !== -1) return;
        again.push(gone);
        saveRecent(again);
      });
    }
  }

  function clearRecent() {
    const prev = loadRecent();
    if (!prev.length) return;
    saveRecent([]);
    toast("Cleared recently read", function () {
      saveRecent(prev);
    });
  }

  function openPlace(hash, pos, label) {
    if (els.menu) els.menu.open = false;
    const targetHash = pageHash(hash);
    const p = cleanPos(pos);
    const samePage = current && norm(current.hash) === norm(targetHash) && norm(pageHash(global.location.hash)) === norm(targetHash);
    if (samePage) {
      if (global.ReaderResume && global.ReaderResume.jumpNow) {
        global.ReaderResume.jumpNow(p, label || "");
      }
      return;
    }
    if (global.ReaderResume && global.ReaderResume.setPending) {
      global.ReaderResume.setPending(targetHash, p, label || "");
    }
    if (norm(global.location.hash) === norm(targetHash)) {
      if (global.ReaderApp && global.ReaderApp.rerender) global.ReaderApp.rerender();
    } else {
      global.location.hash = targetHash;
    }
  }

  /* ---- Export / Import (local JSON tools) -------------------------------- */

  function exportJson() {
    const bms = loadBookmarks();
    const rec = loadRecent();
    if (!bms.length && !rec.length) {
      toast("No bookmarks or history to export yet");
      return;
    }
    const payload = {
      app: "reader",
      version: 1,
      exported: new Date().toISOString(),
      bookmarks: bms,
      recent: rec
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = doc.createElement("a");
    const day = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = "reader-bookmarks-" + day + ".json";
    (els.panel || doc.body).appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    toast("Exported " + bms.length + " bookmark" + (bms.length === 1 ? "" : "s"));
  }

  function importJsonFile(file) {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast("File is too large (max 2 MB)");
      return;
    }
    const reader = new FileReader();
    reader.onload = function () {
      let data;
      try {
        data = JSON.parse(String(reader.result || ""));
      } catch (e) {
        toast("Couldn\u2019t read that file (invalid JSON)");
        return;
      }
      let rawBms = [];
      let rawRec = [];
      if (Array.isArray(data)) {
        rawBms = data;
      } else if (data && typeof data === "object") {
        if (Array.isArray(data.bookmarks)) rawBms = data.bookmarks;
        if (Array.isArray(data.recent)) rawRec = data.recent;
      } else {
        toast("Not a Reader bookmarks file");
        return;
      }
      const existingBms = loadBookmarks();
      let bmAdded = 0;
      let bmUpdated = 0;
      rawBms.forEach(function (item) {
        const clean = sanitizeBookmark(item);
        if (!clean) return;
        const matchIdx = existingBms.findIndex(function (b) {
          if (b.id === clean.id) return true;
          return (
            norm(b.hash) === norm(clean.hash) &&
            b.pos.a === clean.pos.a &&
            Math.abs((b.pos.f || 0) - (clean.pos.f || 0)) < 0.015 &&
            b.note === clean.note
          );
        });
        if (matchIdx !== -1) {
          if (clean.updated > existingBms[matchIdx].updated) {
            existingBms[matchIdx] = clean;
            bmUpdated++;
          }
        } else {
          existingBms.push(clean);
          bmAdded++;
        }
      });

      const existingRec = loadRecent();
      let recAdded = 0;
      rawRec.forEach(function (item) {
        const clean = sanitizeRecent(item);
        if (!clean) return;
        const ri = findRecentIndex(existingRec, clean.hash);
        if (ri !== -1) {
          if (clean.updated >= existingRec[ri].updated) existingRec[ri] = clean;
        } else {
          existingRec.push(clean);
          recAdded++;
        }
      });

      if (!bmAdded && !bmUpdated && !recAdded) {
        toast("All places from that file are already loaded");
        return;
      }
      saveBookmarks(existingBms);
      saveRecent(existingRec);
      const parts = [];
      if (bmAdded) parts.push(bmAdded + " bookmark" + (bmAdded === 1 ? "" : "s"));
      if (bmUpdated) parts.push(bmUpdated + " updated");
      if (recAdded) parts.push(recAdded + " recent");
      toast("Loaded " + parts.join(", "));
    };
    reader.onerror = function () {
      toast("Couldn\u2019t read that file");
    };
    reader.readAsText(file);
  }

  /* ---- Toast ------------------------------------------------------------- */

  function toast(message, undo) {
    if (!els.toast) return;
    const other = doc.querySelector(".resume-toast");
    if (other) other.hidden = true;
    els.toast.innerHTML = '<span class="bm-toast-text"></span>';
    els.toast.firstChild.textContent = message;
    if (undo) {
      const b = doc.createElement("button");
      b.type = "button";
      b.textContent = "Undo";
      b.addEventListener("click", function () {
        hideToast();
        undo();
      });
      els.toast.appendChild(b);
    }
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, undo ? 5000 : 2400);
  }

  function hideToast() {
    if (!els.toast) return;
    els.toast.hidden = true;
  }

  /* ---- Rendering --------------------------------------------------------- */

  const ICON_X = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
  const ICON_BM = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.25h8a.75.75 0 0 1 .75.75v10.75L8 10.65l-4.75 3.1V3A.75.75 0 0 1 4 2.25z"/></svg>';

  function bookmarkItemHtml(b, isHere) {
    const meta = [b.source, formatSpot(b.pos, false), formatTime(b.updated)].filter(Boolean).join(" \u00b7 ");
    return (
      '<li class="bm-item" data-bm-id="' + esc(b.id) + '">' +
      '<a class="bm-link" href="' + esc(hrefOf(b.hash, b.pos)) + '" data-bm-open="' + esc(b.id) + '"' +
      (isHere ? ' aria-current="page"' : "") + ">" +
      '<span class="bm-title">' + esc(b.title) + "</span>" +
      (meta ? '<span class="bm-meta">' + esc(meta) + "</span>" : "") +
      (b.note ? '<span class="bm-note">\u201c' + esc(b.note) + "\u201d</span>" : "") +
      "</a>" +
      '<button type="button" class="bm-icon-action bm-del" data-bm-remove="' + esc(b.id) +
      '" aria-label="Remove bookmark ' + esc(b.title) + '" title="Remove bookmark">' + ICON_X + "</button>" +
      "</li>"
    );
  }

  function recentItemHtml(r, isHere, isBookmarked) {
    const meta = [r.source, formatSpot(r.pos, true), formatTime(r.updated)].filter(Boolean).join(" \u00b7 ");
    return (
      '<li class="bm-item" data-recent-hash="' + esc(r.hash) + '">' +
      '<a class="bm-link" href="' + esc(hrefOf(r.hash, r.pos)) + '" data-recent-open="' + esc(r.hash) + '"' +
      (isHere ? ' aria-current="page"' : "") + ">" +
      '<span class="bm-title">' + esc(r.title) + "</span>" +
      (meta ? '<span class="bm-meta">' + esc(meta) + "</span>" : "") +
      "</a>" +
      '<button type="button" class="bm-icon-action bm-pin' + (isBookmarked ? " is-saved" : "") +
      '" data-recent-bm="' + esc(r.hash) + '" aria-label="' +
      (isBookmarked ? "Update bookmark for " : "Bookmark ") + esc(r.title) + '" title="' +
      (isBookmarked ? "Update bookmark" : "Save as bookmark") + '">' + ICON_BM + "</button>" +
      '<button type="button" class="bm-icon-action bm-del" data-recent-remove="' + esc(r.hash) +
      '" aria-label="Remove ' + esc(r.title) + ' from recent" title="Remove from recent">' + ICON_X + "</button>" +
      "</li>"
    );
  }

  function renderCurrentBar(bms) {
    if (!els.curBox) return;
    if (!current) {
      els.curBox.hidden = true;
      return;
    }
    els.curBox.hidden = false;
    const spot = formatSpot(livePos, false);
    els.curSpot.textContent = "Here: " + spot;
    const hasBm = findBookmarkIndex(bms, current.hash) !== -1;
    els.saveBtn.textContent = hasBm ? "Update bookmark" : "Save bookmark here";
    els.addNewBtn.hidden = !hasBm;
  }

  function renderPanel(bms, rec) {
    const here = current ? norm(current.hash) : "";
    renderCurrentBar(bms);

    if (els.bmCount) els.bmCount.textContent = bms.length ? "(" + bms.length + ")" : "";
    if (els.bmList) {
      const shown = showAllBm ? bms : bms.slice(0, PANEL_LIMIT);
      els.bmList.innerHTML = shown.length
        ? shown.map(function (b) { return bookmarkItemHtml(b, norm(b.hash) === here); }).join("")
        : '<li class="bm-empty">No bookmarks yet. Open a page and save your spot.</li>';
      if (els.bmMore) {
        els.bmMore.hidden = bms.length <= PANEL_LIMIT;
        els.bmMore.textContent = showAllBm ? "Show fewer" : "Show all bookmarks (" + bms.length + ")";
      }
    }

    if (els.recentList) {
      const shownRec = showAllRecent ? rec : rec.slice(0, PANEL_LIMIT);
      const bmHashes = new Set(bms.map(function (b) { return norm(b.hash); }));
      els.recentList.innerHTML = shownRec.length
        ? shownRec.map(function (r) {
            return recentItemHtml(r, norm(r.hash) === here, bmHashes.has(norm(r.hash)));
          }).join("")
        : '<li class="bm-empty">Pages you read will appear here automatically.</li>';
      if (els.recentClear) els.recentClear.hidden = rec.length === 0;
      if (els.recentMore) {
        els.recentMore.hidden = rec.length <= PANEL_LIMIT;
        els.recentMore.textContent = showAllRecent ? "Show fewer" : "Show all recent (" + rec.length + ")";
      }
    }
  }

  function renderHome(bms, rec) {
    if (!els.home || !els.homeList) return;
    /* Build up to HOME_LIMIT cards: newest bookmarks first, then latest read items not already listed. */
    const cards = [];
    const seen = new Set();
    bms.forEach(function (b) {
      if (cards.length >= HOME_LIMIT) return;
      cards.push({ kind: "bookmark", item: b });
      seen.add(norm(b.hash));
    });
    rec.forEach(function (r) {
      if (cards.length >= HOME_LIMIT) return;
      if (seen.has(norm(r.hash))) return;
      cards.push({ kind: "recent", item: r });
      seen.add(norm(r.hash));
    });
    els.home.hidden = !isCatalogHome || cards.length === 0;
    if (!cards.length) {
      els.homeList.innerHTML = "";
      return;
    }
    els.homeList.innerHTML = cards.map(function (c) {
      const it = c.item;
      const isBm = c.kind === "bookmark";
      const badge = isBm ? '<span class="bm-badge bm-badge-saved">Bookmark</span>' : '<span class="bm-badge">Latest read</span>';
      const meta = [it.source, formatSpot(it.pos, !isBm), formatTime(it.updated)].filter(Boolean).join(" \u00b7 ");
      const attr = isBm
        ? 'data-bm-open="' + esc(it.id) + '"'
        : 'data-recent-open="' + esc(it.hash) + '"';
      return (
        '<li class="bm-card-item">' +
        '<a class="bm-card-link" href="' + esc(hrefOf(it.hash, it.pos)) + '" ' + attr + ">" +
        '<span class="bm-card-top">' + badge + '<span class="bm-card-time">' + esc(formatTime(it.updated)) + "</span></span>" +
        '<span class="bm-title">' + esc(it.title) + "</span>" +
        '<span class="bm-meta">' + esc([it.source, formatSpot(it.pos, !isBm)].filter(Boolean).join(" \u00b7 ")) + "</span>" +
        (isBm && it.note ? '<span class="bm-note">\u201c' + esc(it.note) + "\u201d</span>" : "") +
        "</a></li>"
      );
    }).join("");
  }

  function syncButton(bms) {
    if (!els.menu || !els.btn) return;
    const isHereBookmarked = !!(current && findBookmarkIndex(bms, current.hash) !== -1);
    els.menu.classList.toggle("is-bookmarked", isHereBookmarked);
    const label = bms.length
      ? "Bookmarks (" + bms.length + ")"
      : "Bookmarks & recent reading";
    els.btn.setAttribute("aria-label", label);
    els.btn.setAttribute("title", label);
  }

  function renderAll() {
    const bms = loadBookmarks();
    const rec = loadRecent();
    syncButton(bms);
    renderPanel(bms, rec);
    renderHome(bms, rec);
    listeners.forEach(function (fn) {
      try { fn(); } catch (e) { /* ignore */ }
    });
  }

  function changed() {
    renderAll();
  }

  /* ---- DOM Wiring -------------------------------------------------------- */

  function handleListClick(ev) {
    const delBm = ev.target.closest("[data-bm-remove]");
    if (delBm) {
      ev.preventDefault();
      ev.stopPropagation();
      removeBookmark(delBm.getAttribute("data-bm-remove"), true);
      return;
    }
    const delRec = ev.target.closest("[data-recent-remove]");
    if (delRec) {
      ev.preventDefault();
      ev.stopPropagation();
      removeRecent(delRec.getAttribute("data-recent-remove"), true);
      return;
    }
    const pinRec = ev.target.closest("[data-recent-bm]");
    if (pinRec) {
      ev.preventDefault();
      ev.stopPropagation();
      bookmarkRecentItem(pinRec.getAttribute("data-recent-bm"));
      return;
    }
    const openBm = ev.target.closest("[data-bm-open]");
    if (openBm && ev.button === 0 && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && !ev.altKey) {
      ev.preventDefault();
      const id = openBm.getAttribute("data-bm-open");
      const found = loadBookmarks().find(function (b) { return b.id === id; });
      if (found) openPlace(found.hash, found.pos, found.note || found.pos.s || "");
      return;
    }
    const openRec = ev.target.closest("[data-recent-open]");
    if (openRec && ev.button === 0 && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && !ev.altKey) {
      ev.preventDefault();
      const hash = openRec.getAttribute("data-recent-open");
      const rec = loadRecent();
      const ri = findRecentIndex(rec, hash);
      if (ri !== -1) openPlace(rec[ri].hash, rec[ri].pos, rec[ri].pos.s || "");
    }
  }

  function build() {
    els.menu = doc.getElementById("bookmarkMenu");
    els.btn = doc.getElementById("bmBtn");
    els.panel = doc.getElementById("bmPanel");

    if (els.panel) {
      els.panel.innerHTML =
        '<div class="bm-current" id="bmCurrent" hidden>' +
          '<p class="bm-current-spot" id="bmCurrentSpot">Here: Top</p>' +
          '<input type="text" class="bm-note-input" id="bmNoteInput" maxlength="160" placeholder="Optional note (e.g. re-read proof)\u2026" autocomplete="off">' +
          '<div class="bm-current-actions">' +
            '<button type="button" class="bm-primary" id="bmSaveBtn">Save bookmark here</button>' +
            '<button type="button" class="bm-secondary" id="bmAddNewBtn" hidden title="Save an additional bookmark on this page">+ Add</button>' +
          "</div>" +
        "</div>" +
        '<div class="bm-section">' +
          '<div class="bm-sec-head"><span class="text-prefs-label">Bookmarks <span id="bmCount"></span></span></div>' +
          '<ul class="bm-list" id="bmList"></ul>' +
          '<button type="button" class="bm-more-btn" id="bmMoreBtn" hidden></button>' +
        "</div>" +
        '<div class="bm-section">' +
          '<div class="bm-sec-head">' +
            '<span class="text-prefs-label">Recently read</span>' +
            '<button type="button" class="bm-text-btn" id="bmClearRecent" hidden>Clear</button>' +
          "</div>" +
          '<ul class="bm-list" id="bmRecentList"></ul>' +
          '<button type="button" class="bm-more-btn" id="bmRecentMoreBtn" hidden></button>' +
        "</div>" +
        '<div class="bm-footer">' +
          '<span class="bm-local-note">Stored in this browser</span>' +
          '<div class="bm-tools">' +
            '<button type="button" class="bm-text-btn" id="bmExportBtn" title="Download bookmarks as a local JSON file">Export</button>' +
            '<button type="button" class="bm-text-btn" id="bmImportBtn" title="Load bookmarks from a local JSON file">Import</button>' +
            '<input type="file" id="bmImportFile" accept=".json,application/json" hidden>' +
          "</div>" +
        "</div>";

      els.curBox = doc.getElementById("bmCurrent");
      els.curSpot = doc.getElementById("bmCurrentSpot");
      els.noteInput = doc.getElementById("bmNoteInput");
      els.saveBtn = doc.getElementById("bmSaveBtn");
      els.addNewBtn = doc.getElementById("bmAddNewBtn");
      els.bmCount = doc.getElementById("bmCount");
      els.bmList = doc.getElementById("bmList");
      els.bmMore = doc.getElementById("bmMoreBtn");
      els.recentList = doc.getElementById("bmRecentList");
      els.recentClear = doc.getElementById("bmClearRecent");
      els.recentMore = doc.getElementById("bmRecentMoreBtn");
      els.exportBtn = doc.getElementById("bmExportBtn");
      els.importBtn = doc.getElementById("bmImportBtn");
      els.importFile = doc.getElementById("bmImportFile");

      els.saveBtn.addEventListener("click", function () { saveCurrentBookmark(false); });
      els.addNewBtn.addEventListener("click", function () { saveCurrentBookmark(true); });
      els.noteInput.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter") {
          ev.preventDefault();
          saveCurrentBookmark(false);
        }
      });
      els.bmMore.addEventListener("click", function () {
        showAllBm = !showAllBm;
        renderAll();
      });
      els.recentMore.addEventListener("click", function () {
        showAllRecent = !showAllRecent;
        renderAll();
      });
      els.recentClear.addEventListener("click", clearRecent);
      els.exportBtn.addEventListener("click", exportJson);
      els.importBtn.addEventListener("click", function () {
        els.importFile.value = "";
        els.importFile.click();
      });
      els.importFile.addEventListener("change", function () {
        if (els.importFile.files && els.importFile.files[0]) {
          importJsonFile(els.importFile.files[0]);
        }
      });
      els.panel.addEventListener("click", handleListClick);

      /* Refresh live reading position & timestamps whenever the popover opens. */
      if (els.menu) {
        els.menu.addEventListener("toggle", function () {
          if (!els.menu.open) return;
          if (current) {
            measureNow().then(function (pos) {
              livePos = pos;
              renderAll();
            });
          } else {
            renderAll();
          }
        });
      }
    }

    /* Catalog home: "Continue reading" / Bookmarks strip (hidden when empty). */
    const view = doc.getElementById("catalogView");
    const anchor = view && (doc.getElementById("favoritesSection") || view.querySelector(".saved-heading"));
    if (view && anchor) {
      const sec = doc.createElement("section");
      sec.className = "bm-home";
      sec.id = "bookmarksHomeSection";
      sec.setAttribute("aria-labelledby", "bookmarksHomeHeading");
      sec.hidden = true;
      sec.innerHTML =
        '<h2 class="fav-heading" id="bookmarksHomeHeading">Continue reading</h2>' +
        '<ul class="bm-cards" id="bookmarksHomeList"></ul>';
      view.insertBefore(sec, anchor);
      els.home = sec;
      els.homeList = doc.getElementById("bookmarksHomeList");
      els.homeList.addEventListener("click", handleListClick);
    }

    const t = doc.createElement("div");
    t.className = "bm-toast";
    t.setAttribute("role", "status");
    t.setAttribute("aria-live", "polite");
    t.hidden = true;
    doc.body.appendChild(t);
    els.toast = t;
  }

  /* ---- Document lifecycle tracking --------------------------------------- */

  function isReadableDoc(d) {
    if (!d) return false;
    const r = d.route || {};
    if (doc.querySelector("#article .article-msg.error")) return false;
    return (
      d.view === "file" ||
      d.view === "wiki" ||
      d.view === "web" ||
      d.view === "gemini" ||
      d.view === "local" ||
      (d.view === "raypeat" && !!r.path) ||
      (d.view === "substack" && !!r.slug) ||
      (d.view === "aaronson" && !!r.id)
    );
  }

  function hashForView(d) {
    const r = d.route || {};
    if (d.view === "raypeat") return global.ReaderRayPeat.hashFor(r.path);
    if (d.view === "aaronson") return global.ReaderAaronson.hashFor(r.id);
    if (d.view === "gemini") return global.ReaderGemini.hashForRoute(r, "");
    if (d.view === "local") return global.ReaderLocal.hashFor(r.id);
    if (d.view === "substack") return global.ReaderSubstack.hashFor(r.host, r.slug);
    if (d.view === "wiki") return global.ReaderWiki.hashFor(r.lang, r.title);
    if (d.view === "web") return global.ReaderWeb.hashFor(r.url);
    return global.ReaderDoc.hashFor(r.owner, r.repo, r.path);
  }

  function recordVisit(info) {
    const rec = loadRecent();
    const now = Date.now();
    const idx = findRecentIndex(rec, info.hash);
    const savedResume = global.ReaderResume && global.ReaderResume.entry ? global.ReaderResume.entry(info.hash) : null;
    if (idx !== -1) {
      const existing = rec[idx];
      if (info.title) existing.title = info.title;
      if (info.source) existing.source = info.source;
      if (savedResume) existing.pos = cleanPos(savedResume);
      existing.updated = now;
    } else {
      rec.unshift({
        hash: info.hash,
        title: info.title || inferMeta(info.hash).title,
        source: info.source || inferMeta(info.hash).source,
        pos: cleanPos(savedResume),
        updated: now
      });
    }
    saveRecent(rec);

    /* Keep bookmark titles/sources fresh if the document title changed. */
    const bms = loadBookmarks();
    let dirty = false;
    const want = norm(info.hash);
    bms.forEach(function (b) {
      if (norm(b.hash) !== want) return;
      if (info.title && b.title !== info.title) { b.title = info.title; dirty = true; }
      if (info.source && b.source !== info.source) { b.source = info.source; dirty = true; }
    });
    if (dirty) saveBookmarks(bms);
  }

  function onView(ev) {
    const d = ev.detail || {};
    isCatalogHome = d.view === "catalog";
    livePos = null;
    if (isReadableDoc(d)) {
      const hash = pageHash(hashForView(d));
      current = {
        hash: hash,
        title: d.title || inferMeta(hash).title,
        source: d.source || inferMeta(hash).source,
        view: d.view
      };
      recordVisit(current);
    } else {
      current = null;
      renderAll();
    }
  }

  function onResumeSave(key, entry) {
    if (!current || norm(pageHash(key)) !== norm(current.hash)) return;
    livePos = cleanPos(entry);
    const rec = loadRecent();
    const idx = findRecentIndex(rec, current.hash);
    const now = Date.now();
    if (idx !== -1) {
      rec[idx].pos = cleanPos(entry);
      rec[idx].updated = now;
    } else {
      rec.unshift({
        hash: current.hash,
        title: current.title,
        source: current.source,
        pos: cleanPos(entry),
        updated: now
      });
    }
    saveRecent(rec);
  }

  doc.addEventListener("DOMContentLoaded", function () {
    build();
    renderAll();
    doc.addEventListener("reader:view", onView);
    if (global.ReaderResume && global.ReaderResume.onSave) {
      global.ReaderResume.onSave(onResumeSave);
    }
    global.addEventListener("storage", function (ev) {
      if (ev.key === BM_KEY || ev.key === RECENT_KEY) renderAll();
    });
  });

  global.ReaderBookmarks = {
    list: loadBookmarks,
    recent: loadRecent,
    saveHere: saveCurrentBookmark,
    remove: removeBookmark,
    open: openPlace,
    exportJson: exportJson,
    onChange: function (fn) { if (typeof fn === "function") listeners.push(fn); }
  };
})(window);
