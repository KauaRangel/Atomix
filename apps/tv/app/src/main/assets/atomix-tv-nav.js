/**
 * Atomix TV — navegação D-pad (referência Netflix Android TV)
 *
 * Linhas: header → hero → cada prateleira
 * ←→ na nav troca de página ao focar (sem OK)
 * ↓ do Início → Assistir; ↓ do Hero → cards (Hero sobe com scroll)
 */
(function () {
  if (window.__atomixTvNavV2) {
    try {
      if (typeof window.__atomixTvBoot === "function") window.__atomixTvBoot();
    } catch (e) {}
    return;
  }
  window.__atomixTvNav = true;
  window.__atomixTvNavV2 = true;

  var STYLE_ID = "atomix-tv-nav-style";
  if (!document.getElementById(STYLE_ID)) {
    var style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent =
      "html[data-client=tv] .shelf-arrow,html[data-client=tv] .continue-card-actions," +
      "html[data-client=tv] .menu-toggle,html[data-client=tv] .header-tools," +
      "html[data-client=tv] .watch-party{display:none!important}" +
      ".atomix-tv-focused{outline:none!important}" +
      ".atomix-tv-focused .media-card-image,.atomix-tv-focused .collection-tile-media{" +
      "transform:scale(1.08)!important;box-shadow:0 0 0 3px #fff,0 14px 32px rgba(0,0,0,.55)!important;" +
      "z-index:3;position:relative}" +
      ".hero-actions .atomix-tv-focused,.button-play.atomix-tv-focused,.button-info.atomix-tv-focused{" +
      "outline:3px solid #fff!important;outline-offset:4px!important;transform:scale(1.05)}" +
      ".search-toggle.atomix-tv-focused,.avatar-button.atomix-tv-focused{" +
      "outline:3px solid #fff!important;outline-offset:4px!important;border-radius:.65rem}" +
      "html[data-client=tv],html[data-client=tv] *{cursor:none!important}";
    (document.head || document.documentElement).appendChild(style);
  }

  try {
    document.documentElement.setAttribute("data-client", "tv");
    document.documentElement.classList.add("is-tv-client");
  } catch (e) {}

  var memory = {};
  var current = null;
  var navTimer = null;

  function visible(el) {
    if (!el || !el.getBoundingClientRect) return false;
    var r = el.getBoundingClientRect();
    if (r.width < 6 || r.height < 6) return false;
    var cs = window.getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") return false;
    if (el.closest("[aria-hidden='true'],[disabled],.shelf-arrow,.is-preview,.logo")) return false;
    return true;
  }

  function qsa(sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  }

  function headerItems() {
    var out = [];
    var avatar = document.querySelector(".tv-header-left .avatar-button, .site-header .avatar-button");
    if (avatar && visible(avatar)) out.push(avatar);
    var search = document.querySelector(".tv-header-center .search-toggle, .site-header .search-toggle");
    if (search && visible(search)) out.push(search);
    qsa(".tv-header-center .atomix-gooey-nav a, .main-nav .atomix-gooey-nav a, .main-nav a").forEach(function (a) {
      if (visible(a) && out.indexOf(a) < 0) out.push(a);
    });
    return out;
  }

  function heroItems() {
    return qsa(".hero-actions .button-play, .hero-actions .button-info, .hero-actions a, .hero-actions button").filter(
      visible,
    );
  }

  function shelfCards(shelf) {
    return qsa("a.media-card-link, a.collection-tile", shelf).filter(visible);
  }

  function buildRows() {
    var rows = [];
    var header = headerItems();
    if (header.length) rows.push({ id: "header", items: header, kind: "header" });
    var hero = heroItems();
    if (hero.length) rows.push({ id: "hero", items: hero, kind: "hero" });
    qsa(".shelf").forEach(function (shelf, i) {
      var items = shelfCards(shelf);
      if (items.length) rows.push({ id: shelf.id || "shelf-" + i, items: items, kind: "shelf" });
    });
    return rows;
  }

  function findInicio(rows) {
    if (!rows.length || rows[0].kind !== "header") return null;
    var items = rows[0].items;
    for (var i = 0; i < items.length; i++) {
      var a = items[i];
      if (a.tagName === "A") {
        try {
          var path = new URL(a.href, location.href).pathname;
          if (path === "/" || /in[ií]cio/i.test(a.textContent || "")) return { row: 0, col: i };
        } catch (e) {}
      }
    }
    // Fallback: primeiro link de nav (pula avatar e busca)
    for (var j = 0; j < items.length; j++) {
      if (items[j].tagName === "A" && items[j].closest(".atomix-gooey-nav, .main-nav")) {
        return { row: 0, col: j };
      }
    }
    return { row: 0, col: Math.min(2, items.length - 1) };
  }

  function findLocation(el) {
    var rows = buildRows();
    for (var r = 0; r < rows.length; r++) {
      var c = rows[r].items.indexOf(el);
      if (c >= 0) return { rows: rows, row: r, col: c };
    }
    if (el && el.closest) {
      var parent = el.closest("a, button");
      if (parent && parent !== el) return findLocation(parent);
    }
    return { rows: rows, row: -1, col: -1 };
  }

  function headerHeight() {
    var h = document.querySelector(".site-header");
    return h ? h.getBoundingClientRect().height : 72;
  }

  function scrollForShelves() {
    var first = document.querySelector(".shelf");
    if (!first) return;
    var top = first.getBoundingClientRect().top + window.scrollY - headerHeight() - 12;
    window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }

  function scrollForHero() {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function scrollCardIntoShelf(el) {
    var track = el.closest && el.closest(".shelf-track");
    if (!track) return;
    var er = el.getBoundingClientRect();
    var tr = track.getBoundingClientRect();
    var targetLeft = er.left - tr.left + track.scrollLeft - tr.width * 0.28;
    track.scrollTo({ left: Math.max(0, targetLeft), behavior: "smooth" });
  }

  function markFocused(el) {
    qsa(".atomix-tv-focused").forEach(function (n) {
      n.classList.remove("atomix-tv-focused");
    });
    if (!el) return;
    el.classList.add("atomix-tv-focused");
    try {
      el.focus({ preventScroll: true });
    } catch (e) {
      try {
        el.focus();
      } catch (e2) {}
    }
    current = el;
  }

  /** Nav principal: só focar já muda de página (sem OK). */
  function maybeAutoNavigate(el) {
    if (!el || el.tagName !== "A") return;
    if (!el.closest(".atomix-gooey-nav, .main-nav")) return;
    try {
      var url = new URL(el.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname) return;
      if (navTimer) clearTimeout(navTimer);
      navTimer = setTimeout(function () {
        el.click();
      }, 40);
    } catch (e) {}
  }

  function focusAt(rows, row, col, opts) {
    opts = opts || {};
    if (!rows.length) return;
    row = Math.max(0, Math.min(row, rows.length - 1));
    var items = rows[row].items;
    if (!items.length) return;
    var remembered = memory[rows[row].id];
    if (typeof remembered === "number" && col < 0) col = remembered;
    if (col < 0) col = 0;
    col = Math.max(0, Math.min(col, items.length - 1));
    memory[rows[row].id] = col;
    var el = items[col];
    markFocused(el);

    if (rows[row].kind === "shelf") {
      scrollForShelves();
      try {
        el.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
      } catch (e) {}
      scrollCardIntoShelf(el);
    } else if (rows[row].kind === "hero") {
      scrollForHero();
    } else if (rows[row].kind === "header") {
      scrollForHero();
      if (!opts.skipNav) maybeAutoNavigate(el);
    }
  }

  function move(dir) {
    var loc = findLocation(current || document.activeElement);
    var rows = loc.rows;
    if (!rows.length) return;
    var row = loc.row;
    var col = loc.col;
    if (row < 0) {
      var ini = findInicio(rows);
      if (ini) focusAt(rows, ini.row, ini.col, { skipNav: true });
      else focusAt(rows, 0, 0, { skipNav: true });
      return;
    }

    if (dir === "left") {
      if (col > 0) focusAt(rows, row, col - 1);
      return;
    }
    if (dir === "right") {
      if (col < rows[row].items.length - 1) focusAt(rows, row, col + 1);
      return;
    }
    if (dir === "up") {
      if (row > 0) {
        var prev = row - 1;
        // Da 1ª prateleira sobe pro Hero (Assistir), não pro meio da nav
        if (rows[row].kind === "shelf" && rows[prev] && rows[prev].kind === "hero") {
          focusAt(rows, prev, 0);
        } else if (rows[row].kind === "hero") {
          var iniUp = findInicio(rows);
          focusAt(rows, iniUp ? iniUp.row : prev, iniUp ? iniUp.col : -1, { skipNav: true });
        } else {
          focusAt(rows, prev, -1, { skipNav: rows[prev].kind === "header" });
        }
      }
      return;
    }
    if (dir === "down") {
      if (row < rows.length - 1) {
        var next = row + 1;
        if (rows[row].kind === "header") {
          // Prefer Assistir (índice 0 do hero)
          focusAt(rows, next, 0);
        } else if (rows[row].kind === "hero") {
          focusAt(rows, next, 0);
        } else {
          focusAt(rows, next, -1);
        }
      }
    }
  }

  function dirFromEvent(e) {
    var k = e.key;
    var c = e.keyCode || e.which;
    if (k === "ArrowLeft" || c === 37) return "left";
    if (k === "ArrowRight" || c === 39) return "right";
    if (k === "ArrowUp" || c === 38) return "up";
    if (k === "ArrowDown" || c === 40) return "down";
    return null;
  }

  function isTyping(el) {
    if (!el || !el.tagName) return false;
    var t = el.tagName;
    return t === "INPUT" || t === "TEXTAREA" || t === "SELECT" || el.isContentEditable;
  }

  function onKeyDown(e) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (isTyping(e.target)) return;
    var dir = dirFromEvent(e);
    if (dir) {
      e.preventDefault();
      e.stopPropagation();
      move(dir);
      return;
    }
    var c = e.keyCode || e.which;
    if (e.key === "Enter" || c === 13 || c === 23) {
      var el = current || document.activeElement;
      if (el && el.click && !isTyping(el)) {
        // Nav já navega no foco — Enter só para busca/avatar/hero/cards
        if (el.closest && el.closest(".atomix-gooey-nav, .main-nav") && el.tagName === "A") {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        el.click();
      }
    }
  }

  function bootFocus() {
    var rows = buildRows();
    if (!rows.length) return;
    var ini = findInicio(rows);
    if (ini) focusAt(rows, ini.row, ini.col, { skipNav: true });
    else focusAt(rows, 0, 0, { skipNav: true });
  }

  window.__atomixTvBoot = bootFocus;

  document.addEventListener("keydown", onKeyDown, true);

  var tries = 0;
  var timer = setInterval(function () {
    tries++;
    var rows = buildRows();
    var hasHeader = rows.some(function (r) {
      return r.kind === "header";
    });
    if ((hasHeader && rows[0].items.length >= 2) || tries > 50) {
      clearInterval(timer);
      if (!current || !document.body.contains(current)) bootFocus();
    }
  }, 200);

  var lastHref = location.href;
  setInterval(function () {
    if (location.href !== lastHref) {
      lastHref = location.href;
      current = null;
      setTimeout(function () {
        var rows = buildRows();
        // Mantém foco no item de nav da página atual
        if (rows[0] && rows[0].kind === "header") {
          for (var i = 0; i < rows[0].items.length; i++) {
            var a = rows[0].items[i];
            if (a.tagName !== "A") continue;
            try {
              if (new URL(a.href, location.href).pathname === location.pathname) {
                focusAt(rows, 0, i, { skipNav: true });
                return;
              }
            } catch (e) {}
          }
        }
        bootFocus();
      }, 450);
    }
  }, 350);
})();
