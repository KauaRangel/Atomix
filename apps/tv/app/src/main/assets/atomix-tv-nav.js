/**
 * Navegação D-pad tipo Netflix / Spotify TV:
 * ←→ muda card na mesma prateleira; ↑↓ muda de prateleira (com memória de coluna).
 * Injetado pelo app para funcionar mesmo se o site ainda não tiver o script React.
 */
(function () {
  if (window.__atomixTvNav) return;
  window.__atomixTvNav = true;

  var STYLE_ID = "atomix-tv-nav-style";
  if (!document.getElementById(STYLE_ID)) {
    var style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent =
      "html[data-client=tv] .shelf-arrow{display:none!important}" +
      "html[data-client=tv] .continue-card-actions{display:none!important}" +
      ".atomix-tv-focused{outline:none!important}" +
      ".atomix-tv-focused .media-card-image," +
      ".atomix-tv-focused .collection-tile-media," +
      "a.atomix-tv-focused.button," +
      "button.atomix-tv-focused{" +
      "transform:scale(1.08)!important;" +
      "box-shadow:0 0 0 3px #6eb6ff,0 14px 32px rgba(0,0,0,.5)!important;" +
      "transition:transform .12s ease,box-shadow .12s ease!important;" +
      "z-index:3;position:relative}" +
      ".atomix-tv-focused.nav-link," +
      ".atomix-tv-focused.search-toggle," +
      ".atomix-tv-focused.avatar-button{" +
      "outline:3px solid #6eb6ff!important;outline-offset:4px!important}";
    (document.head || document.documentElement).appendChild(style);
  }

  try {
    document.documentElement.setAttribute("data-client", "tv");
    document.documentElement.classList.add("is-tv-client");
  } catch (e) {}

  /** @type {Record<string, number>} */
  var memory = {};
  var current = null;
  var rowId = null;

  function visible(el) {
    if (!el || !el.getBoundingClientRect) return false;
    var r = el.getBoundingClientRect();
    if (r.width < 6 || r.height < 6) return false;
    var cs = window.getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0")
      return false;
    if (el.closest("[aria-hidden='true'],[disabled],.shelf-arrow,.is-preview"))
      return false;
    return true;
  }

  function qsa(sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  }

  function headerItems() {
    return qsa(
      ".main-nav a, .atomix-gooey-nav a, a.nav-link, .search-toggle, .avatar-button, .mobile-nav a.nav-link",
    ).filter(visible);
  }

  function heroItems() {
    return qsa(".hero-actions a, .hero-actions button, .button-play, .button-info, .hero-sound").filter(
      visible,
    );
  }

  function shelfRows() {
    return qsa(".shelf").filter(function (shelf) {
      return shelfCards(shelf).length > 0;
    });
  }

  function shelfCards(shelf) {
    return qsa("a.media-card-link, a.collection-tile", shelf).filter(visible);
  }

  /**
   * Linhas: header → hero → cada .shelf (como no modelo Netflix: row + coluna).
   * @returns {{id:string, items:HTMLElement[]}[]}
   */
  function buildRows() {
    var rows = [];
    var header = headerItems();
    if (header.length) rows.push({ id: "header", items: header });
    var hero = heroItems();
    if (hero.length) rows.push({ id: "hero", items: hero });
    shelfRows().forEach(function (shelf, i) {
      var id = shelf.id || "shelf-" + i;
      rows.push({ id: id, items: shelfCards(shelf) });
    });
    // Fallback: qualquer card solto
    if (rows.length === 0) {
      var all = qsa("a.media-card-link, a, button").filter(visible);
      if (all.length) rows.push({ id: "all", items: all });
    }
    return rows;
  }

  function findLocation(el) {
    var rows = buildRows();
    for (var r = 0; r < rows.length; r++) {
      var c = rows[r].items.indexOf(el);
      if (c >= 0) return { rows: rows, row: r, col: c };
    }
    // Foco em filho → sobe
    if (el && el.closest) {
      var parent = el.closest("a.media-card-link, a.collection-tile, a, button");
      if (parent && parent !== el) return findLocation(parent);
    }
    return { rows: rows, row: -1, col: -1 };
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
    // Scroll vertical da página
    try {
      el.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
    } catch (e3) {
      el.scrollIntoView(true);
    }
    // Scroll horizontal da prateleira — pivot ~30% da esquerda (Android TV BringIntoView)
    var track = el.closest && el.closest(".shelf-track");
    if (track) {
      var er = el.getBoundingClientRect();
      var tr = track.getBoundingClientRect();
      var targetLeft = er.left - tr.left + track.scrollLeft - tr.width * 0.28;
      track.scrollTo({ left: Math.max(0, targetLeft), behavior: "smooth" });
    }
    current = el;
  }

  function focusAt(rows, row, col) {
    if (!rows.length) return;
    row = Math.max(0, Math.min(row, rows.length - 1));
    var items = rows[row].items;
    if (!items.length) return;
    // Memória de coluna por prateleira (focusRestorer)
    var remembered = memory[rows[row].id];
    if (typeof remembered === "number" && col < 0) {
      col = remembered;
    }
    if (col < 0) col = 0;
    col = Math.max(0, Math.min(col, items.length - 1));
    memory[rows[row].id] = col;
    rowId = rows[row].id;
    markFocused(items[col]);
  }

  function move(dir) {
    var loc = findLocation(current || document.activeElement);
    var rows = loc.rows;
    if (!rows.length) return;

    var row = loc.row;
    var col = loc.col;
    if (row < 0) {
      focusAt(rows, rows.length > 1 ? 1 : 0, 0);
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
      if (row > 0) focusAt(rows, row - 1, -1);
      return;
    }
    if (dir === "down") {
      if (row < rows.length - 1) focusAt(rows, row + 1, -1);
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

    // OK / Enter / DPAD_CENTER
    var c = e.keyCode || e.which;
    if (e.key === "Enter" || c === 13 || c === 23) {
      var el = current || document.activeElement;
      if (el && el.click && !isTyping(el)) {
        e.preventDefault();
        el.click();
      }
    }
  }

  function bootFocus() {
    var rows = buildRows();
    if (!rows.length) return;
    // Começa no hero ou na 1ª prateleira — não no header
    var start = 0;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].id === "hero" || rows[i].id.indexOf("shelf") === 0 || rows[i].id !== "header") {
        if (rows[i].id !== "header") {
          start = i;
          break;
        }
      }
    }
    if (rows[0] && rows[0].id === "header" && rows.length > 1) start = 1;
    focusAt(rows, start, 0);
  }

  document.addEventListener("keydown", onKeyDown, true);

  var tries = 0;
  var timer = setInterval(function () {
    tries++;
    var rows = buildRows();
    var hasShelf = rows.some(function (r) {
      return r.id !== "header" && r.id !== "hero";
    });
    if (hasShelf || tries > 40) {
      clearInterval(timer);
      if (!current || !document.body.contains(current)) bootFocus();
    }
  }, 250);

  // Re-foco após navegação SPA (Next.js)
  var lastHref = location.href;
  setInterval(function () {
    if (location.href !== lastHref) {
      lastHref = location.href;
      current = null;
      setTimeout(bootFocus, 500);
      setTimeout(bootFocus, 1500);
    }
  }, 400);
})();
