(function () {
  function readCookie(name) {
    try {
      var parts = document.cookie.split(";");
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i].replace(/^\s+/, "");
        if (p.indexOf(name + "=") === 0) {
          return decodeURIComponent(p.slice(name.length + 1));
        }
      }
    } catch (e) {
      /* ignore */
    }
    return null;
  }

  function readPref(key) {
    try {
      var local = localStorage.getItem(key);
      if (local) return local;
    } catch (e) {
      /* ignore */
    }
    try {
      var session = sessionStorage.getItem(key);
      if (session) return session;
    } catch (e) {
      /* ignore */
    }
    return readCookie(key);
  }

  /* options.cookie === false: storage only (for values too big for a cookie). */
  function writePref(key, value, options) {
    try {
      localStorage.setItem(key, value);
    } catch (e) {
      /* ignore */
    }
    try {
      sessionStorage.setItem(key, value);
    } catch (e) {
      /* ignore */
    }
    if (options && options.cookie === false) return;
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

  window.ReaderPrefs = { read: readPref, write: writePref };

  var storedPalette = readPref("reader-palette");
  var storedTheme = readPref("reader-theme");
  var storedAccent = readPref("reader-accent");
  var storedTextAccent = readPref("reader-text-accent");
  var storedAlign = readPref("reader-align");
  var storedSidebar = readPref("reader-sidebar");
  var storedFont = readPref("reader-font");
  var storedSize = readPref("reader-text-size");
  var storedLh = readPref("reader-line-height");
  var storedMeasure = readPref("reader-text-width");
  var palette;
  var theme;
  var align;
  var sidebar;
  var validPalette = /^(amoled|obsidian|midnight|light)$/.test(storedPalette || "");
  var rememberedTheme = validPalette || storedTheme === "light" || storedTheme === "dark";

  if (validPalette) {
    palette = storedPalette;
    theme = palette === "light" ? "light" : "dark";
  } else if (storedTheme === "light" || storedTheme === "dark") {
    theme = storedTheme;
    palette = theme === "dark" ? "obsidian" : "light";
  } else {
    theme =
      window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
    palette = theme === "dark" ? "obsidian" : "light";
  }
  if (storedAlign === "left" || storedAlign === "right" || storedAlign === "center") {
    align = storedAlign;
  } else {
    align = "center";
  }
  if (storedSidebar === "collapsed" || storedSidebar === "expanded") {
    sidebar = storedSidebar;
  } else {
    sidebar = "expanded";
  }

  var root = document.documentElement;
  root.setAttribute("data-palette", palette);
  root.setAttribute("data-theme", theme);
  root.setAttribute("data-align", align);
  root.setAttribute("data-sidebar", sidebar);
  if (/^#[0-9a-f]{6}$/i.test(storedAccent || "")) {
    root.style.setProperty("--accent", storedAccent.toLowerCase());
    root.style.setProperty("--hover-border", storedAccent.toLowerCase());
  }
  if (/^#[0-9a-f]{6}$/i.test(storedTextAccent || "")) {
    root.style.setProperty("--accent-ink", storedTextAccent.toLowerCase());
  }
  /* Reading font (see css/doc.css), text size (0.85..1.5), line spacing, width. */
  if (/^(literata|sans|legible)$/.test(storedFont || "")) {
    root.setAttribute("data-font", storedFont);
  }
  var size = parseFloat(storedSize);
  if (size >= 0.85 && size <= 1.5 && size !== 1) {
    root.style.setProperty("--text-scale", String(size));
  }
  var lh = parseFloat(storedLh);
  if (lh >= 1.2 && lh <= 2.4 && Math.abs(lh - 1.75) > 0.005) {
    root.style.setProperty("--line-height", String(lh));
  }
  if (storedMeasure === "100%") {
    root.style.setProperty("--measure", "100%");
  } else {
    var measure = Math.round(parseFloat(storedMeasure));
    if (measure >= 20 && measure <= 80 && measure !== 46) {
      root.style.setProperty("--measure", measure + "rem");
    }
  }
  if (document.body) {
    document.body.classList.toggle("sidebar-collapsed", sidebar === "collapsed");
  }

  if (rememberedTheme) {
    writePref("reader-palette", palette);
    writePref("reader-theme", theme);
  }
  if (storedAlign === align) writePref("reader-align", align);
  if (storedSidebar === sidebar) writePref("reader-sidebar", sidebar);
})();
