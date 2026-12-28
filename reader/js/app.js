(function () {
  const els = {};
  const state = {
    catalog: { title: "Reader", repos: [] },
    route: { view: "catalog" },
    meta: null,
    files: [],
    truncated: false,
    sidebarOpen: false,
    scopedFolder: "",
    collapsed: new Set(),
    collapsedRepo: "",
    listActivePath: "",
    listFolder: "",
    renderedDoc: "",
    framed: false
  };

  function $(id) {
    return document.getElementById(id);
  }

  function bind() {
    els.catalog = $("catalogView");
    els.repo = $("repoView");
    els.repoList = $("repoList");
    els.fileList = $("fileList");
    els.article = $("article");
    els.crumb = $("crumb");
    els.status = $("status");
    els.githubLink = $("githubLink");
    els.sidebar = $("sidebar");
    els.menuBtn = $("menuBtn");
    els.backdrop = $("backdrop");
    els.truncated = $("truncatedNote");
    els.jumpForm = $("jumpForm");
    els.jumpInput = $("jumpInput");
    els.jumpError = $("jumpError");
    els.jumpFormBar = $("jumpFormBar");
    els.jumpInputBar = $("jumpInputBar");
    els.moreMenu = $("moreMenu");
    els.bookmarkMenu = $("bookmarkMenu");
    els.alignGroup = $("alignGroup");
    els.sidebarToggle = $("sidebarToggle");
    els.filesBtn = $("filesBtn");
    els.folderTools = $("folderTools");
    els.collapseAll = $("collapseAll");
    els.expandAll = $("expandAll");

    els.menuBtn.addEventListener("click", function () {
      setSidebar(!state.sidebarOpen);
    });
    els.backdrop.addEventListener("click", function () {
      setSidebar(false);
    });
    els.jumpForm.addEventListener("submit", onJump);
    els.jumpFormBar.addEventListener("submit", onJump);
    /* Top-bar popovers (⋯ menu, bookmarks): one open at a time;
       they close on a pick, an outside click or Escape. */
    var popovers = [els.moreMenu, els.bookmarkMenu].filter(Boolean);
    popovers.forEach(function (menu) {
      menu.addEventListener("toggle", function () {
        if (!menu.open) return;
        popovers.forEach(function (other) {
          if (other !== menu) other.open = false;
        });
      });
    });
    els.moreMenu.addEventListener("click", function (ev) {
      if (ev.target.closest(".more-panel a")) els.moreMenu.open = false;
    });
    document.addEventListener("click", function (ev) {
      popovers.forEach(function (menu) {
        if (menu.open && !menu.contains(ev.target)) menu.open = false;
      });
    });
    els.alignGroup.addEventListener("click", onAlignClick);
    document.addEventListener("click", function (ev) {
      var btn = ev.target.closest("[data-action='toggle-sidebar']");
      if (!btn) return;
      ev.preventDefault();
      ev.stopPropagation();
      toggleSidebarRail();
    });
    els.sidebar.addEventListener("click", function (ev) {
      if (!sidebarCollapsed()) return;
      if (ev.target.closest("[data-action='toggle-sidebar']")) return;
      toggleSidebarRail();
    });
    els.fileList.addEventListener("click", onFileListClick);
    if (els.collapseAll) {
      els.collapseAll.addEventListener("click", function (ev) {
        ev.preventDefault();
        collapseAllFolders();
      });
    }
    if (els.expandAll) {
      els.expandAll.addEventListener("click", function (ev) {
        ev.preventDefault();
        expandAllFolders();
      });
    }
    window.addEventListener("hashchange", onRoute);
    /* Render the current document again (js/restyle.js after a Page style change). */
    window.ReaderApp = {
      rerender: function () {
        state.renderedDoc = "";
        onRoute();
      }
    };
    window.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") {
        setSidebar(false);
        els.moreMenu.open = false;
        if (els.bookmarkMenu) els.bookmarkMenu.open = false;
        if (window.ReaderAppearance) window.ReaderAppearance.close();
      }
      if (ev.key === "/" && !isTypingIntoField(ev.target)) {
        ev.preventDefault();
        focusJump();
      }
    });
    syncAlignButtons();
    setSidebarRail(document.documentElement.getAttribute("data-sidebar") === "collapsed");
  }

  function isTypingIntoField(el) {
    if (!el) return false;
    var tag = (el.tagName || "").toLowerCase();
    return tag === "input" || tag === "textarea" || el.isContentEditable;
  }

  function focusJump() {
    var catalog = document.body.classList.contains("view-catalog");
    if (!catalog) els.moreMenu.open = true;
    var input = catalog ? els.jumpInput : els.jumpInputBar;
    if (input) input.focus();
  }

  function currentTheme() {
    return document.documentElement.getAttribute("data-theme") === "dark"
      ? "dark"
      : "light";
  }

  function currentAlign() {
    var align = document.documentElement.getAttribute("data-align");
    if (align === "left" || align === "right" || align === "center") return align;
    return "center";
  }

  function persist(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (e) {
      /* ignore quota / private mode */
    }
    try {
      sessionStorage.setItem(key, value);
    } catch (e) {
      /* ignore */
    }
    if (
      key === "reader-theme" ||
      key === "reader-align" ||
      key === "reader-warmth" ||
      key === "reader-font" ||
      key === "reader-text-size" ||
      key === "reader-text-width" ||
      key === "reader-sidebar"
    ) {
      try {
        document.cookie =
          key +
          "=" +
          encodeURIComponent(value) +
          "; Max-Age=31536000; Path=/; SameSite=Lax";
      } catch (e) {
        /* ignore */
      }
    }
  }

  function toggleTheme() {
    var next = currentTheme() === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    persist("reader-theme", next);
    syncThemeButton();
  }

  function currentWarmth() {
    var n = parseInt(document.documentElement.style.getPropertyValue("--warmth"), 10);
    return n >= 0 && n <= 100 ? n : 0;
  }

  /* Live while dragging; saved when the slider is released. */
  function setWarmth(value, save) {
    var n = Math.max(0, Math.min(100, parseInt(value, 10) || 0));
    document.documentElement.style.setProperty("--warmth", String(n));
    if (save) persist("reader-warmth", String(n));
    syncWarmButton();
  }

  function syncWarmButton() {
    var n = currentWarmth();
    els.warmRange.value = String(n);
    els.warmValue.textContent = n ? n + "%" : "Off";
    els.warmMenu.classList.toggle("is-warm", n > 0);
  }

  /* Reading font (data-font on <html>, css/doc.css) and text size (--text-scale,
     a multiple of the default size); prefs.js restores both before paint. */
  var FONTS = ["serif", "literata", "sans", "legible"];
  var TEXT_SIZES = [0.85, 0.92, 1, 1.08, 1.16, 1.25, 1.35, 1.5];

  function currentFont() {
    var font = document.documentElement.getAttribute("data-font");
    return FONTS.indexOf(font) > 0 ? font : "serif";
  }

  function setFont(font) {
    if (FONTS.indexOf(font) === -1) return;
    if (font === "serif") document.documentElement.removeAttribute("data-font");
    else document.documentElement.setAttribute("data-font", font);
    persist("reader-font", font);
    syncTextPrefs();
  }

  function currentTextSize() {
    var n = parseFloat(document.documentElement.style.getPropertyValue("--text-scale"));
    return n >= TEXT_SIZES[0] && n <= TEXT_SIZES[TEXT_SIZES.length - 1] ? n : 1;
  }

  function setTextSize(n) {
    if (n === 1) document.documentElement.style.removeProperty("--text-scale");
    else document.documentElement.style.setProperty("--text-scale", String(n));
    persist("reader-text-size", String(n));
    syncTextPrefs();
  }

  /* Step to the next size on the scale, from wherever the current one sits. */
  function stepTextSize(dir) {
    var now = currentTextSize();
    var next = now;
    for (var i = 0; i < TEXT_SIZES.length; i++) {
      var s = TEXT_SIZES[dir > 0 ? i : TEXT_SIZES.length - 1 - i];
      if (dir > 0 ? s > now + 0.001 : s < now - 0.001) {
        next = s;
        break;
      }
    }
    if (next !== now) setTextSize(next);
  }

  function syncTextPrefs() {
    var font = currentFont();
    var buttons = els.fontGroup.querySelectorAll("[data-font]");
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].setAttribute(
        "aria-pressed",
        buttons[i].getAttribute("data-font") === font ? "true" : "false"
      );
    }
    var size = currentTextSize();
    els.sizeValue.textContent = Math.round(size * 100) + "%";
    els.sizeDown.disabled = size <= TEXT_SIZES[0];
    els.sizeUp.disabled = size >= TEXT_SIZES[TEXT_SIZES.length - 1];
  }

  /* Text column width (--measure), 20..80 rem. The column still shrinks to
     the page on a narrow screen (width: 100% on .markdown-body). Live while
     dragging; saved when the slider is released. */
  var MEASURE_MIN = 20;
  var MEASURE_MAX = 80;
  var MEASURE_DEFAULT = 46;

  function currentMeasure() {
    var n = Math.round(parseFloat(document.documentElement.style.getPropertyValue("--measure")));
    return n >= MEASURE_MIN && n <= MEASURE_MAX ? n : MEASURE_DEFAULT;
  }

  function setMeasure(value, save) {
    var n = Math.round(parseFloat(value));
    if (!(n >= MEASURE_MIN && n <= MEASURE_MAX)) n = MEASURE_DEFAULT;
    if (n === MEASURE_DEFAULT) document.documentElement.style.removeProperty("--measure");
    else document.documentElement.style.setProperty("--measure", n + "rem");
    if (save) persist("reader-text-width", String(n));
    syncMeasure();
  }

  function syncMeasure() {
    var n = currentMeasure();
    els.widthRange.value = String(n);
    els.widthValue.textContent = n + " rem";
    els.widthRange.setAttribute("aria-valuetext", n + " rem");
  }

  function syncThemeButton() {
    var label = currentTheme() === "dark" ? "Switch to light mode" : "Switch to dark mode";
    els.themeBtn.setAttribute("aria-label", label);
    els.themeBtn.setAttribute("title", label);
  }

  function onAlignClick(ev) {
    var btn = ev.target.closest("[data-align]");
    if (!btn) return;
    setAlign(btn.getAttribute("data-align"));
  }

  function setAlign(align) {
    if (align !== "left" && align !== "right" && align !== "center") return;
    document.documentElement.setAttribute("data-align", align);
    persist("reader-align", align);
    syncAlignButtons();
  }

  function syncAlignButtons() {
    var align = currentAlign();
    var buttons = els.alignGroup.querySelectorAll("[data-align]");
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].setAttribute(
        "aria-pressed",
        buttons[i].getAttribute("data-align") === align ? "true" : "false"
      );
    }
  }

  function setJumpError(message) {
    els.jumpError.hidden = !message;
    els.jumpError.textContent = message || "";
    if (document.body.classList.contains("view-catalog")) {
      showStatus("");
      return;
    }
    showStatus(message || "", message ? "error" : "");
  }

  function onJump(ev) {
    ev.preventDefault();
    var form = ev.currentTarget;
    var input = form.querySelector("input");
    var article = ReaderWiki.parseInput(input.value);
    if (article) {
      setJumpError("");
      els.moreMenu.open = false;
      var wikiHash = ReaderWiki.hashFor(article.lang, article.title, article.anchor);
      if (location.hash === wikiHash) onRoute();
      else location.hash = wikiHash;
      input.blur();
      return;
    }
    /* Any other web address (before GitHub: "example.com/post" is not owner/repo). */
    var page = window.ReaderWeb ? ReaderWeb.parseInput(input.value) : null;
    if (page) {
      setJumpError("");
      els.moreMenu.open = false;
      var webHash = ReaderWeb.hashFor(page.url, page.anchor);
      if (location.hash === webHash) onRoute();
      else location.hash = webHash;
      input.blur();
      return;
    }
    var parsed = ReaderGitHub.parseInput(input.value);
    if (!parsed) {
      setJumpError("Could not parse that. Try owner/repo, a GitHub URL, a Wikipedia link or a web address.");
      return;
    }
    setJumpError("");
    els.moreMenu.open = false;
    if (parsed.branch) {
      try {
        sessionStorage.setItem(
          "reader-branch:" + parsed.owner + "/" + parsed.repo,
          parsed.branch
        );
      } catch (e) {
        /* ignore */
      }
    }
    var hash = hashFor(parsed.owner, parsed.repo, parsed.path);
    if (location.hash === hash) {
      onRoute();
    } else {
      location.hash = hash;
    }
    input.blur();
  }

  function sidebarCollapsed() {
    return (
      document.documentElement.getAttribute("data-sidebar") === "collapsed" ||
      document.body.classList.contains("sidebar-collapsed")
    );
  }

  function toggleSidebarRail() {
    setSidebarRail(!sidebarCollapsed());
  }

  function setSidebarRail(collapsed) {
    var next = collapsed ? "collapsed" : "expanded";
    document.documentElement.setAttribute("data-sidebar", next);
    document.body.classList.toggle("sidebar-collapsed", collapsed);
    if (els.sidebar) els.sidebar.classList.toggle("is-collapsed", collapsed);
    persist("reader-sidebar", next);
    syncSidebarToggle();
  }

  function syncSidebarToggle() {
    var collapsed = sidebarCollapsed();
    var expanded = collapsed ? "false" : "true";
    var hideLabel = collapsed ? "Show" : "Hide";
    var filesLabel = collapsed ? "Show files" : "Hide files";
    if (els.sidebarToggle) {
      els.sidebarToggle.textContent = hideLabel;
      els.sidebarToggle.setAttribute("aria-expanded", expanded);
      els.sidebarToggle.setAttribute(
        "title",
        collapsed ? "Expand sidebar" : "Collapse sidebar"
      );
      els.sidebarToggle.setAttribute(
        "aria-label",
        collapsed ? "Expand sidebar" : "Collapse sidebar"
      );
    }
    if (els.filesBtn) {
      els.filesBtn.setAttribute("aria-label", filesLabel);
      els.filesBtn.setAttribute("title", filesLabel);
      els.filesBtn.setAttribute("aria-expanded", expanded);
    }
  }

  window.ReaderToggleSidebar = toggleSidebarRail;

  function setSidebar(open) {
    state.sidebarOpen = open;
    document.body.classList.toggle("sidebar-open", open);
    els.menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
  }

  function hashFor(owner, repo, path, anchor) {
    return ReaderDoc.hashFor(owner, repo, path, anchor);
  }

  /* After each view settles: "reader:view" on document, for js/mobile.js (and
     the Android app). detail: { view, route, outline, title, source } where
     outline is the document's headings [{ id, text, level }] or null, and title /
     source name the page and its library (documents and Wikipedia articles). */
  function announce(route, outline, info) {
    try {
      document.dispatchEvent(
        new CustomEvent("reader:view", {
          detail: {
            view: route.view,
            route: route,
            outline: outline || null,
            title: (info && info.title) || "",
            source: (info && info.source) || ""
          }
        })
      );
    } catch (e) {
      /* ignore */
    }
  }

  function joinRepoPath(a, b) {
    a = (a || "").replace(/^\/+|\/+$/g, "");
    b = (b || "").replace(/^\/+|\/+$/g, "");
    if (!a) return b;
    if (!b) return a;
    return a + "/" + b;
  }

  function parentFolder(folder) {
    var clean = (folder || "").replace(/^\/+|\/+$/g, "");
    if (!clean) return "";
    var i = clean.lastIndexOf("/");
    return i === -1 ? "" : clean.slice(0, i);
  }

  function pathIsUnder(path, folder) {
    if (!folder) return true;
    var a = String(path || "").toLowerCase();
    var b = String(folder || "").replace(/^\/+|\/+$/g, "").toLowerCase();
    return a === b || a.indexOf(b + "/") === 0;
  }

  /* Routes: #/owner/repo[/folder | /path/to/doc.(md|html)][#anchor],
     #/~/folder-id (catalog folder), #/~wiki/lang/Title[#anchor] (Wikipedia). */
  function parseHash() {
    const full = (location.hash || "").replace(/^#\/?/, "");
    if (!full) return { view: "catalog" };
    const cut = full.indexOf("#");
    const raw = cut === -1 ? full : full.slice(0, cut);
    const anchor = cut === -1 ? "" : ReaderDoc.safeDecode(full.slice(cut + 1));
    const parts = raw.split("/").map(function (p) {
      try {
        return decodeURIComponent(p);
      } catch (e) {
        return p;
      }
    }).filter(function (p, i) {
      return i < 2 || p;
    });
    const owner = parts[0];
    const repo = parts[1];
    const path = parts.slice(2).join("/");
    /* #/~/folder-id opens a catalog folder, not a GitHub repo. */
    if (owner === "~") {
      return { view: "group", group: [repo].concat(parts.slice(2)).filter(Boolean).join("/") };
    }
    if (owner === "~wiki" && ReaderWiki.isLang(repo) && path) {
      return { view: "wiki", lang: repo, title: path, anchor: anchor };
    }
    /* #/~raypeat[/<article path>]: Ray Peat's articles (js/raypeat.js). */
    if (owner === "~raypeat" && window.ReaderRayPeat) {
      return { view: "raypeat", path: parts.slice(1).join("/"), anchor: anchor };
    }
    /* #/~substack/<host>[/p/<slug>] and #/~substack/~id/<id>: Substack (js/substack.js). */
    if (owner === "~substack" && window.ReaderSubstack && repo) {
      if (repo === "~id") return { view: "substack", id: parts[2] || "", anchor: anchor };
      return { view: "substack", host: repo.toLowerCase(), slug: parts[2] === "p" ? parts[3] || "" : "", anchor: anchor };
    }
    /* #/~aaronson[/p/<id> | /cat/<id>/year/<yyyy>/q/<text>]: Shtetl-Optimized (js/aaronson.js). */
    if (owner === "~aaronson" && window.ReaderAaronson) {
      return ReaderAaronson.routeFromParts(parts.slice(1), anchor);
    }
    /* #/~gemini/<shareId> or #/~gemini/~s/<code>: Gemini shared reports (js/gemini.js). */
    if (owner === "~gemini" && window.ReaderGemini) {
      const gm = ReaderGemini.routeFromParts(parts.slice(1), anchor);
      if (gm) return gm;
    }
    /* #/~local/<id>: HTML, Markdown, or text file opened from this device (js/local.js). */
    if (owner === "~local" && window.ReaderLocal && repo) {
      return { view: "local", id: repo, anchor: anchor };
    }
    /* #/~web/<encoded URL>: any web page (js/web.js). */
    if (owner === "~web" && /^https?:\/\//i.test(repo || "")) {
      const rp = window.ReaderRayPeat ? ReaderRayPeat.pathForUrl(repo) : null;
      if (rp !== null) return { view: "raypeat", path: rp, anchor: anchor };
      const sa = window.ReaderAaronson ? ReaderAaronson.routeForUrl(repo, anchor) : null;
      if (sa) return sa;
      const gm = window.ReaderGemini ? ReaderGemini.routeForUrl(repo, anchor) : null;
      if (gm) return gm;
      const ss = window.ReaderSubstack ? ReaderSubstack.parseUrl(repo) : null;
      if (ss && ss.kind === "id") return { view: "substack", id: ss.id, anchor: anchor };
      if (ss) return { view: "substack", host: ss.host, slug: ss.kind === "post" ? ss.slug : "", anchor: anchor };
      return { view: "web", url: repo, anchor: anchor };
    }
    if (!owner || !repo) return { view: "catalog" };
    if (!path) return { view: "repo", owner: owner, repo: repo };
    if (ReaderDoc.isDocPath(path)) {
      return { view: "file", owner: owner, repo: repo, path: path, anchor: anchor };
    }
    return { view: "repo", owner: owner, repo: repo, folder: path };
  }

  /* A catalog entry is a library (root folder, "" = whole repo) or, with
     "path", a single Markdown/HTML document whose folder is its library. */
  function entryRoot(r) {
    const root = r.root || (r.path ? ReaderDoc.fileDir(r.path) : "");
    return root.replace(/^\/+|\/+$/g, "");
  }

  function sameRepoEntries(owner, repo) {
    const lowerOwner = owner.toLowerCase();
    const lowerRepo = repo.toLowerCase();
    return (state.catalog.repos || []).filter(function (r) {
      return r.owner.toLowerCase() === lowerOwner && r.repo.toLowerCase() === lowerRepo;
    });
  }

  /* Several catalog entries may share a repo (different roots, or single
     documents); pick the one whose root best contains the requested path. */
  function findCatalogEntry(owner, repo, path) {
    const list = sameRepoEntries(owner, repo);
    if (!list.length) return null;
    const target = (path || "").replace(/^\/+|\/+$/g, "");
    if (!target) return list[0];
    let best = null;
    let bestLen = -1;
    list.forEach(function (r) {
      const root = entryRoot(r);
      if (root && !pathIsUnder(target, root)) return;
      if (root.length > bestLen) {
        best = r;
        bestLen = root.length;
      }
    });
    return best;
  }

  function catalogHref(r) {
    if (r.path) return hashFor(r.owner, r.repo, r.path);
    const root = entryRoot(r);
    if (root && sameRepoEntries(r.owner, r.repo).length > 1) {
      return hashFor(r.owner, r.repo, root);
    }
    return hashFor(r.owner, r.repo);
  }

  async function resolveMeta(owner, repo, path) {
    const listed = findCatalogEntry(owner, repo, path);
    if (listed) {
      return {
        title: listed.title || listed.repo,
        description: listed.description || "",
        owner: listed.owner,
        repo: listed.repo,
        branch: listed.branch || "main",
        root: entryRoot(listed),
        catalogRoot: entryRoot(listed)
      };
    }
    const sibling = sameRepoEntries(owner, repo)[0];
    if (sibling) {
      /* Repo is in the catalog, but this path is outside its libraries. */
      return {
        title: sibling.owner + "/" + sibling.repo,
        description: "",
        owner: sibling.owner,
        repo: sibling.repo,
        branch: sibling.branch || "main",
        root: "",
        catalogRoot: ""
      };
    }
    const remote = await ReaderGitHub.getRepo(owner, repo);
    return remote;
  }

  async function loadCatalog() {
    const res = await fetch("catalog.json", { cache: "no-cache" });
    if (!res.ok) throw new Error("Could not load catalog.json");
    state.catalog = await res.json();
  }

  function showStatus(message, kind) {
    els.status.hidden = !message;
    els.status.textContent = message || "";
    els.status.className = "status" + (kind ? " " + kind : "");
  }

  function setTitle(parts) {
    document.title = parts.filter(Boolean).join(" · ");
  }

  function catalogFolders() {
    return state.catalog.folders || [];
  }

  function folderById(id) {
    const want = String(id || "");
    const folders = catalogFolders();
    for (let i = 0; i < folders.length; i++) {
      if (folders[i].id === want) return folders[i];
    }
    return null;
  }

  /* A folder gathers every library that lives in one GitHub repo. */
  function folderForEntry(entry) {
    if (!entry || !entry.owner || !entry.repo) return null;
    const key = (entry.owner + "/" + entry.repo).toLowerCase();
    const folders = catalogFolders();
    for (let i = 0; i < folders.length; i++) {
      if (String(folders[i].repo || "").toLowerCase() === key) return folders[i];
    }
    return null;
  }

  function entriesInFolder(folder) {
    const key = String(folder.repo || "").toLowerCase();
    return (state.catalog.repos || []).filter(function (r) {
      return (r.owner + "/" + r.repo).toLowerCase() === key;
    });
  }

  function groupHash(id) {
    return "#/~/" + encodeURIComponent(id);
  }

  function repoCardHtml(r, idLine) {
    const desc = r.description ? "<p>" + escapeHtml(r.description) + "</p>" : "";
    return (
      '<a class="repo-card" href="' +
      catalogHref(r) +
      '">' +
      "<h2>" +
      escapeHtml(r.title || r.repo) +
      "</h2>" +
      '<p class="repo-id">' +
      escapeHtml(idLine) +
      "</p>" +
      desc +
      "</a>"
    );
  }

  function folderCardHtml(folder, count) {
    const desc = folder.description
      ? "<p>" + escapeHtml(folder.description) + "</p>"
      : "";
    const id =
      "Folder · " + count + (count === 1 ? " library" : " libraries");
    return (
      '<a class="repo-card repo-folder" href="' +
      groupHash(folder.id) +
      '">' +
      "<h2>" +
      escapeHtml(folder.title || folder.id) +
      "</h2>" +
      '<p class="repo-id">' +
      escapeHtml(id) +
      "</p>" +
      desc +
      "</a>"
    );
  }

  function savedHeading() {
    return document.querySelector("#catalogView .saved-heading");
  }

  function renderCatalog() {
    const groupId = state.route && state.route.view === "group" ? state.route.group : "";
    const folder = groupId ? folderById(groupId) : null;
    setTitle(
      folder
        ? [folder.title || folder.id, state.catalog.title || "Reader", "Erfan Abedi"]
        : [state.catalog.title || "Reader", "Erfan Abedi"]
    );
    document.body.classList.add("view-catalog");
    document.body.classList.remove("view-repo");
    els.catalog.hidden = false;
    els.repo.hidden = true;
    setSidebar(false);
    els.githubLink.hidden = true;
    els.crumb.innerHTML = "";
    els.fileList.innerHTML = "";
    if (els.folderTools) els.folderTools.hidden = true;
    els.jumpInput.value = "";
    els.jumpInputBar.value = "";
    setJumpError("");
    showStatus("");

    const heading = savedHeading();
    const repos = state.catalog.repos || [];

    if (groupId) {
      if (!folder) {
        if (heading) heading.textContent = "Saved libraries";
        els.repoList.innerHTML =
          '<p class="empty">No folder by that name. <a href="#/">Back to the libraries</a>.</p>';
        return;
      }
      if (heading) {
        heading.innerHTML =
          '<a href="#/">Saved libraries</a><span class="sep">/</span>' +
          escapeHtml(folder.title || folder.id);
      }
      const members = entriesInFolder(folder);
      if (!members.length) {
        els.repoList.innerHTML = '<p class="empty">Nothing in this folder yet.</p>';
        return;
      }
      els.repoList.innerHTML = members
        .map(function (r) {
          return repoCardHtml(r, r.root || r.owner + "/" + r.repo);
        })
        .join("");
      return;
    }

    if (heading) heading.textContent = "Saved libraries";
    if (!repos.length) {
      els.repoList.innerHTML =
        '<p class="empty">No libraries in <code>catalog.json</code> yet.</p>';
      return;
    }

    const seenFolder = {};
    const cards = [];
    repos.forEach(function (r) {
      const home = folderForEntry(r);
      if (!home) {
        cards.push(repoCardHtml(r, r.owner + "/" + r.repo));
        return;
      }
      if (seenFolder[home.id]) return;
      seenFolder[home.id] = true;
      cards.push(folderCardHtml(home, entriesInFolder(home).length));
    });
    /* Sources with their own view (e.g. Ray Peat's articles, js/raypeat.js). */
    (state.catalog.sources || []).forEach(function (src) {
      if (!src || !/^#\/~[a-z]+/.test(src.href || "")) return;
      cards.push(
        '<a class="repo-card repo-source" href="' + escapeHtml(src.href) + '"><h2>' + escapeHtml(src.title || "") + "</h2>" +
          '<p class="repo-id">' + escapeHtml(src.site || "") + "</p>" +
          (src.description ? "<p>" + escapeHtml(src.description) + "</p>" : "") + "</a>"
      );
    });
    els.repoList.innerHTML = cards.join("");
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function relativePath(path, root) {
    const prefix = (root || "").replace(/^\/+|\/+$/g, "");
    if (!prefix) return path;
    if (
      path.length >= prefix.length &&
      path.slice(0, prefix.length).toLowerCase() === prefix.toLowerCase()
    ) {
      if (path.length === prefix.length) return path.split("/").pop();
      if (path.charAt(prefix.length) === "/") return path.slice(prefix.length + 1);
    }
    return path;
  }

  function canonicalFolder(paths, folder) {
    const prefix = (folder || "").replace(/^\/+|\/+$/g, "");
    if (!prefix || !paths || !paths.length) return prefix;
    const lower = prefix.toLowerCase();
    for (let i = 0; i < paths.length; i++) {
      const path = paths[i];
      if (
        path.length >= prefix.length &&
        path.slice(0, prefix.length).toLowerCase() === lower &&
        (path.length === prefix.length || path.charAt(prefix.length) === "/")
      ) {
        return path.slice(0, prefix.length);
      }
    }
    return prefix;
  }

  function collapsedStorageKey() {
    if (!state.meta) return "reader-collapsed";
    return "reader-collapsed:" + state.meta.owner + "/" + state.meta.repo;
  }

  function loadCollapsed() {
    const key = collapsedStorageKey();
    if (state.collapsedRepo === key) return;
    state.collapsedRepo = key;
    state.collapsed = new Set();
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return;
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        list.forEach(function (p) {
          if (p) state.collapsed.add(p);
        });
      }
    } catch (e) {
      /* ignore */
    }
  }

  function saveCollapsed() {
    persist(collapsedStorageKey(), JSON.stringify(Array.from(state.collapsed)));
  }

  function folderIsCollapsed(folderPath) {
    return state.collapsed.has(folderPath);
  }

  function buildFolderTree(files, root) {
    const tree = { name: "", path: root || "", dirs: [], dirMap: {}, files: [] };

    function child(parent, name, fullPath) {
      if (!parent.dirMap[name]) {
        const node = { name: name, path: fullPath, dirs: [], dirMap: {}, files: [] };
        parent.dirMap[name] = node;
        parent.dirs.push(node);
      }
      return parent.dirMap[name];
    }

    files.forEach(function (path) {
      const rel = relativePath(path, root);
      const parts = rel.split("/").filter(Boolean);
      if (!parts.length) return;
      if (parts.length === 1) {
        tree.files.push({ name: parts[0], path: path });
        return;
      }
      let node = tree;
      let acc = root || "";
      for (let i = 0; i < parts.length - 1; i++) {
        acc = joinRepoPath(acc, parts[i]);
        node = child(node, parts[i], acc);
      }
      node.files.push({ name: parts[parts.length - 1], path: path });
    });
    return tree;
  }

  function countTreeFiles(node) {
    let n = node.files.length;
    for (let i = 0; i < node.dirs.length; i++) n += countTreeFiles(node.dirs[i]);
    return n;
  }

  function collectFolderPaths(node, out) {
    for (let i = 0; i < node.dirs.length; i++) {
      out.push(node.dirs[i].path);
      collectFolderPaths(node.dirs[i], out);
    }
    return out;
  }

  function renderFileItem(file, activePath, depth) {
    const href = hashFor(state.meta.owner, state.meta.repo, file.path);
    const active = file.path === activePath ? " active" : "";
    const current = file.path === activePath ? ' aria-current="page"' : "";
    return (
      '<li class="file-item' +
      (depth === 0 ? " is-root" : "") +
      '" style="--depth:' +
      depth +
      '"><a class="file-link' +
      active +
      '" href="' +
      href +
      '"' +
      current +
      ">" +
      escapeHtml(file.name) +
      "</a></li>"
    );
  }

  function renderTreeNode(node, activePath, depth) {
    let html = "";
    node.files.forEach(function (file) {
      html += renderFileItem(file, activePath, depth);
    });
    node.dirs.forEach(function (dir) {
      const collapsed = folderIsCollapsed(dir.path);
      const n = countTreeFiles(dir);
      html +=
        '<li class="dir-node' +
        (collapsed ? " is-collapsed" : "") +
        '">';
      html +=
        '<div class="dir-row" style="--depth:' +
        depth +
        '">' +
        '<button type="button" class="dir-twist" data-action="toggle-folder" data-folder="' +
        escapeHtml(dir.path) +
        '" aria-expanded="' +
        (collapsed ? "false" : "true") +
        '" title="' +
        (collapsed ? "Expand folder" : "Collapse folder") +
        '"><span class="caret"></span></button>' +
        '<a class="dir-name" href="' +
        hashFor(state.meta.owner, state.meta.repo, dir.path) +
        '" title="Show only this folder">' +
        escapeHtml(dir.name) +
        "</a>";
      if (collapsed) {
        html += '<span class="dir-count">' + n + "</span>";
      }
      html += "</div>";
      if (!collapsed) {
        html += '<ul class="file-list nested">';
        html += renderTreeNode(dir, activePath, depth + 1);
        html += "</ul>";
      }
      html += "</li>";
    });
    return html;
  }

  function redrawFileList() {
    renderFileList(state.listActivePath, state.listFolder);
  }

  function onFileListClick(ev) {
    const btn = ev.target.closest("[data-action='toggle-folder']");
    if (!btn) return;
    ev.preventDefault();
    ev.stopPropagation();
    const folder = btn.getAttribute("data-folder");
    if (!folder) return;
    if (state.collapsed.has(folder)) state.collapsed.delete(folder);
    else state.collapsed.add(folder);
    saveCollapsed();
    const top = els.sidebar ? els.sidebar.scrollTop : 0;
    redrawFileList();
    if (els.sidebar) els.sidebar.scrollTop = top;
  }

  function collapseAllFolders() {
    if (!state.folderTree) return;
    collectFolderPaths(state.folderTree, []).forEach(function (p) {
      state.collapsed.add(p);
    });
    saveCollapsed();
    redrawFileList();
  }

  function expandAllFolders() {
    if (!state.folderTree) return;
    collectFolderPaths(state.folderTree, []).forEach(function (p) {
      state.collapsed.delete(p);
    });
    saveCollapsed();
    redrawFileList();
  }

  function renderFileList(activePath, folder) {
    state.listActivePath = activePath || "";
    state.listFolder = folder || "";
    const root = state.meta ? state.meta.root : "";
    const bits = [];

    if (folder) {
      const parent = parentFolder(folder);
      const parentLabel = parent
        ? parent.split("/").pop()
        : state.meta.title || state.meta.repo;
      bits.push(
        '<li class="dir-up"><a href="' +
          hashFor(state.meta.owner, state.meta.repo, parent) +
          '" title="Show the parent folder">← ' +
          escapeHtml(parentLabel) +
          "</a></li>"
      );
    }

    if (!state.files.length) {
      bits.push('<li class="muted">No Markdown or HTML files in this folder.</li>');
      state.folderTree = { name: "", path: root || "", dirs: [], files: [] };
      els.fileList.innerHTML = bits.join("");
      els.truncated.hidden = !state.truncated;
      if (els.folderTools) els.folderTools.hidden = true;
      return;
    }

    const tree = buildFolderTree(state.files, root);
    state.folderTree = tree;
    bits.push(renderTreeNode(tree, activePath, 0));
    els.fileList.innerHTML = bits.join("");
    els.truncated.hidden = !state.truncated;
    if (els.folderTools) els.folderTools.hidden = tree.dirs.length === 0;
  }

  /* Library (and its group), then the path inside the library's root; the
     root's own folders are already named by the library. On narrow screens
     only the current file is shown (CSS). */
  function setCrumb(meta, path, folder) {
    /* A repo with several catalog libraries: the library's own root. */
    const libRoot = (meta.catalogRoot || "").replace(/^\/+|\/+$/g, "");
    const repoHref =
      libRoot && sameRepoEntries(meta.owner, meta.repo).length > 1
        ? hashFor(meta.owner, meta.repo, libRoot)
        : hashFor(meta.owner, meta.repo);
    const group = folderForEntry(meta);
    const sep = '<span class="sep">/</span>';
    let html = "";
    if (group) {
      html +=
        '<a class="crumb-up" href="' +
        groupHash(group.id) +
        '">' +
        escapeHtml(group.title || group.id) +
        "</a>" +
        sep;
    }
    const trail = (path || folder || "").replace(/^\/+|\/+$/g, "");
    const root = (meta.root || "").replace(/^\/+|\/+$/g, "");
    const lower = trail.toLowerCase();
    let rest = trail;
    let acc = [];
    if (root && (lower === root.toLowerCase() || lower.indexOf(root.toLowerCase() + "/") === 0)) {
      rest = trail.slice(root.length + 1);
      acc = trail.slice(0, root.length).split("/");
    }
    const parts = rest.split("/").filter(Boolean);
    const libClass = parts.length ? "crumb-up" : "here";
    html +=
      '<a class="' + libClass + '" href="' +
      repoHref +
      '">' +
      escapeHtml(meta.title || meta.repo) +
      "</a>";
    parts.forEach(function (part, i) {
      acc.push(part);
      const isLast = i === parts.length - 1;
      html += sep;
      if (isLast) {
        html += '<span class="here">' + escapeHtml(part) + "</span>";
      } else {
        html +=
          '<a class="crumb-up" href="' +
          hashFor(meta.owner, meta.repo, acc.join("/")) +
          '">' +
          escapeHtml(part) +
          "</a>";
      }
    });
    els.crumb.innerHTML = html;
  }

  function showRepoChrome(meta, path, folder) {
    document.body.classList.remove("view-catalog");
    document.body.classList.add("view-repo");
    els.catalog.hidden = true;
    els.repo.hidden = false;
    els.githubLink.hidden = false;
    if (path) {
      els.githubLink.href = ReaderGitHub.githubBlobUrl(
        meta.owner,
        meta.repo,
        meta.branch,
        path
      );
      els.githubLink.textContent = "View on GitHub";
    } else if (folder) {
      els.githubLink.href = ReaderGitHub.githubTreeUrl(
        meta.owner,
        meta.repo,
        meta.branch,
        folder
      );
      els.githubLink.textContent = "View on GitHub";
    } else {
      els.githubLink.href =
        "https://github.com/" + meta.owner + "/" + meta.repo;
      els.githubLink.textContent = "Repo on GitHub";
    }
    setCrumb(meta, path, folder);
    const folderName =
      folder && folder.toLowerCase() !== (meta.catalogRoot || "").toLowerCase()
        ? folder.split("/").pop()
        : "";
    $("sidebarTitle").textContent = folderName || meta.title || meta.repo;
    $("sidebarMeta").textContent =
      meta.owner + "/" + meta.repo + (folder ? "/" + folder : "");
    els.jumpInputBar.value =
      meta.owner +
      "/" +
      meta.repo +
      (path || folder ? "/" + (path || folder) : "");
  }

  function renderRepoLanding(meta, folder, heading) {
    const tree =
      state.folderTree || buildFolderTree(state.files, meta.root || "");
    const intro = folder
      ? "Open a subfolder, or a note in this folder."
      : meta.description
        ? meta.description
        : "Open a folder or a note.";

    let foldersHtml = "";
    if (tree.dirs && tree.dirs.length) {
      foldersHtml =
        '<ul class="folder-pick">' +
        tree.dirs
          .map(function (dir) {
            const notes = countTreeFiles(dir);
            const subs = dir.dirs.length;
            const bits = [];
            if (subs) {
              bits.push(subs + (subs === 1 ? " folder" : " folders"));
            }
            if (notes) {
              bits.push(notes + (notes === 1 ? " note" : " notes"));
            }
            return (
              '<li><a class="folder-card" href="' +
              hashFor(meta.owner, meta.repo, dir.path) +
              '"><span class="folder-card-name">' +
              escapeHtml(dir.name) +
              "</span>" +
              (bits.length
                ? '<span class="folder-card-meta">' +
                  escapeHtml(bits.join(" · ")) +
                  "</span>"
                : "") +
              "</a></li>"
            );
          })
          .join("") +
        "</ul>";
    }

    let filesHtml = "";
    if (tree.files && tree.files.length) {
      filesHtml =
        (tree.dirs && tree.dirs.length
          ? '<h2 class="pick-heading">Notes in this folder</h2>'
          : "") +
        '<ul class="pick-list">' +
        tree.files
          .map(function (file) {
            return (
              '<li><a href="' +
              hashFor(meta.owner, meta.repo, file.path) +
              '">' +
              escapeHtml(file.name) +
              "</a></li>"
            );
          })
          .join("") +
        "</ul>";
    }

    els.article.innerHTML =
      '<div class="article-msg"><h1>' +
      escapeHtml(heading) +
      "</h1><p>" +
      escapeHtml(intro) +
      "</p>" +
      foldersHtml +
      filesHtml +
      "</div>";
  }

  function showArticleMessage(title, body, kind) {
    els.article.innerHTML =
      '<div class="article-msg' +
      (kind ? " " + kind : "") +
      '"><h1>' +
      escapeHtml(title) +
      "</h1><p>" +
      escapeHtml(body) +
      "</p></div>";
  }

  async function loadRepo(owner, repo, folder, path) {
    showStatus("Indexing documents…");
    const meta = await resolveMeta(owner, repo, path || folder);
    try {
      var stored = sessionStorage.getItem(
        "reader-branch:" + meta.owner + "/" + meta.repo
      );
      if (stored) meta.branch = stored;
    } catch (e) {
      /* ignore */
    }
    const catalogRoot = (meta.root || "").replace(/^\/+|\/+$/g, "");
    const urlFolder = (folder || "").replace(/^\/+|\/+$/g, "");
    meta.root = urlFolder || catalogRoot;
    state.meta = meta;
    loadCollapsed();
    const listed = await ReaderGitHub.listDocFiles(
      meta.owner,
      meta.repo,
      meta.branch,
      meta.root
    );
    state.files = listed.paths;
    state.truncated = listed.truncated;
    if (meta.root) meta.root = canonicalFolder(state.files, meta.root);
    showStatus("");
    return meta;
  }

  function docKey(route) {
    if (route.view === "wiki") return "~wiki/" + route.lang + "/" + ReaderWiki.urlTitle(route.title);
    if (route.view === "web") return "~web/" + route.url;
    if (route.view === "raypeat") return "~raypeat/" + String(route.path || "").toLowerCase();
    if (route.view === "substack") return "~substack/" + (route.id ? "~id/" + route.id : route.host + "/" + (route.slug || ""));
    if (route.view === "aaronson") return "~aaronson/" + (route.id ? "p/" + route.id : "index/" + [route.cat, route.year, route.q].join("/"));
    if (route.view === "gemini") return "~gemini/" + (route.id || (route.kind + "/" + (route.code || "")));
    if (route.view === "local") return "~local/" + (route.id || "");
    return [route.owner, route.repo, route.path].join("/").toLowerCase();
  }

  function scrollDocTo(anchor, smooth) {
    if (state.framed && ReaderFrame.active()) {
      if (anchor) ReaderFrame.scrollTo(anchor, smooth);
      else els.repo.scrollTop = 0;
      return;
    }
    if (!anchor || !ReaderDoc.scrollToAnchor(els.article, anchor, smooth)) {
      els.repo.scrollTop = 0;
      return;
    }
    if (smooth) return;
    /* Web fonts and images can shift the layout after the first jump; follow
       the anchor until then unless the reader has scrolled meanwhile. */
    const key = state.renderedDoc;
    let userMoved = false;
    function stop() {
      userMoved = true;
    }
    ["wheel", "touchstart", "mousedown", "keydown"].forEach(function (type) {
      els.repo.addEventListener(type, stop, { once: true, passive: true });
    });
    function settle() {
      if (userMoved || state.renderedDoc !== key) return;
      ReaderDoc.scrollToAnchor(els.article, anchor, false);
    }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(settle);
    setTimeout(settle, 400);
    setTimeout(settle, 1200);
    els.article.querySelectorAll("img").forEach(function (img) {
      if (!img.complete) img.addEventListener("load", settle, { once: true });
    });
  }

  /* Wikipedia article: the sidebar holds its table of contents. */
  function showWikiChrome(lang, title, url) {
    document.body.classList.remove("view-catalog");
    document.body.classList.add("view-repo");
    els.catalog.hidden = true;
    els.repo.hidden = false;
    els.githubLink.hidden = false;
    els.githubLink.href = url;
    els.githubLink.textContent = "View on Wikipedia";
    els.crumb.innerHTML =
      '<a class="crumb-up" href="https://' +
      lang +
      '.wikipedia.org/" target="_blank" rel="noopener noreferrer">Wikipedia</a>' +
      '<span class="sep">/</span><span class="here">' +
      escapeHtml(title) +
      "</span>";
    $("sidebarTitle").textContent = "Contents";
    $("sidebarMeta").textContent = lang + ".wikipedia.org";
    if (els.folderTools) els.folderTools.hidden = true;
    els.truncated.hidden = true;
    els.jumpInputBar.value = url;
  }

  function renderWikiToc(lang, title, heading, sections) {
    const items = [
      '<li class="toc-item" style="--depth:0"><a class="file-link" href="' +
        ReaderWiki.hashFor(lang, title) +
        '">' +
        escapeHtml(heading) +
        "</a></li>"
    ];
    sections.forEach(function (s) {
      items.push(
        '<li class="toc-item" style="--depth:' +
          s.level +
          '"><a class="file-link" href="' +
          ReaderWiki.hashFor(lang, title, s.anchor) +
          '"><span class="toc-num">' +
          escapeHtml(s.number) +
          "</span>" +
          escapeHtml(s.text) +
          "</a></li>"
      );
    });
    els.fileList.innerHTML = items.join("");
  }

  /* Any web page (js/web.js): the sidebar holds its contents. */
  function showWebChrome(url, title) {
    const host = ReaderWeb.host(url);
    document.body.classList.remove("view-catalog");
    document.body.classList.add("view-repo");
    els.catalog.hidden = true;
    els.repo.hidden = false;
    els.githubLink.hidden = false;
    els.githubLink.href = url;
    els.githubLink.textContent = "Open in browser";
    els.crumb.innerHTML =
      '<a class="crumb-up" href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer">' +
      escapeHtml(host) + '</a><span class="sep">/</span><span class="here">' + escapeHtml(title) + "</span>";
    $("sidebarTitle").textContent = "Contents";
    $("sidebarMeta").textContent = host;
    if (els.folderTools) els.folderTools.hidden = true;
    els.truncated.hidden = true;
    els.jumpInputBar.value = url;
  }

  function renderWebToc(url, outline) {
    els.fileList.innerHTML = (outline || [])
      .map(function (o) {
        return (
          '<li class="toc-item" style="--depth:' + Math.max(0, o.level - 1) + '"><a class="file-link" href="' +
          ReaderWeb.hashFor(url, o.id) + '">' + escapeHtml(o.text) + "</a></li>"
        );
      })
      .join("");
  }

  async function renderWeb(route) {
    const host = ReaderWeb.host(route.url);
    state.meta = null;
    state.files = [];
    showWebChrome(route.url, host);
    els.fileList.innerHTML = "";
    setTitle([host, "Reader"]);
    showStatus("Loading " + host + "…");
    /* A Substack publication on its own domain (js/substack.js): a /p/<slug> post is
       asked of Substack's API first; a page that turns out to be Substack's (the app
       reads it) or that can't be read (the website) is checked after. */
    const SS = window.ReaderSubstack;
    const isPost = /^\/p\/[^/]+\/?$/.test(new URL(route.url).pathname);
    if (SS && isPost) {
      const to = await SS.detect(route.url);
      if (state.route !== route) return;
      if (to) {
        redirectTo(to);
        return;
      }
    }
    let page;
    try {
      page = await ReaderWeb.render(route.url);
    } catch (err) {
      const to = SS && err && err.substackHash ? err.substackHash : SS && !isPost && err && err.cors ? await SS.detect(route.url) : "";
      if (state.route !== route) return;
      if (to) {
        redirectTo(to);
        return;
      }
      throw err;
    }
    if (state.route !== route) return; /* navigated away meanwhile */
    const framed = page.wrap.hasAttribute("data-doc-framed");
    showWebChrome(route.url, page.title);
    setTitle([page.title, host, "Reader"]);
    els.article.innerHTML = "";
    const body = document.createElement("div");
    body.className = "markdown-body doc-html doc-web" + (framed ? " doc-framed" : "");
    while (page.wrap.firstChild) body.appendChild(page.wrap.firstChild);
    els.article.appendChild(body);
    state.framed = framed;
    if (!framed && window.ReaderInk) ReaderInk.scan(body);
    if (!framed) ReaderDoc.fitMath(body);
    let outline = null;
    try {
      outline = framed ? JSON.parse(page.wrap.getAttribute("data-doc-outline") || "null") : ReaderDoc.outline(body);
    } catch (e) {
      outline = null;
    }
    renderWebToc(route.url, outline);
    state.renderedDoc = docKey(route);
    showStatus("");
    scrollDocTo(route.anchor, false);
    announce(route, outline, { title: page.title, source: host });
  }

  /* Ray Peat's articles (js/raypeat.js): the index, or one article. The sidebar lists
     every article (the pager follows it), with the open article's contents. */
  function showRayPeatChrome(route, title) {
    document.body.classList.remove("view-catalog");
    document.body.classList.add("view-repo");
    els.catalog.hidden = true;
    els.repo.hidden = false;
    const url = ReaderRayPeat.articleUrl(route.path);
    els.githubLink.hidden = false;
    els.githubLink.href = url;
    els.githubLink.textContent = "Open on raypeat.com";
    els.crumb.innerHTML = route.path
      ? '<a class="crumb-up" href="' + ReaderRayPeat.hashFor("") + '">Ray Peat</a><span class="sep">/</span><span class="here">' +
        escapeHtml(title) + "</span>"
      : '<span class="here">Ray Peat</span>';
    $("sidebarTitle").textContent = "Ray Peat";
    $("sidebarMeta").textContent = "raypeat.com/articles";
    if (els.folderTools) els.folderTools.hidden = true;
    els.truncated.hidden = true;
    els.jumpInputBar.value = url;
  }

  function renderRayPeatList(idx, path, outline) {
    els.fileList.innerHTML = ReaderRayPeat.sidebarHtml(idx, path ? path : undefined, outline);
    ReaderRayPeat.wireSidebar(els.fileList);
    const active = els.fileList.querySelector(".file-link.active");
    if (active && active.scrollIntoView) active.scrollIntoView({ block: "nearest" });
  }

  async function renderRayPeat(route) {
    const RP = window.ReaderRayPeat;
    state.meta = null;
    state.files = [];
    const indexP = RP.index();
    if (!route.path) {
      showRayPeatChrome(route, "Articles");
      setTitle(["Ray Peat", "Reader"]);
      els.fileList.innerHTML = "";
      showStatus("Loading the article index from raypeat.com…");
      const idx = await indexP;
      if (state.route !== route) return;
      renderRayPeatList(idx, "", null);
      els.article.innerHTML = "";
      els.article.appendChild(RP.indexView(idx));
      state.framed = false;
      state.renderedDoc = docKey(route);
      showStatus("");
      els.repo.scrollTop = 0;
      announce(route, null, { title: "Ray Peat", source: "raypeat.com" });
      return;
    }
    const known = RP.titleFor(await Promise.race([indexP, Promise.resolve(null)]), route.path);
    showRayPeatChrome(route, known || route.path.split("/").pop());
    setTitle([known || "Ray Peat", "Ray Peat", "Reader"]);
    showStatus("Loading " + (known ? "\u201c" + known + "\u201d" : "the article") + " from raypeat.com…");
    let both;
    try {
      both = await Promise.all([RP.render(route.path), indexP]);
    } catch (err) {
      if (state.route !== route) return;
      /* Keep the article list usable, and offer the original page. */
      const listIdx = await indexP;
      renderRayPeatList(listIdx, route.path, null);
      showArticleMessage(known || RP.titleFor(listIdx, route.path) || "Couldn\u2019t open the article", (err && err.message) || "Couldn\u2019t load the article.", "error");
      const more = document.createElement("p");
      const link = document.createElement("a");
      link.href = RP.articleUrl(route.path);
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "Open it on raypeat.com";
      more.appendChild(link);
      const box = els.article.querySelector(".article-msg");
      if (box) box.appendChild(more);
      state.renderedDoc = "";
      showStatus("");
      announce(route, null, { title: known || "Ray Peat", source: "Ray Peat" });
      return;
    }
    if (state.route !== route) return; /* navigated away meanwhile */
    const page = both[0];
    const idx = both[1];
    const framed = page.wrap.hasAttribute("data-doc-framed");
    const title = page.title || known;
    showRayPeatChrome(route, title);
    setTitle([title, "Ray Peat", "Reader"]);
    els.article.innerHTML = "";
    const body = document.createElement("div");
    body.className = "markdown-body doc-html doc-web doc-raypeat" + (framed ? " doc-framed" : "");
    while (page.wrap.firstChild) body.appendChild(page.wrap.firstChild);
    els.article.appendChild(body);
    state.framed = framed;
    if (!framed && window.ReaderInk) ReaderInk.scan(body);
    if (!framed) ReaderDoc.fitMath(body);
    let outline = null;
    try {
      outline = framed ? JSON.parse(page.wrap.getAttribute("data-doc-outline") || "null") : ReaderDoc.outline(body);
    } catch (e) {
      outline = null;
    }
    renderRayPeatList(idx, route.path, outline);
    state.renderedDoc = docKey(route);
    showStatus(page.from === "stale" ? "Offline: showing the copy from your last visit." : "");
    scrollDocTo(route.anchor, false);
    announce(route, outline, { title: title, source: "Ray Peat" });
  }

  /* Substack (js/substack.js): a publication's archive, or one post. The sidebar lists
     the archive loaded so far (the pager follows it), with the open post's contents. */
  /* Settle on another route for the same thing (a canonical address) without a new
     history entry. */
  function redirectTo(hash) {
    if (history.replaceState) {
      history.replaceState(null, "", hash);
      onRoute();
    } else {
      location.replace(hash);
    }
  }

  function showSubstackChrome(host, name, title, url) {
    const SS = window.ReaderSubstack;
    document.body.classList.remove("view-catalog");
    document.body.classList.add("view-repo");
    els.catalog.hidden = true;
    els.repo.hidden = false;
    els.githubLink.hidden = !url;
    if (url) els.githubLink.href = url;
    els.githubLink.textContent = "Open on Substack";
    const pub = name || host || "Substack";
    els.crumb.innerHTML = title
      ? (host ? '<a class="crumb-up" href="' + escapeHtml(SS.hashFor(host, "")) + '">' + escapeHtml(pub) + '</a><span class="sep">/</span>' : "") +
        '<span class="here">' + escapeHtml(title) + "</span>"
      : '<span class="here">' + escapeHtml(pub) + "</span>";
    $("sidebarTitle").textContent = pub;
    $("sidebarMeta").textContent = host ? host.replace(/^www\./, "") : "Substack";
    if (els.folderTools) els.folderTools.hidden = true;
    els.truncated.hidden = true;
    els.jumpInputBar.value = url || "";
  }

  function renderSubstackList(arc, current, outline) {
    els.fileList.innerHTML = ReaderSubstack.sidebarHtml(arc, current, outline);
    ReaderSubstack.wireSidebar(els.fileList);
    const active = els.fileList.querySelector(".file-link.active");
    if (active && active.scrollIntoView) active.scrollIntoView({ block: "nearest" });
  }

  function substackError(title, err, url) {
    showArticleMessage(title, (err && err.message) || "Couldn\u2019t load it from Substack.", "error");
    const more = document.createElement("p");
    const link = document.createElement("a");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Open it on Substack";
    more.appendChild(link);
    const box = els.article.querySelector(".article-msg");
    if (box) box.appendChild(more);
    state.renderedDoc = "";
    showStatus("");
  }

  async function renderSubstack(route) {
    const SS = window.ReaderSubstack;
    state.meta = null;
    state.files = [];
    state.framed = false;
    if (route.id) {
      showSubstackChrome("", "Substack", "", "");
      els.fileList.innerHTML = "";
      setTitle(["Substack", "Reader"]);
      showStatus("Looking up the post on Substack\u2026");
      let to;
      try {
        to = await SS.byId(route.id);
      } catch (err) {
        if (state.route !== route) return;
        substackError("Couldn\u2019t open the post", err, "https://substack.com/home/post/p-" + encodeURIComponent(route.id));
        announce(route, null, { title: "Substack", source: "Substack" });
        return;
      }
      if (state.route !== route) return;
      redirectTo(SS.hashFor(to.host, to.slug, route.anchor));
      return;
    }
    const host = route.host;
    const known = SS.nameFor(host);
    if (!route.slug) {
      showSubstackChrome(host, known, "", SS.pubUrl(host));
      setTitle([known || host, "Reader"]);
      els.fileList.innerHTML = "";
      showStatus("Loading the archive from " + host + "\u2026");
      const arc = await SS.archive(host);
      if (state.route !== route) return;
      if (arc.canonicalHost && arc.canonicalHost !== host) {
        redirectTo(SS.hashFor(arc.canonicalHost, ""));
        return;
      }
      const name = arc.name || known || host;
      showSubstackChrome(host, name, "", SS.pubUrl(host));
      setTitle([name, "Substack", "Reader"]);
      if (!arc.items.length) {
        renderSubstackList(null, null, null);
        substackError(name, { message: arc.error || "This publication has no posts yet." }, SS.pubUrl(host));
        announce(route, null, { title: name, source: "Substack" });
        return;
      }
      renderSubstackList(arc, null, null);
      els.article.innerHTML = "";
      els.article.appendChild(SS.indexView(arc, function (a) {
        if (state.route === route) renderSubstackList(a, null, null);
      }));
      state.renderedDoc = docKey(route);
      showStatus(arc.from === "stale" ? "Offline: showing the list from your last visit." : "");
      els.repo.scrollTop = 0;
      announce(route, null, { title: name, source: "Substack" });
      return;
    }
    showSubstackChrome(host, known, route.slug.replace(/-/g, " "), SS.postUrl(host, route.slug));
    setTitle([known || host, "Reader"]);
    els.fileList.innerHTML = "";
    showStatus("Loading the post from " + host + "\u2026");
    const arcP = SS.archive(host);
    let page;
    try {
      page = await SS.render(host, route.slug);
    } catch (err) {
      if (state.route !== route) return;
      const arc = await Promise.race([arcP, new Promise(function (r) { setTimeout(r, 3000, null); })]);
      if (state.route !== route) return;
      renderSubstackList(arc, null, null);
      substackError("Couldn\u2019t open the post", err, SS.postUrl(host, route.slug));
      announce(route, null, { title: known || "Substack", source: "Substack" });
      return;
    }
    if (state.route !== route) return; /* navigated away meanwhile */
    const p = page.post;
    if (p.host !== host || p.slug !== route.slug) {
      /* e.g. <name>.substack.com moved to its own domain: one address per post. */
      redirectTo(SS.hashFor(p.host, p.slug, route.anchor));
      return;
    }
    const framed = page.wrap.hasAttribute("data-doc-framed");
    showSubstackChrome(host, p.pubName, p.title, p.url);
    setTitle([p.title, p.pubName || host, "Reader"]);
    els.article.innerHTML = "";
    const body = document.createElement("div");
    body.className = "markdown-body doc-html doc-web doc-substack" + (framed ? " doc-framed" : "");
    while (page.wrap.firstChild) body.appendChild(page.wrap.firstChild);
    els.article.appendChild(body);
    state.framed = framed;
    if (!framed && window.ReaderInk) ReaderInk.scan(body);
    if (!framed) ReaderDoc.fitMath(body);
    let outline = null;
    try {
      outline = framed ? JSON.parse(page.wrap.getAttribute("data-doc-outline") || "null") : ReaderDoc.outline(body);
    } catch (e) {
      outline = null;
    }
    /* The archive (for the list and the pager), if it comes quickly; else later, for
       the list only. */
    const arc = await Promise.race([arcP, new Promise(function (r) { setTimeout(r, 4000, null); })]);
    if (state.route !== route) return;
    renderSubstackList(arc, p, outline);
    if (!arc) {
      arcP.then(function (a) {
        if (state.route === route && state.renderedDoc === docKey(route)) renderSubstackList(a, p, outline);
      });
    }
    state.renderedDoc = docKey(route);
    showStatus(page.from === "stale" ? "Offline: showing the copy from your last visit." : "");
    scrollDocTo(route.anchor, false);
    announce(route, outline, { title: p.title, source: p.pubName || "Substack" });
  }

  /* Shtetl-Optimized (js/aaronson.js): the blog's index (searchable, with category and year
     filters), or one post with its comments folded away behind a button. The sidebar lists
     the latest posts (the pager follows it), with the open post's contents. */
  function showAaronsonChrome(title, url) {
    const AA = window.ReaderAaronson;
    document.body.classList.remove("view-catalog");
    document.body.classList.add("view-repo");
    els.catalog.hidden = true;
    els.repo.hidden = false;
    els.githubLink.hidden = !url;
    if (url) els.githubLink.href = url;
    els.githubLink.textContent = "Open on scottaaronson.blog";
    els.crumb.innerHTML = title
      ? '<a class="crumb-up" href="' + escapeHtml(AA.hashForIndex({})) + '">' + escapeHtml(AA.name) + '</a><span class="sep">/</span>' +
        '<span class="here">' + escapeHtml(title) + "</span>"
      : '<span class="here">' + escapeHtml(AA.name) + "</span>";
    $("sidebarTitle").textContent = AA.name;
    $("sidebarMeta").textContent = "scottaaronson.blog";
    if (els.folderTools) els.folderTools.hidden = true;
    els.truncated.hidden = true;
    els.jumpInputBar.value = url || "";
  }

  function renderAaronsonList(arc, current, outline, nb) {
    els.fileList.innerHTML = ReaderAaronson.sidebarHtml(arc, current, outline, nb);
    ReaderAaronson.wireSidebar(els.fileList);
    const active = els.fileList.querySelector(".file-link.active");
    if (active && active.scrollIntoView) active.scrollIntoView({ block: "nearest" });
  }

  function aaronsonError(title, err, url) {
    showArticleMessage(title, (err && err.message) || "Couldn\u2019t load it from scottaaronson.blog.", "error");
    const more = document.createElement("p");
    const link = document.createElement("a");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Open it on scottaaronson.blog";
    more.appendChild(link);
    const box = els.article.querySelector(".article-msg");
    if (box) box.appendChild(more);
    state.renderedDoc = "";
    showStatus("");
  }

  async function renderAaronson(route) {
    const AA = window.ReaderAaronson;
    state.meta = null;
    state.files = [];
    state.framed = false;
    state.aaronsonComments = null;
    const later = function (promise, ms) {
      return Promise.race([promise, new Promise(function (r) { setTimeout(r, ms, null); })]);
    };
    if (!route.id) {
      const filters = { cat: route.cat, year: route.year, q: route.q };
      showAaronsonChrome("", AA.blogUrl());
      setTitle([AA.name, "Reader"]);
      els.fileList.innerHTML = "";
      showStatus("Loading the index from scottaaronson.blog\u2026");
      const results = await Promise.all([AA.archive(filters), AA.categories(), AA.archive({})]);
      if (state.route !== route) return;
      const arc = results[0];
      const latest = results[2];
      if (!arc.items.length && arc.error) {
        renderAaronsonList(latest.items.length ? latest : null, null, null, null);
        aaronsonError(AA.name, { message: arc.error }, AA.blogUrl());
        announce(route, null, { title: AA.name, source: AA.name });
        return;
      }
      renderAaronsonList(latest, null, null, null);
      els.article.innerHTML = "";
      els.article.appendChild(AA.indexView(arc, results[1], {
        onFilters: function (f) {
          /* The filters live in the address (no new history entry, no re-render). */
          if (state.route !== route) return;
          if (history.replaceState) history.replaceState(null, "", AA.hashForIndex(f));
        },
        onMore: function () {
          if (state.route === route) renderAaronsonList(AA.archiveFor({}) || latest, null, null, null);
        }
      }));
      state.renderedDoc = docKey(route);
      showStatus(arc.from === "stale" ? "Offline: showing the list from your last visit." : "");
      els.repo.scrollTop = 0;
      announce(route, null, { title: AA.name, source: AA.name });
      return;
    }
    showAaronsonChrome("Post " + route.id, AA.postUrl(route.id));
    setTitle([AA.name, "Reader"]);
    els.fileList.innerHTML = "";
    showStatus("Loading the post from scottaaronson.blog\u2026");
    const latestP = AA.archive({});
    let page;
    try {
      page = await AA.render(route.id);
    } catch (err) {
      if (state.route !== route) return;
      const arc = await later(latestP, 3000);
      if (state.route !== route) return;
      renderAaronsonList(arc && arc.items.length ? arc : null, null, null, null);
      aaronsonError("Couldn\u2019t open the post", err, AA.postUrl(route.id));
      announce(route, null, { title: AA.name, source: AA.name });
      return;
    }
    if (state.route !== route) return; /* navigated away meanwhile */
    const p = page.post;
    showAaronsonChrome(p.title, p.url);
    setTitle([p.title, AA.name, "Reader"]);
    els.article.innerHTML = "";
    const body = document.createElement("div");
    body.className = "markdown-body doc-html doc-web doc-aaronson";
    while (page.wrap.firstChild) body.appendChild(page.wrap.firstChild);
    const comments = AA.commentsSection(p);
    body.appendChild(comments.el);
    els.article.appendChild(body);
    state.aaronsonComments = comments;
    if (window.ReaderInk) ReaderInk.scan(body);
    ReaderDoc.fitMath(body);
    let outline = null;
    try {
      outline = ReaderDoc.outline(body);
    } catch (e) {
      outline = null;
    }
    const arc = await later(latestP, 4000);
    if (state.route !== route) return;
    const listed = !!(arc && arc.items.some(function (i) { return i.id === p.id; }));
    let nb = null;
    if (!listed) {
      const nbP = AA.neighbors(p);
      nb = await later(nbP, 3000);
      if (!nb) {
        nbP.then(function (n) {
          if (state.route === route && state.renderedDoc === docKey(route)) renderAaronsonList(arc, p, outline, n);
        });
      }
    }
    if (state.route !== route) return;
    renderAaronsonList(arc, p, outline, nb);
    if (!arc) {
      latestP.then(function (a) {
        if (state.route === route && state.renderedDoc === docKey(route)) renderAaronsonList(a, p, outline, nb);
      });
    }
    state.renderedDoc = docKey(route);
    showStatus(page.from === "stale" ? "Offline: showing the copy from your last visit." : "");
    /* A link to one comment: its thread is folded away, so open it first. */
    if (/^comment-\d+$/.test(route.anchor || "")) {
      await comments.whenBuilt();
      if (state.route !== route) return;
    }
    scrollDocTo(route.anchor, false);
    announce(route, outline, { title: p.title, source: AA.name });
  }

  /* Gemini shared reports and conversations (js/gemini.js): the sidebar holds the
     document's table of contents. */
  function showGeminiChrome(route, title, url) {
    document.body.classList.remove("view-catalog");
    document.body.classList.add("view-repo");
    els.catalog.hidden = true;
    els.repo.hidden = false;
    els.githubLink.hidden = false;
    els.githubLink.href = url;
    els.githubLink.textContent = "Open on Gemini";
    els.crumb.innerHTML =
      '<a class="crumb-up" href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer">Gemini</a>' +
      '<span class="sep">/</span><span class="here">' + escapeHtml(title) + "</span>";
    $("sidebarTitle").textContent = "Contents";
    $("sidebarMeta").textContent = "gemini.google.com";
    if (els.folderTools) els.folderTools.hidden = true;
    els.truncated.hidden = true;
    els.jumpInputBar.value = url;
  }

  function renderGeminiToc(route, outline) {
    const GM = window.ReaderGemini;
    els.fileList.innerHTML = (outline || [])
      .map(function (o) {
        return (
          '<li class="toc-item" style="--depth:' + Math.max(0, o.level - 1) + '"><a class="file-link" href="' +
          GM.hashForRoute(route, o.id) + '">' + escapeHtml(o.text) + "</a></li>"
        );
      })
      .join("");
  }

  function geminiError(title, err, url, route) {
    const GM = window.ReaderGemini;
    showArticleMessage(title, (err && err.message) || "Couldn\u2019t load this Gemini shared report.", "error");
    const box = els.article.querySelector(".article-msg");
    if (box) {
      const more = document.createElement("p");
      const link = document.createElement("a");
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "Open it on Gemini";
      more.appendChild(link);
      box.appendChild(more);
      if (err && err.geminiPasteable && GM && GM.pasteBox) {
        box.appendChild(GM.pasteBox(route, function () {
          state.renderedDoc = "";
          onRoute();
        }));
      }
    }
    state.renderedDoc = "";
    showStatus("");
  }

  async function renderGemini(route) {
    const GM = window.ReaderGemini;
    const origUrl = GM.shareUrl(route);
    state.meta = null;
    state.files = [];
    state.framed = false;
    showGeminiChrome(route, "Shared report", origUrl);
    setTitle(["Gemini", "Reader"]);
    els.fileList.innerHTML = "";
    showStatus("Loading shared report from Gemini\u2026");

    let page;
    try {
      page = await GM.render(route);
    } catch (err) {
      if (state.route !== route) return;
      geminiError("Couldn\u2019t open the Gemini report", err, origUrl, route);
      announce(route, null, { title: "Gemini", source: "Gemini" });
      return;
    }
    if (state.route !== route) return; /* navigated away meanwhile */

    /* Short share.gemini.google / g.co link resolved to canonical share ID:
       canonicalize the URL so bookmarks, favorites and resume share one address. */
    if (!route.id && page.canonicalId) {
      redirectTo(GM.hashFor(page.canonicalId, route.anchor));
      return;
    }

    showGeminiChrome(route, page.title, page.url || origUrl);
    setTitle([page.title, "Gemini", "Reader"]);
    els.article.innerHTML = "";
    const body = document.createElement("div");
    body.className = "markdown-body doc-html doc-web doc-gemini";
    while (page.wrap.firstChild) body.appendChild(page.wrap.firstChild);
    els.article.appendChild(body);
    if (window.ReaderInk) ReaderInk.scan(body);
    ReaderDoc.fitMath(body);
    let outline = null;
    try {
      outline = ReaderDoc.outline(body);
    } catch (e) {
      outline = null;
    }
    renderGeminiToc(route, outline);
    state.renderedDoc = docKey(route);
    showStatus(page.from === "stale" ? "Offline: showing the copy from your last visit." : "");
    scrollDocTo(route.anchor, false);
    announce(route, outline, { title: page.title, source: "Gemini" });
  }

  /* Local file opened from the user's device (js/local.js). */
  function showLocalChrome(title, metaLabel) {
    document.body.classList.remove("view-catalog");
    document.body.classList.add("view-repo");
    els.catalog.hidden = true;
    els.repo.hidden = false;
    els.githubLink.hidden = true;
    els.crumb.innerHTML =
      '<a class="crumb-up" href="#/">Device</a><span class="sep">/</span><span class="here">' +
      escapeHtml(title) + "</span>";
    $("sidebarTitle").textContent = "Contents";
    $("sidebarMeta").textContent = metaLabel || "From this device";
    if (els.folderTools) els.folderTools.hidden = true;
    els.truncated.hidden = true;
    els.jumpInputBar.value = "";
  }

  function renderLocalToc(id, outline) {
    els.fileList.innerHTML = (outline || [])
      .map(function (o) {
        return (
          '<li class="toc-item" style="--depth:' + Math.max(0, o.level - 1) + '"><a class="file-link" href="' +
          ReaderLocal.hashFor(id, o.id) + '">' + escapeHtml(o.text) + "</a></li>"
        );
      })
      .join("");
  }

  async function renderLocal(route) {
    const L = window.ReaderLocal;
    state.meta = null;
    state.files = [];
    state.framed = false;
    showLocalChrome("Local file", "From this device");
    setTitle(["Local file", "Reader"]);
    els.fileList.innerHTML = "";
    showStatus("Opening file from device\u2026");

    let page;
    try {
      page = await L.render(route.id);
    } catch (err) {
      if (state.route !== route) return;
      showArticleMessage("Couldn\u2019t open this file", (err && err.message) || "This file isn\u2019t available on this device.", "error");
      const box = els.article.querySelector(".article-msg");
      if (box) {
        const p = document.createElement("p");
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "gm-paste-btn";
        btn.textContent = "Open a file from this device";
        btn.addEventListener("click", function () { L.pickFile(); });
        p.appendChild(btn);
        box.appendChild(p);
      }
      state.renderedDoc = "";
      showStatus("");
      announce(route, null, { title: "Local file", source: "This device" });
      return;
    }
    if (state.route !== route) return;

    const framed = page.wrap.hasAttribute("data-doc-framed");
    showLocalChrome(page.title, page.metaLabel);
    setTitle([page.title, "This device", "Reader"]);
    els.article.innerHTML = "";
    const body = document.createElement("div");
    body.className = "markdown-body doc-local" + (page.kind === "html" ? " doc-html" : "") + (framed ? " doc-framed" : "");
    while (page.wrap.firstChild) body.appendChild(page.wrap.firstChild);
    els.article.appendChild(body);
    state.framed = framed;
    if (!framed && window.ReaderInk) ReaderInk.scan(body);
    if (!framed) ReaderDoc.fitMath(body);
    let outline = null;
    try {
      outline = framed ? JSON.parse(page.wrap.getAttribute("data-doc-outline") || "null") : ReaderDoc.outline(body);
    } catch (e) {
      outline = null;
    }
    renderLocalToc(route.id, outline);
    state.renderedDoc = docKey(route);
    showStatus("");
    scrollDocTo(route.anchor, false);
    announce(route, outline, { title: page.title, source: "This device" });
  }

  async function renderWiki(route) {
    const title = route.title.replace(/_/g, " ");
    state.meta = null;
    state.files = [];
    showWikiChrome(route.lang, title, ReaderWiki.articleUrl(route.lang, title));
    els.fileList.innerHTML = "";
    setTitle([title, "Wikipedia", "Reader"]);
    showStatus("Loading " + title + " from Wikipedia…");
    const article = await ReaderWiki.render(route.lang, title);
    if (state.route !== route) return; /* navigated away meanwhile */
    showWikiChrome(route.lang, article.heading, article.url);
    renderWikiToc(route.lang, article.title, article.heading, article.sections);
    setTitle([article.heading, "Wikipedia", "Reader"]);
    els.article.innerHTML = "";
    const body = document.createElement("div");
    body.className = "markdown-body doc-html doc-wiki";
    while (article.wrap.firstChild) body.appendChild(article.wrap.firstChild);
    els.article.appendChild(body);
    state.framed = false;
    if (window.ReaderInk) ReaderInk.scan(body);
    ReaderDoc.fitMath(body);
    ReaderDoc.lazySections(body);
    /* Redirects (e.g. "Maxwell equations") settle on the article's own title. */
    const canonical = { view: "wiki", lang: route.lang, title: article.title };
    if (docKey(canonical) !== docKey(route) && history.replaceState) {
      history.replaceState(null, "", ReaderWiki.hashFor(route.lang, article.title, route.anchor));
      state.route = Object.assign({}, route, { title: article.title });
    }
    state.renderedDoc = docKey(canonical);
    showStatus("");
    scrollDocTo(route.anchor, false);
    announce(state.route, null, { title: article.heading, source: "Wikipedia" });
  }

  async function onRoute() {
    const route = parseHash();
    const previous = state.route;
    state.route = route;
    setSidebar(false);

    try {
      if (route.view === "catalog" || route.view === "group") {
        state.scopedFolder = "";
        state.renderedDoc = "";
        renderCatalog();
        announce(route, null);
        return;
      }

      /* Same document, different #anchor: just scroll. */
      if (
        (route.view === "file" || route.view === "wiki" || route.view === "web" || route.view === "raypeat" || route.view === "substack" || (route.view === "aaronson" && route.id) || route.view === "gemini" || route.view === "local") &&
        previous &&
        previous.view === route.view &&
        state.renderedDoc === docKey(route)
      ) {
        if (route.view === "aaronson" && /^comment-\d+$/.test(route.anchor || "") && state.aaronsonComments) {
          /* A comment is inside the folded-away thread: open it first. */
          state.aaronsonComments.whenBuilt().then(function () {
            if (state.route === route) scrollDocTo(route.anchor, true);
          });
          return;
        }
        scrollDocTo(route.anchor, true);
        return;
      }
      state.renderedDoc = "";

      if (route.view === "wiki") {
        state.scopedFolder = "";
        await renderWiki(route);
        return;
      }
      if (route.view === "web") {
        state.scopedFolder = "";
        await renderWeb(route);
        return;
      }
      if (route.view === "raypeat") {
        state.scopedFolder = "";
        await renderRayPeat(route);
        return;
      }
      if (route.view === "substack") {
        state.scopedFolder = "";
        await renderSubstack(route);
        return;
      }
      if (route.view === "aaronson") {
        state.scopedFolder = "";
        await renderAaronson(route);
        return;
      }
      if (route.view === "gemini") {
        state.scopedFolder = "";
        await renderGemini(route);
        return;
      }
      if (route.view === "local") {
        state.scopedFolder = "";
        await renderLocal(route);
        return;
      }

      if (route.view === "repo") {
        state.scopedFolder = route.folder || "";
      } else if (state.scopedFolder && !pathIsUnder(route.path, state.scopedFolder)) {
        state.scopedFolder = "";
      }

      const folderFilter = route.folder || state.scopedFolder || "";
      const meta = await loadRepo(route.owner, route.repo, folderFilter, route.path);
      if (folderFilter) state.scopedFolder = meta.root;
      const folder = folderFilter ? meta.root : "";
      showRepoChrome(meta, route.path || "", folder);
      renderFileList(route.path || "", folder);

      if (route.view === "repo") {
        const heading =
          folder && folder !== meta.catalogRoot ? folder.split("/").pop() : meta.title;
        setTitle([heading, meta.title, "Reader"]);
        if (!state.files.length) {
          showArticleMessage(
            heading,
            "No Markdown or HTML files showed up under " +
              (meta.root ? '"' + meta.root + '"' : "the repo root") +
              "."
          );
          return;
        }
        renderRepoLanding(meta, folder, heading);
        announce(route, null);
        return;
      }

      setTitle([relativePath(route.path, meta.root), meta.title, "Reader"]);
      showStatus("Loading " + relativePath(route.path, meta.root) + "…");
      const text = await ReaderGitHub.fetchText(
        meta.owner,
        meta.repo,
        meta.branch,
        route.path
      );
      const kind = ReaderDoc.docKind(route.path);
      const renderer = kind === "html" ? ReaderHTML : ReaderMarkdown;
      const rendered = await renderer.render(text, {
        owner: meta.owner,
        repo: meta.repo,
        branch: meta.branch,
        path: route.path
      });
      if (state.route !== route) return; /* navigated away meanwhile */
      const docTitle = rendered.getAttribute("data-doc-title");
      if (docTitle) setTitle([docTitle, meta.title, "Reader"]);
      const framed = rendered.hasAttribute("data-doc-framed");
      els.article.innerHTML = "";
      const body = document.createElement("div");
      body.className = "markdown-body doc-" + kind + (framed ? " doc-framed" : "");
      while (rendered.firstChild) body.appendChild(rendered.firstChild);
      els.article.appendChild(body);
      state.framed = framed;
      if (!framed && window.ReaderInk) ReaderInk.scan(body);
      if (!framed) ReaderDoc.fitMath(body);
      if (kind === "markdown") ReaderDoc.lazySections(body);
      state.renderedDoc = docKey(route);
      showStatus("");
      scrollDocTo(route.anchor, false);
      let outline = null;
      try {
        outline = framed
          ? JSON.parse(rendered.getAttribute("data-doc-outline") || "null")
          : ReaderDoc.outline(body);
      } catch (e) {
        outline = null;
      }
      announce(route, outline, {
        title: docTitle || relativePath(route.path, meta.root),
        source: meta.title || meta.owner + "/" + meta.repo
      });
    } catch (err) {
      console.error(err);
      showStatus("");
      if (state.route.view === "catalog" || state.route.view === "group") {
        els.repoList.innerHTML =
          '<p class="empty error">' + escapeHtml(err.message) + "</p>";
        return;
      }
      document.body.classList.remove("view-catalog");
      document.body.classList.add("view-repo");
      els.catalog.hidden = true;
      els.repo.hidden = false;
      showArticleMessage("Could not load this", err.message, "error");
      announce({ view: "error" }, null);
    }
  }

  async function init() {
    bind();
    try {
      await loadCatalog();
    } catch (err) {
      state.catalog = { title: "Reader", repos: [] };
      renderCatalog();
      els.repoList.innerHTML =
        '<p class="empty error">' + escapeHtml(err.message) + "</p>";
      return;
    }
    await onRoute();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
