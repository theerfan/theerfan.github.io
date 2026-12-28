/* Gemini shared reports and conversations in Reader style.
   Routes:
     #/~gemini/<shareId>[#anchor]      canonical gemini.google.com/share/<id>
     #/~gemini/~s/<code[#anchor]>      short share.gemini.google/<code> (resolves & redirects)
     #/~gemini/~g/<code[#anchor]>      short g.co/gemini/share/<code> (resolves & redirects)

   Any share.gemini.google/<code...>, gemini.google.com/share/<id>, or
   g.co/gemini/share/<code...> address pasted into the jump bar or linked from a
   document opens here.

   Content comes from Gemini's public shared-conversation RPC (batchexecute
   rpcids=ujx1Bf): Deep Research / Canvas reports carry clean Markdown, numbered
   source citations, and embedded visual figures (images + interactive HTML charts);
   regular shared conversations carry their turns.

   Fetching:
   - In the Android app (CapacitorHttp): resolves short links and calls
     batchexecute natively with full citations and interactive figures.
   - On the website: tries direct fetch (works when CORS is permitted), falls
     back to r.jina.ai to render the public share page into Markdown, and falls
     back to an inline "Paste copied report" box that saves locally for this URL.
   Parsed reports are cached locally in the browser's Cache API ("reader-gemini-v1")
   for fast reopens and offline reading. */
