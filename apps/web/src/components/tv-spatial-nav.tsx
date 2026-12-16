"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useIsTvClient } from "@/lib/use-client-mode";

/**
 * Navegação TV (espelha atomix-tv-nav.js do APK).
 * Modelo Netflix: header → hero → prateleiras; nav troca rota ao focar.
 */

type Dir = "left" | "right" | "up" | "down";
type RowKind = "header" | "hero" | "shelf";
type Row = { id: string; items: HTMLElement[]; kind: RowKind };

function visible(el: HTMLElement): boolean {
  if (el.closest("[aria-hidden='true'],[disabled],.shelf-arrow,.is-preview,.logo")) {
    return false;
  }
  const cs = window.getComputedStyle(el);
  if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) {
    return false;
  }
  const r = el.getBoundingClientRect();
  return r.width >= 6 && r.height >= 6;
}

function qs(sel: string, root: ParentNode = document): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(sel)).filter(visible);
}

function buildRows(): Row[] {
  const rows: Row[] = [];
  const header: HTMLElement[] = [];
  const avatar = document.querySelector<HTMLElement>(
    ".tv-header-left .avatar-button, .site-header .avatar-button",
  );
  if (avatar && visible(avatar)) header.push(avatar);
  const search = document.querySelector<HTMLElement>(
    ".tv-header-center .search-toggle, .site-header .search-toggle",
  );
  if (search && visible(search)) header.push(search);
  qs(".tv-header-center .atomix-gooey-nav a, .main-nav .atomix-gooey-nav a").forEach((a) => {
    if (!header.includes(a)) header.push(a);
  });
  if (header.length) rows.push({ id: "header", items: header, kind: "header" });

  const hero = qs(
    ".hero-actions .button-play, .hero-actions .button-info, .hero-actions a, .hero-actions button",
  );
  if (hero.length) rows.push({ id: "hero", items: hero, kind: "hero" });

  document.querySelectorAll<HTMLElement>(".shelf").forEach((shelf, i) => {
    const items = qs("a.media-card-link, a.collection-tile", shelf);
    if (items.length) rows.push({ id: shelf.id || `shelf-${i}`, items, kind: "shelf" });
  });
  return rows;
}

function findInicio(rows: Row[]): { row: number; col: number } | null {
  if (!rows[0] || rows[0].kind !== "header") return null;
  const items = rows[0].items;
  for (let i = 0; i < items.length; i++) {
    const a = items[i];
    if (a.tagName !== "A") continue;
    try {
      const path = new URL((a as HTMLAnchorElement).href, location.href).pathname;
      if (path === "/" || /in[ií]cio/i.test(a.textContent || "")) {
        return { row: 0, col: i };
      }
    } catch {
      /* ignore */
    }
  }
  for (let j = 0; j < items.length; j++) {
    if (items[j].tagName === "A" && items[j].closest(".atomix-gooey-nav, .main-nav")) {
      return { row: 0, col: j };
    }
  }
  return { row: 0, col: Math.min(2, items.length - 1) };
}

function headerHeight() {
  return document.querySelector(".site-header")?.getBoundingClientRect().height ?? 72;
}

function scrollForShelves() {
  const first = document.querySelector(".shelf");
  if (!first) return;
  const top =
    first.getBoundingClientRect().top + window.scrollY - headerHeight() - 12;
  window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
}

function scrollCardIntoShelf(el: HTMLElement) {
  const track = el.closest(".shelf-track");
  if (!(track instanceof HTMLElement)) return;
  const er = el.getBoundingClientRect();
  const tr = track.getBoundingClientRect();
  const targetLeft = er.left - tr.left + track.scrollLeft - tr.width * 0.28;
  track.scrollTo({ left: Math.max(0, targetLeft), behavior: "smooth" });
}

function markFocused(el: HTMLElement) {
  document.querySelectorAll(".atomix-tv-focused").forEach((n) => {
    n.classList.remove("atomix-tv-focused");
  });
  el.classList.add("atomix-tv-focused");
  el.focus({ preventScroll: true });
}