(function (global) {
  "use strict";
  const document = global.document;
  const NAME = "Gemini";
  const CACHE = "reader-gemini-v1";
  const SHORT_KEY = "reader-gemini-short-v1";
  const FRESH_MS = 60 * 60 * 1000;
  const TIMEOUT_MS = 25000;

  let frameSeq = 0;
  let themeSyncInstalled = false;
  let frameMsgInstalled = false;

  /* ---- URL parsing & canonical routes ------------------------------------ */

  function fragOf(url, anchor) {
    if (anchor) return anchor;
    const i = String(url || "").indexOf("#");
    if (i === -1) return "";
    const raw = String(url).slice(i + 1);
    try { return decodeURIComponent(raw); } catch (e) { return raw; }
  }

  function parseUrl(raw) {
    let s = String(raw || "").trim();
    if (!s || /\s/.test(s)) return null;
    if (!/^https?:\/\//i.test(s)) s = "https://" + s;
    let u;
    try { u = new URL(s); } catch (e) { return null; }
    if (!/^https?:$/.test(u.protocol)) return null;
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const parts = u.pathname.split("/").filter(Boolean);

    /* https://share.gemini.google/C6iYh1mYZxWg */
    if (host === "share.gemini.google" && parts.length === 1 && /^[a-zA-Z0-9_-]{4,64}$/.test(parts[0])) {
      return { kind: "short", code: parts[0] };
    }
    /* https://gemini.google.com/share/<id> or /u/0/share/<id> */
    if (host === "gemini.google.com") {
      let i = parts.indexOf("share");
      if (i !== -1 && parts[i + 1] && /^[a-zA-Z0-9_-]{6,80}$/.test(parts[i + 1])) {
        return { kind: "share", id: parts[i + 1] };
      }
    }
    /* https://g.co/gemini/share/<code_or_id> */
    if (host === "g.co" && parts[0] === "gemini" && parts[1] === "share" && parts[2] && /^[a-zA-Z0-9_-]{4,80}$/.test(parts[2])) {
      return { kind: "gco", code: parts[2] };
    }
    return null;
  }

  function hashFor(id, anchor) {
    return "#/~gemini/" + encodeURIComponent(id) + (anchor ? "#" + encodeURIComponent(anchor) : "");
  }

  function hashForShort(kind, code, anchor) {
    const tag = kind === "gco" ? "~g" : "~s";
    return "#/~gemini/" + tag + "/" + encodeURIComponent(code) + (anchor ? "#" + encodeURIComponent(anchor) : "");
  }

  function hashForRoute(route, anchor) {
    if (!route) return "";
    const a = anchor !== undefined ? anchor : route.anchor || "";
    if (route.id) return hashFor(route.id, a);
    if (route.code) return hashForShort(route.kind === "gco" ? "gco" : "short", route.code, a);
    return "";
  }

  function hashForUrl(url, anchor) {
    const info = parseUrl(url);
    if (!info) return null;
    const frag = fragOf(url, anchor);
    if (info.kind === "share") return hashFor(info.id, frag);
    return hashForShort(info.kind, info.code, frag);
  }

  function routeFromParts(parts, anchor) {
    const a = anchor || "";
    if (!parts || !parts.length) return null;
    if ((parts[0] === "~s" || parts[0] === "~g") && parts[1]) {
      return { view: "gemini", kind: parts[0] === "~g" ? "gco" : "short", code: parts[1], anchor: a };
    }
    if (/^[a-zA-Z0-9_-]{6,80}$/.test(parts[0])) {
      return { view: "gemini", kind: "share", id: parts[0], anchor: a };
    }
    return null;
  }

  function routeForUrl(url, anchor) {
    const info = parseUrl(url);
    if (!info) return null;
    const frag = fragOf(url, anchor);
    if (info.kind === "share") return { view: "gemini", kind: "share", id: info.id, anchor: frag };
    return { view: "gemini", kind: info.kind, code: info.code, anchor: frag };
  }

  function shareUrl(route) {
    if (!route) return "https://gemini.google.com/";
    if (route.id) return "https://gemini.google.com/share/" + encodeURIComponent(route.id);
    if (route.kind === "gco" && route.code) return "https://g.co/gemini/share/" + encodeURIComponent(route.code);
    if (route.code) return "https://share.gemini.google/" + encodeURIComponent(route.code);
    return "https://gemini.google.com/";
  }

  function cacheKeyFor(route) {
    if (route.id) return "id:" + route.id;
    return (route.kind === "gco" ? "g:" : "s:") + (route.code || "");
  }

  /* ---- Short-code -> canonical share ID cache ---------------------------- */

  function readShortMap() {
    try {
      const v = JSON.parse(global.localStorage.getItem(SHORT_KEY) || "{}");
      return v && typeof v === "object" ? v : {};
    } catch (e) {
      return {};
    }
  }

  function getCachedShort(kind, code) {
    const k = (kind === "gco" ? "g:" : "s:") + code;
    const id = readShortMap()[k];
    return typeof id === "string" && /^[a-zA-Z0-9_-]{6,80}$/.test(id) ? id : "";
  }

  function setCachedShort(kind, code, id) {
    if (!code || !id) return;
    try {
      const map = readShortMap();
      map[(kind === "gco" ? "g:" : "s:") + code] = id;
      const keys = Object.keys(map);
      if (keys.length > 200) keys.slice(0, keys.length - 200).forEach(function (k) { delete map[k]; });
      global.localStorage.setItem(SHORT_KEY, JSON.stringify(map));
    } catch (e) { /* ignore */ }
  }

  /* ---- Cache API (parsed reports, offline-friendly) ---------------------- */

  function cacheUrl(key) {
    return "https://gemini.reader.cache/" + encodeURIComponent(key);
  }

  async function readCache(key) {
    if (!global.caches) return null;
    try {
      const c = await global.caches.open(CACHE);
      const res = await c.match(cacheUrl(key));
      if (!res) return null;
      const obj = await res.json();
      return obj && typeof obj === "object" && obj.report ? obj : null;
    } catch (e) {
      return null;
    }
  }

  async function writeCache(key, report, manual) {
    if (!global.caches || !report) return;
    try {
      const c = await global.caches.open(CACHE);
      const body = JSON.stringify({ report: report, savedAt: Date.now(), manual: !!manual });
      await c.put(cacheUrl(key), new Response(body, { headers: { "Content-Type": "application/json; charset=utf-8" } }));
    } catch (e) { /* ignore quota */ }
  }

  /* ---- HTTP helpers (CapacitorHttp native + browser fetch) --------------- */

  function httpPlugin() {
    const t = global.__readerNativeTest;
    if (t) return t.CapacitorHttp || null;
    const C = global.Capacitor;
    if (C && C.Plugins && C.Plugins.CapacitorHttp && C.Plugins.CapacitorHttp.request) return C.Plugins.CapacitorHttp;
    try {
      if (C && C.registerPlugin) {
        const p = C.registerPlugin("CapacitorHttp");
        if (p && p.request) return p;
      }
    } catch (e) { /* none */ }
    return null;
  }

  function dataToText(data) {
    if (data == null) return "";
    if (typeof data === "string") return data;
    if (typeof data === "object" && data.byteLength !== undefined) {
      return new TextDecoder("utf-8").decode(new Uint8Array(data));
    }
    try { return JSON.stringify(data); } catch (e) { return String(data); }
  }

  async function timedFetch(url, init) {
    const ctrl = global.AbortController ? new AbortController() : null;
    const timer = ctrl ? setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS) : 0;
    try {
      return await global.fetch(url, Object.assign({ credentials: "omit" }, init || {}, ctrl ? { signal: ctrl.signal } : {}));
    } finally {
      clearTimeout(timer);
    }
  }

  function extractShareIdFromText(urlStr, bodyText) {
    const mUrl = String(urlStr || "").match(/gemini\.google\.com\/(?:u\/\d+\/)?share\/([a-zA-Z0-9_-]{6,80})/i);
    if (mUrl) return mUrl[1];
    const mBody = String(bodyText || "").match(/gemini\.google\.com\/(?:u\/\d+\/)?share\/([a-zA-Z0-9_-]{6,80})/i);
    return mBody ? mBody[1] : "";
  }

  async function resolveShort(kind, code) {
    const cached = getCachedShort(kind, code);
    if (cached) return cached;
    const target = kind === "gco"
      ? "https://g.co/gemini/share/" + encodeURIComponent(code)
      : "https://share.gemini.google/" + encodeURIComponent(code);

    const http = httpPlugin();
    if (http) {
      const res = await http.request({
        url: target,
        method: "GET",
        connectTimeout: TIMEOUT_MS,
        readTimeout: TIMEOUT_MS,
        headers: {
          "Accept": "text/html,application/xhtml+xml,*/*;q=0.8",
          "User-Agent": "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
        },
        responseType: "text"
      });
      const id = extractShareIdFromText(res && res.url, dataToText(res && res.data));
      if (id) {
        setCachedShort(kind, code, id);
        return id;
      }
      throw new Error("Couldn\u2019t resolve this Gemini short link (status " + ((res && res.status) || "?") + ").");
    }

    /* Website: try direct fetch (succeeds if browser/extension permits CORS). */
    const res = await timedFetch(target, { method: "GET", redirect: "follow" });
    const text = await res.text();
    const id = extractShareIdFromText(res.url, text);
    if (id) {
      setCachedShort(kind, code, id);
      return id;
    }
    throw new Error("Couldn\u2019t resolve this Gemini short link.");
  }

  async function fetchRpcRaw(shareId) {
    const rpcUrl = "https://gemini.google.com/_/BardChatUi/data/batchexecute?rpcids=ujx1Bf";
    const reqArr = [[["ujx1Bf", JSON.stringify([null, shareId, [4]]), null, "generic"]]];
    const body = "f.req=" + encodeURIComponent(JSON.stringify(reqArr)) + "&";

    const http = httpPlugin();
    if (http) {
      const res = await http.request({
        url: rpcUrl,
        method: "POST",
        connectTimeout: TIMEOUT_MS,
        readTimeout: TIMEOUT_MS,
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
          "Accept": "*/*",
          "Origin": "https://gemini.google.com",
          "Referer": "https://gemini.google.com/share/" + encodeURIComponent(shareId)
        },
        data: body,
        responseType: "text"
      });
      const status = Number(res && res.status) || 0;
      const text = dataToText(res && res.data);
      if (status >= 400 || !text) {
        throw new Error("Gemini answered HTTP " + (status || "?") + " for this shared report.");
      }
      return text;
    }

    const res = await timedFetch(rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: body
    });
    if (!res.ok) throw new Error("Gemini answered HTTP " + res.status + " for this shared report.");
    return await res.text();
  }

  /* Fallback for static website visitors: r.jina.ai renders JS pages and sends CORS headers. */
  async function fetchViaJina(url) {
    const res = await timedFetch("https://r.jina.ai/" + url, {
      method: "GET",
      headers: { "Accept": "text/plain" }
    });
    if (!res.ok) throw new Error("Reader relay answered HTTP " + res.status + ".");
    const text = await res.text();
    if (!text || text.length < 120 || /"AuthenticationRequiredError"|"error":/i.test(text.slice(0, 300))) {
      throw new Error("Relay didn\u2019t return report content.");
    }
    return text;
  }

  /* ---- Parsing Gemini's ujx1Bf RPC response ------------------------------ */

  function unwrapBatchExecute(rawText) {
    const lines = String(rawText || "").split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line.startsWith("[[")) continue;
      let outer;
      try { outer = JSON.parse(line); } catch (e) { continue; }
      if (!Array.isArray(outer)) continue;
      for (let j = 0; j < outer.length; j++) {
        const item = outer[j];
        if (Array.isArray(item) && item[0] === "wrb.fr" && item[1] === "ujx1Bf" && typeof item[2] === "string") {
          try { return JSON.parse(item[2]); } catch (e) { /* keep looking */ }
        }
      }
    }
    return null;
  }

  function extractCitations(metaArr) {
    const map = {};
    if (!Array.isArray(metaArr)) return map;
    for (let i = 0; i < metaArr.length; i++) {
      const obj = metaArr[i];
      if (!obj || typeof obj !== "object") continue;
      const entries = obj["44"];
      if (!Array.isArray(entries)) continue;
      for (let j = 0; j < entries.length; j++) {
        const e = entries[j];
        const sources = Array.isArray(e) && Array.isArray(e[1]) ? e[1] : [];
        for (let k = 0; k < sources.length; k++) {
          const s = sources[k];
          if (!Array.isArray(s) || !Array.isArray(s[3])) continue;
          const info = s[3][0];
          const num = Number(s[3][1]);
          if (!(num >= 1) || !Array.isArray(info)) continue;
          const url = typeof info[1] === "string" ? info[1].trim() : "";
          if (!url || !/^https?:\/\//i.test(url)) continue;
          const title = typeof info[2] === "string" ? info[2].trim() : "";
          const highlightUrl = typeof info[5] === "string" && /^https?:\/\//i.test(info[5]) ? info[5].trim() : "";
          if (!map[num]) {
            map[num] = { num: num, url: url, title: title, highlightUrl: highlightUrl || url };
          }
        }
      }
    }
    return map;
  }

  function extractImgFromVeHtml(html) {
    const m = String(html || "").match(/<img[^>]+src=["']([^"']+)["']/i);
    return m && /^https?:\/\//i.test(m[1]) ? m[1] : "";
  }

  function extractVisuals(metaArr) {
    const map = {};
    if (!Array.isArray(metaArr)) return map;
    for (let i = 0; i < metaArr.length; i++) {
      const obj = metaArr[i];
      if (!obj || typeof obj !== "object") continue;
      const entries = obj["69"];
      if (!Array.isArray(entries)) continue;
      for (let j = 0; j < entries.length; j++) {
        const ve = entries[j];
        if (!Array.isArray(ve) || !Array.isArray(ve[0])) continue;
        const meta = ve[0];
        const placeholder = typeof meta[0] === "string" ? meta[0].trim() : "";
        const mIdx = placeholder.match(/visual_element_(\d+)/);
        if (!mIdx) continue;
        const idx = mIdx[1];
        const title = typeof meta[2] === "string" ? meta[2].trim() : "";
        const caption = typeof meta[3] === "string" ? meta[3].trim() : "";
        const kind = typeof meta[4] === "string" ? meta[4].toUpperCase() : "CODE";
        const html = typeof ve[1] === "string" ? ve[1] : "";
        const imgSrc = kind === "IMAGE" ? extractImgFromVeHtml(html) : "";
        map[idx] = {
          index: idx,
          placeholder: placeholder,
          kind: imgSrc ? "IMAGE" : "CODE",
          title: title,
          caption: caption,
          imgSrc: imgSrc,
          html: html
        };
      }
    }
    return map;
  }

  function stripFirstH1(md) {
    const lines = String(md || "").replace(/^\uFEFF/, "").split(/\r?\n/);
    let i = 0;
    while (i < lines.length && !lines[i].trim()) i++;
    const m = i < lines.length ? lines[i].match(/^#\s+(.+?)\s*#*\s*$/) : null;
    if (!m) return { heading: "", body: md };
    const rest = lines.slice(i + 1).join("\n").replace(/^\s+/, "");
    return { heading: m[1].trim(), body: rest };
  }

  function cleanCandidateText(text) {
    return String(text || "")
      .replace(/https?:\/\/googleusercontent\.com\/immersive_entry_chip\/\d+/g, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function parseRpcPayload(rawText, fallbackId) {
    const data = unwrapBatchExecute(rawText);
    if (!data || !Array.isArray(data[0]) || !Array.isArray(data[0][1])) {
      const err = new Error("This Gemini shared report isn\u2019t available (it may have been deleted or set to private).");
      err.final = true;
      throw err;
    }
    const root = data[0];
    const turns = root[1] || [];
    const meta = Array.isArray(root[2]) ? root[2] : [];
    const shareTitle = typeof meta[1] === "string" ? meta[1].trim() : "";
    const shareId = (typeof root[3] === "string" && root[3].trim()) || fallbackId || "";

    let timestamp = 0;
    const immersives = [];
    const chatTurns = [];

    for (let i = 0; i < turns.length; i++) {
      const t = turns[i];
      if (!Array.isArray(t)) continue;
      if (!timestamp && Array.isArray(t[4]) && Number(t[4][0]) > 1000000000) {
        timestamp = Number(t[4][0]) * 1000;
      }
      const prompt = Array.isArray(t[2]) && Array.isArray(t[2][0])
        ? t[2][0].filter(function (x) { return typeof x === "string"; }).join("\n\n").trim()
        : "";
      const cand = Array.isArray(t[3]) && Array.isArray(t[3][0]) && Array.isArray(t[3][0][0]) ? t[3][0][0] : null;
      if (!cand) continue;

      const candText = Array.isArray(cand[1])
        ? cleanCandidateText(cand[1].filter(function (x) { return typeof x === "string"; }).join("\n\n"))
        : "";

      let foundImmersive = false;
      if (Array.isArray(cand[30])) {
        for (let j = 0; j < cand[30].length; j++) {
          const im = cand[30][j];
          if (!Array.isArray(im) || typeof im[4] !== "string" || !im[4].trim()) continue;
          foundImmersive = true;
          immersives.push({
            id: typeof im[0] === "string" ? im[0] : "",
            title: typeof im[2] === "string" ? im[2].trim() : "",
            markdown: im[4],
            citations: extractCitations(im[5]),
            visuals: extractVisuals(im[5])
          });
        }
      }
      if (!foundImmersive && (prompt || candText)) {
        chatTurns.push({ prompt: prompt, markdown: candText });
      }
    }

    if (immersives.length) {
      const main = immersives[0];
      const split = stripFirstH1(main.markdown);
      const title = split.heading || main.title || shareTitle || "Gemini Report";
      let bodyMd = split.body;
      /* Merge any additional immersive docs if a share has more than one. */
      const citations = Object.assign({}, main.citations);
      const visuals = Object.assign({}, main.visuals);
      for (let i = 1; i < immersives.length; i++) {
        bodyMd += "\n\n---\n\n" + immersives[i].markdown;
        Object.assign(citations, immersives[i].citations);
        Object.assign(visuals, immersives[i].visuals);
      }
      return {
        kind: "report",
        id: shareId,
        title: title,
        subtitle: shareTitle && shareTitle !== title ? shareTitle : "",
        url: shareId ? "https://gemini.google.com/share/" + encodeURIComponent(shareId) : "",
        timestamp: timestamp,
        markdown: bodyMd,
        citations: citations,
        visuals: visuals,
        followups: chatTurns
      };
    }

    if (!chatTurns.length) {
      const err = new Error("This Gemini share didn\u2019t contain any readable text.");
      err.final = true;
      throw err;
    }

    const fallbackTitle = shareTitle || (chatTurns[0].prompt ? chatTurns[0].prompt.replace(/\s+/g, " ").slice(0, 90) : "Gemini Conversation");
    return {
      kind: "conversation",
      id: shareId,
      title: fallbackTitle,
      subtitle: "",
      url: shareId ? "https://gemini.google.com/share/" + encodeURIComponent(shareId) : "",
      timestamp: timestamp,
      markdown: "",
      citations: {},
      visuals: {},
      turns: chatTurns
    };
  }

  /* ---- Parsing Jina / user-pasted Markdown fallback ---------------------- */

  function parseJinaMarkdown(raw, url, fallbackId) {
    let text = String(raw || "").replace(/\r\n/g, "\n");
    let canonicalId = fallbackId || "";
    const srcMatch = text.match(/^URL Source:\s*(\S+)/m);
    if (srcMatch) {
      const id = extractShareIdFromText(srcMatch[1], "");
      if (id) canonicalId = id;
    }
    const marker = text.indexOf("Markdown Content:");
    if (marker !== -1) text = text.slice(marker + "Markdown Content:".length).trim();

    /* Trim Gemini's top nav boilerplate if Jina included it. */
    const h1Idx = text.search(/^#\s+\S/m);
    if (h1Idx > 0 && h1Idx < 2000) {
      text = text.slice(h1Idx);
    }
    text = text.replace(/\n+(?:Sign in|Try Gemini|Opens in a new window|Created with Gemini)[\s\S]{0,400}$/i, "").trim();
    if (text.length < 80 || /Sign in to continue/i.test(text.slice(0, 300))) {
      throw new Error("Couldn\u2019t extract the report text from Gemini.");
    }
    const split = stripFirstH1(text);
    const title = split.heading || "Gemini Report";
    return {
      kind: "report",
      id: canonicalId,
      title: title,
      subtitle: "",
      url: canonicalId ? "https://gemini.google.com/share/" + encodeURIComponent(canonicalId) : url,
      timestamp: 0,
      markdown: split.body,
      citations: {},
      visuals: {},
      followups: []
    };
  }

  function parsePastedMarkdown(raw, route) {
    const text = String(raw || "").replace(/\r\n/g, "\n").trim();
    if (!text) return null;
    const split = stripFirstH1(text);
    let title = split.heading;
    let body = split.body;
    if (!title) {
      const lines = text.split("\n");
      const first = (lines[0] || "").replace(/^[#*\s]+|[#*\s]+$/g, "").trim();
      if (first && first.length <= 140 && lines.length > 1 && !lines[1].trim()) {
        title = first;
        body = lines.slice(2).join("\n").trim();
      } else {
        title = "Gemini Report";
        body = text;
      }
    }
    return {
      kind: "report",
      id: route && route.id ? route.id : "",
      title: title,
      subtitle: "",
      url: shareUrl(route),
      timestamp: Date.now(),
      markdown: body,
      citations: {},
      visuals: {},
      followups: [],
      pasted: true
    };
  }

  /* ---- Public loading API ------------------------------------------------ */

  async function load(route) {
    const key = cacheKeyFor(route);
    const cached = await readCache(key);
    if (cached && (cached.manual || Date.now() - cached.savedAt < FRESH_MS)) {
      return { report: cached.report, from: cached.manual ? "saved" : "cache", canonicalId: cached.report.id || route.id || "" };
    }

    let shareId = route.id || "";
    const origUrl = shareUrl(route);

    /* Step 1: resolve short link (share.gemini.google/XXX or g.co/gemini/share/XXX) */
    if (!shareId && route.code) {
      try {
        shareId = await resolveShort(route.kind, route.code);
      } catch (shortErr) {
        /* On the website, CORS blocks share.gemini.google directly; try Jina on the short URL. */
        if (!httpPlugin()) {
          try {
            const jinaText = await fetchViaJina(origUrl);
            const report = parseJinaMarkdown(jinaText, origUrl, "");
            if (report.id) setCachedShort(route.kind, route.code, report.id);
            await writeCache(report.id ? "id:" + report.id : key, report, false);
            return { report: report, from: "relay", canonicalId: report.id || "" };
          } catch (jinaErr) {
            if (cached) return { report: cached.report, from: "stale", canonicalId: cached.report.id || "" };
            const err = new Error(
              "Gemini blocks static websites from reading shared links directly (CORS). " +
              "Open this link in the Reader Android app for full reports with citations and figures, " +
              "or copy the report from Gemini and paste it below."
            );
            err.geminiPasteable = true;
            throw err;
          }
        }
        if (cached) return { report: cached.report, from: "stale", canonicalId: cached.report.id || "" };
        throw shortErr;
      }
    }

    /* Check canonical ID cache if we just resolved a short link. */
    if (shareId && key !== "id:" + shareId) {
      const idCached = await readCache("id:" + shareId);
      if (idCached && (idCached.manual || Date.now() - idCached.savedAt < FRESH_MS)) {
        return { report: idCached.report, from: idCached.manual ? "saved" : "cache", canonicalId: shareId };
      }
    }

    /* Step 2: fetch full structured report via batchexecute ujx1Bf */
    try {
      const rawRpc = await fetchRpcRaw(shareId);
      const report = parseRpcPayload(rawRpc, shareId);
      await writeCache("id:" + (report.id || shareId), report, false);
      return { report: report, from: "live", canonicalId: report.id || shareId };
    } catch (rpcErr) {
      if (rpcErr && rpcErr.final) throw rpcErr;
      if (!httpPlugin()) {
        try {
          const jinaText = await fetchViaJina("https://gemini.google.com/share/" + encodeURIComponent(shareId));
          const report = parseJinaMarkdown(jinaText, origUrl, shareId);
          await writeCache("id:" + (report.id || shareId), report, false);
          return { report: report, from: "relay", canonicalId: report.id || shareId };
        } catch (jinaErr) {
          if (cached) return { report: cached.report, from: "stale", canonicalId: cached.report.id || shareId };
          const err = new Error(
            "Gemini blocks static websites from reading shared links directly (CORS). " +
            "Open this link in the Reader Android app for full reports with citations and figures, " +
            "or copy the report from Gemini and paste it below."
          );
          err.geminiPasteable = true;
          throw err;
        }
      }
      if (cached) return { report: cached.report, from: "stale", canonicalId: cached.report.id || shareId };
      throw rpcErr;
    }
  }

  async function savePasted(route, rawText) {
    const report = parsePastedMarkdown(rawText, route);
    if (!report) return null;
    await writeCache(cacheKeyFor(route), report, true);
    return report;
  }

  /* ---- Rendering to Reader DOM ------------------------------------------- */

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function hostOf(url) {
    try { return new URL(url).hostname.replace(/^www\./, ""); } catch (e) { return ""; }
  }

  function formatDate(ms) {
    if (!ms) return "";
    try {
      return new Date(ms).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
    } catch (e) {
      return "";
    }
  }

  function isDarkTheme() {
    const t = document.documentElement.getAttribute("data-theme") || "";
    return t === "dark" || t === "black";
  }

  function ensureFrameBridge() {
    if (!frameMsgInstalled) {
      frameMsgInstalled = true;
      global.addEventListener("message", function (ev) {
        const d = ev.data;
        if (!d || typeof d !== "object" || !d.gmFrameId || !(Number(d.height) > 40)) return;
        const ifr = document.querySelector('iframe.gm-frame[data-gm-frame="' + d.gmFrameId + '"]');
        if (ifr) ifr.style.height = Math.min(2600, Math.ceil(Number(d.height)) + 16) + "px";
      });
    }
    if (!themeSyncInstalled && global.MutationObserver) {
      themeSyncInstalled = true;
      const obs = new MutationObserver(function () {
        const theme = isDarkTheme() ? "dark" : "light";
        document.querySelectorAll("iframe.gm-frame").forEach(function (ifr) {
          try { ifr.contentWindow.postMessage({ theme: theme }, "*"); } catch (e) { /* ignore */ }
        });
      });
      obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    }
  }

  function prepareVisualSrcdoc(rawHtml, frameId) {
    const theme = isDarkTheme() ? "dark" : "light";
    let html = String(rawHtml || "");
    /* Set initial data-theme on <html> so there is no light flash in dark mode. */
    if (/<html\b[^>]*>/i.test(html)) {
      html = html.replace(/<html\b([^>]*)>/i, function (_, attrs) {
        const clean = attrs.replace(/\sdata-theme=["'][^"']*["']/i, "");
        return '<html' + clean + ' data-theme="' + theme + '">';
      });
    }
    const helper =
      "<style>html,body{overflow-x:hidden;padding:12px 14px!important;box-sizing:border-box;}</style>" +
      "<script>(function(){" +
        "var id=" + JSON.stringify(frameId) + ";" +
        "function send(){var h=Math.max(document.body?document.body.scrollHeight:0,document.documentElement?document.documentElement.scrollHeight:0);" +
        "if(h>40)parent.postMessage({gmFrameId:id,height:h},'*');}" +
        "window.addEventListener('load',function(){send();setTimeout(send,300);setTimeout(send,1000);});" +
        "if(window.ResizeObserver&&document.body){new ResizeObserver(send).observe(document.body);}" +
        "setTimeout(send,80);" +
      "})();</script>";
    if (/<\/body>/i.test(html)) return html.replace(/<\/body>/i, helper + "</body>");
    return html + helper;
  }

  async function renderMarkdownBlock(md, citations, visuals, ctx) {
    const citeTokens = [];
    const veTokens = [];

    let processed = String(md || "");

    /* Replace visual element placeholders with tokens before marked parses them. */
    processed = processed.replace(/https?:\/\/googleusercontent\.com\/visual_element_(\d+)/g, function (_, idx) {
      const i = veTokens.length;
      veTokens.push(idx);
      return "\n\n%%GM_VE_" + i + "%%\n\n";
    });

    /* Replace [cite: 1, 2, 3] with tokens before marked parses them. */
    processed = processed.replace(/\s*\[cite:\s*([0-9,\s]+)\]/g, function (full, listStr) {
      const nums = (listStr.match(/\d+/g) || []).map(Number).filter(function (n) { return n >= 1; });
      if (!nums.length) return "";
      const i = citeTokens.length;
      citeTokens.push(nums);
      return "%%GM_CITE_" + i + "%%";
    });

    const wrap = await global.ReaderMarkdown.render(processed, ctx);

    /* Replace citation tokens inside text nodes with safe superscript links. */
    if (citeTokens.length) {
      const walker = document.createTreeWalker(wrap, NodeFilter.SHOW_TEXT, null);
      const nodes = [];
      let n;
      while ((n = walker.nextNode())) {
        if (n.nodeValue && n.nodeValue.indexOf("%%GM_CITE_") !== -1) nodes.push(n);
      }
      nodes.forEach(function (textNode) {
        const parts = textNode.nodeValue.split(/(%%GM_CITE_\d+%%)/g);
        const frag = document.createDocumentFragment();
        parts.forEach(function (part) {
          const m = part.match(/^%%GM_CITE_(\d+)%%$/);
          if (!m) {
            if (part) frag.appendChild(document.createTextNode(part));
            return;
          }
          const nums = citeTokens[Number(m[1])] || [];
          const sup = document.createElement("sup");
          sup.className = "restyle-cite gm-cite";
          sup.appendChild(document.createTextNode("["));
          nums.forEach(function (num, idx) {
            if (idx) sup.appendChild(document.createTextNode(", "));
            const ref = citations && citations[num];
            if (ref) {
              const a = document.createElement("a");
              a.href = "#gm-ref-" + num;
              a.textContent = String(num);
              a.title = (ref.title ? ref.title + " — " : "") + hostOf(ref.url);
              a.addEventListener("click", function (ev) {
                if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.button === 1) return;
                ev.preventDefault();
                global.ReaderDoc.scrollToAnchor(wrap.parentElement || wrap, "gm-ref-" + num, true);
              });
              sup.appendChild(a);
            } else {
              sup.appendChild(document.createTextNode(String(num)));
            }
          });
          sup.appendChild(document.createTextNode("]"));
          frag.appendChild(sup);
        });
        textNode.parentNode.replaceChild(frag, textNode);
      });
    }

    /* Replace visual element tokens with native figures or themed auto-resizing charts. */
    if (veTokens.length) {
      ensureFrameBridge();
      wrap.querySelectorAll("p").forEach(function (p) {
        const m = (p.textContent || "").trim().match(/^%%GM_VE_(\d+)%%$/);
        if (!m) return;
        const veIdx = veTokens[Number(m[1])];
        const ve = visuals && visuals[veIdx];
        if (!ve) {
          p.remove();
          return;
        }
        const fig = document.createElement("figure");
        if (ve.kind === "IMAGE" && ve.imgSrc) {
          fig.className = "gm-figure gm-figure-img";
          if (ve.title) {
            const h = document.createElement("div");
            h.className = "gm-fig-title";
            h.textContent = ve.title;
            fig.appendChild(h);
          }
          const img = document.createElement("img");
          img.src = ve.imgSrc;
          img.alt = ve.title || "Gemini figure";
          img.loading = "lazy";
          fig.appendChild(img);
          if (ve.caption) {
            const cap = document.createElement("figcaption");
            cap.className = "gm-fig-cap";
            cap.innerHTML = global.DOMPurify.sanitize(ve.caption, { ALLOWED_TAGS: ["b", "strong", "i", "em", "code", "sup", "sub", "br"] });
            fig.appendChild(cap);
          }
        } else if (ve.html) {
          fig.className = "gm-figure gm-figure-embed";
          const fid = "gmf_" + (++frameSeq);
          const ifr = document.createElement("iframe");
          ifr.className = "gm-frame";
          ifr.setAttribute("data-gm-frame", fid);
          ifr.setAttribute("sandbox", "allow-scripts");
          ifr.setAttribute("loading", "lazy");
          ifr.setAttribute("title", ve.title || "Interactive chart");
          ifr.srcdoc = prepareVisualSrcdoc(ve.html, fid);
          fig.appendChild(ifr);
        } else {
          p.remove();
          return;
        }
        p.replaceWith(fig);
      });
    }

    return wrap;
  }

  async function render(route) {
    const loaded = await load(route);
    const report = loaded.report;
    const origUrl = report.url || shareUrl(route);
    const ctx = { owner: "", repo: "", branch: "", path: origUrl, web: origUrl };

    const wrap = document.createElement("div");

    /* Header */
    const head = document.createElement("header");
    head.className = "restyle-head gm-head";
    const h1 = document.createElement("h1");
    h1.textContent = report.title || "Gemini Report";
    head.appendChild(h1);

    const citeNums = Object.keys(report.citations || {}).map(Number).filter(function (n) { return n >= 1; }).sort(function (a, b) { return a - b; });
    const visCount = Object.keys(report.visuals || {}).length;
    const metaParts = [
      report.kind === "conversation" ? "Gemini \u00b7 Shared conversation" : "Gemini \u00b7 Shared report",
      formatDate(report.timestamp),
      citeNums.length ? citeNums.length + " sources" : "",
      visCount ? visCount + (visCount === 1 ? " figure" : " figures") : "",
      report.pasted ? "Pasted copy" : ""
    ].filter(Boolean);

    const metaP = document.createElement("p");
    metaP.className = "gm-meta";
    metaP.textContent = metaParts.join(" \u00b7 ");
    head.appendChild(metaP);

    if (origUrl) {
      const srcP = document.createElement("p");
      srcP.className = "restyle-source gm-source";
      srcP.innerHTML = 'Original: <a href="' + esc(origUrl) + '" target="_blank" rel="noopener noreferrer">' + esc(origUrl.replace(/^https?:\/\//i, "")) + "</a>";
      head.appendChild(srcP);
    }
    wrap.appendChild(head);

    /* Main content */
    if (report.kind === "conversation") {
      const turns = report.turns || [];
      for (let i = 0; i < turns.length; i++) {
        const t = turns[i];
        if (t.prompt) {
          const q = document.createElement("div");
          q.className = "gm-prompt";
          q.innerHTML = '<span class="gm-prompt-label">Prompt</span><p></p>';
          q.querySelector("p").textContent = t.prompt;
          wrap.appendChild(q);
        }
        if (t.markdown) {
          const ans = await renderMarkdownBlock(t.markdown, report.citations, report.visuals, ctx);
          ans.className = "gm-answer";
          wrap.appendChild(ans);
        }
      }
    } else {
      const body = await renderMarkdownBlock(report.markdown, report.citations, report.visuals, ctx);
      body.className = "gm-body";
      wrap.appendChild(body);

      if (report.followups && report.followups.length) {
        const fu = document.createElement("section");
        fu.className = "gm-followups";
        const fh = document.createElement("h2");
        fh.id = "follow-up";
        fh.textContent = "Follow-up";
        fu.appendChild(fh);
        for (let i = 0; i < report.followups.length; i++) {
          const f = report.followups[i];
          if (f.prompt) {
            const q = document.createElement("div");
            q.className = "gm-prompt";
            q.innerHTML = '<span class="gm-prompt-label">Prompt</span><p></p>';
            q.querySelector("p").textContent = f.prompt;
            fu.appendChild(q);
          }
          if (f.markdown) {
            const ans = await renderMarkdownBlock(f.markdown, report.citations, report.visuals, ctx);
            ans.className = "gm-answer";
            fu.appendChild(ans);
          }
        }
        wrap.appendChild(fu);
      }
    }

    /* References list */
    if (citeNums.length) {
      const sec = document.createElement("section");
      sec.className = "restyle-references gm-refs";
      const rh = document.createElement("h2");
      rh.id = "references";
      rh.textContent = "References";
      sec.appendChild(rh);
      const ol = document.createElement("ol");
      ol.className = "gm-ref-list";
      citeNums.forEach(function (num) {
        const ref = report.citations[num];
        if (!ref) return;
        const li = document.createElement("li");
        li.id = "gm-ref-" + num;
        li.value = num;
        const a = document.createElement("a");
        a.href = ref.highlightUrl || ref.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = ref.title || ref.url;
        li.appendChild(a);
        const h = hostOf(ref.url);
        if (h && ref.title) {
          const sp = document.createElement("span");
          sp.className = "gm-ref-host";
          sp.textContent = " \u00b7 " + h;
          li.appendChild(sp);
        }
        ol.appendChild(li);
      });
      sec.appendChild(ol);
      wrap.appendChild(sec);
    }

    return {
      wrap: wrap,
      title: report.title || "Gemini Report",
      url: origUrl,
      from: loaded.from,
      canonicalId: loaded.canonicalId || report.id || ""
    };
  }

  /* Inline paste fallback UI (for static website when browser CORS blocks Gemini). */
  function pasteBox(route, onSaved) {
    const box = document.createElement("div");
    box.className = "gm-paste";
    box.innerHTML =
      '<p class="gm-paste-label">Or paste the copied report here to read and save it locally in this browser:</p>' +
      '<textarea class="gm-paste-input" rows="6" placeholder="In Gemini, click Copy (or Export Markdown) on the report and paste it here\u2026"></textarea>' +
      '<div class="gm-paste-actions"><button type="button" class="gm-paste-btn">Open in Reader</button></div>';
    const ta = box.querySelector("textarea");
    const btn = box.querySelector("button");
    btn.addEventListener("click", async function () {
      const val = (ta.value || "").trim();
      if (!val) {
        ta.focus();
        return;
      }
      btn.disabled = true;
      btn.textContent = "Opening\u2026";
      const saved = await savePasted(route, val);
      if (saved && onSaved) onSaved(saved);
    });
    return box;
  }

  global.ReaderGemini = {
    name: NAME,
    parseUrl: parseUrl,
    hashFor: hashFor,
    hashForShort: hashForShort,
    hashForRoute: hashForRoute,
    hashForUrl: hashForUrl,
    routeFromParts: routeFromParts,
    routeForUrl: routeForUrl,
    shareUrl: shareUrl,
    render: render,
    savePasted: savePasted,
    pasteBox: pasteBox,
    _parseRpcPayload: parseRpcPayload
  };
})(window);