export function TvSpatialNav() {
  const isTv = useIsTvClient();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!isTv || window.__atomixTvNavV2 || window.__atomixTvNav) {
      return;
    }

    document.documentElement.classList.add("is-tv-client");
    document.documentElement.setAttribute("data-client", "tv");

    const memory: Record<string, number> = {};
    let current: HTMLElement | null = null;
    let navTimer: number | null = null;

    function findLocation(el: Element | null) {
      const rows = buildRows();
      if (el instanceof HTMLElement) {
        for (let r = 0; r < rows.length; r++) {
          const c = rows[r].items.indexOf(el);
          if (c >= 0) return { rows, row: r, col: c };
        }
        const parent = el.closest("a, button");
        if (parent instanceof HTMLElement && parent !== el) return findLocation(parent);
      }
      return { rows, row: -1, col: -1 };
    }

    function maybeAutoNavigate(el: HTMLElement) {
      if (el.tagName !== "A") return;
      if (!el.closest(".atomix-gooey-nav, .main-nav")) return;
      try {
        const url = new URL((el as HTMLAnchorElement).href, location.href);
        if (url.origin !== location.origin) return;
        if (url.pathname === pathname && url.search === location.search) return;
        if (navTimer != null) window.clearTimeout(navTimer);
        navTimer = window.setTimeout(() => {
          router.push(url.pathname + url.search);
        }, 40);
      } catch {
        /* ignore */
      }
    }

    function focusAt(rows: Row[], row: number, col: number, opts?: { skipNav?: boolean }) {
      if (!rows.length) return;
      row = Math.max(0, Math.min(row, rows.length - 1));
      const items = rows[row].items;
      if (!items.length) return;
      const remembered = memory[rows[row].id];
      if (typeof remembered === "number" && col < 0) col = remembered;
      if (col < 0) col = 0;
      col = Math.max(0, Math.min(col, items.length - 1));
      memory[rows[row].id] = col;
      const el = items[col];
      current = el;
      markFocused(el);

      if (rows[row].kind === "shelf") {
        scrollForShelves();
        el.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
        scrollCardIntoShelf(el);
      } else if (rows[row].kind === "hero" || rows[row].kind === "header") {
        window.scrollTo({ top: 0, behavior: "smooth" });
        if (rows[row].kind === "header" && !opts?.skipNav) maybeAutoNavigate(el);
      }
    }

    function move(dir: Dir) {
      const loc = findLocation(current ?? document.activeElement);
      const { rows } = loc;
      if (!rows.length) return;
      let { row, col } = loc;
      if (row < 0) {
        const ini = findInicio(rows);
        if (ini) focusAt(rows, ini.row, ini.col, { skipNav: true });
        else focusAt(rows, 0, 0, { skipNav: true });
        return;
      }
      if (dir === "left" && col > 0) focusAt(rows, row, col - 1);
      else if (dir === "right" && col < rows[row].items.length - 1) focusAt(rows, row, col + 1);
      else if (dir === "up" && row > 0) {
        const prev = row - 1;
        if (rows[row].kind === "shelf" && rows[prev]?.kind === "hero") {
          focusAt(rows, prev, 0);
        } else if (rows[row].kind === "hero") {
          const ini = findInicio(rows);
          focusAt(rows, ini?.row ?? prev, ini?.col ?? -1, { skipNav: true });
        } else {
          focusAt(rows, prev, -1, { skipNav: rows[prev].kind === "header" });
        }
      } else if (dir === "down" && row < rows.length - 1) {
        focusAt(rows, row + 1, 0);
      }
    }

    function onKeyDown(e: KeyboardEvent) {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.tagName === "SELECT" ||
          t.isContentEditable)
      ) {
        return;
      }
      const c = e.keyCode || e.which;
      let dir: Dir | null = null;
      if (e.key === "ArrowLeft" || c === 37) dir = "left";
      if (e.key === "ArrowRight" || c === 39) dir = "right";
      if (e.key === "ArrowUp" || c === 38) dir = "up";
      if (e.key === "ArrowDown" || c === 40) dir = "down";
      if (dir) {
        e.preventDefault();
        e.stopPropagation();
        move(dir);
        return;
      }
      if (e.key === "Enter" || c === 13 || c === 23) {
        const el = current ?? (document.activeElement as HTMLElement | null);
        if (!el?.click) return;
        if (el.closest(".atomix-gooey-nav, .main-nav") && el.tagName === "A") {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        el.click();
      }
    }

    function bootFocus() {
      const rows = buildRows();
      if (!rows.length) return;
      // Após navegação SPA, foca o item da rota atual
      if (rows[0]?.kind === "header") {
        for (let i = 0; i < rows[0].items.length; i++) {
          const a = rows[0].items[i];
          if (a.tagName !== "A") continue;
          try {
            if (new URL((a as HTMLAnchorElement).href, location.href).pathname === pathname) {
              focusAt(rows, 0, i, { skipNav: true });
              return;
            }
          } catch {
            /* ignore */
          }
        }
      }
      const ini = findInicio(rows);
      if (ini) focusAt(rows, ini.row, ini.col, { skipNav: true });
      else focusAt(rows, 0, 0, { skipNav: true });
    }

    window.addEventListener("keydown", onKeyDown, true);
    const t1 = window.setTimeout(bootFocus, 350);
    const t2 = window.setTimeout(bootFocus, 1200);

    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      if (navTimer != null) window.clearTimeout(navTimer);
    };
  }, [isTv, pathname, router]);

  return null;
}

declare global {
  interface Window {
    __atomixTvNav?: boolean;
    __atomixTvNavV2?: boolean;
  }
}
