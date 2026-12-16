"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useIsTvClient } from "@/lib/use-client-mode";

/**
 * Navegação D-pad no modo TV — modelo Netflix / Spotify:
 * ←→ card na mesma prateleira; ↑↓ muda de prateleira (com memória de coluna).
 * Refs: Android TV focus system, Spotify TV spatial nav, directional-navigation.
 *
 * O APK também injeta atomix-tv-nav.js; este componente cobre o browser ?client=tv.
 */

type Dir = "left" | "right" | "up" | "down";

type Row = { id: string; items: HTMLElement[] };

function visible(el: HTMLElement): boolean {
  if (el.closest("[aria-hidden='true'],[disabled],.shelf-arrow,.is-preview,.continue-card-action")) {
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
  const header = qs(
    ".main-nav a, .atomix-gooey-nav a, a.nav-link, .search-toggle, .avatar-button, .mobile-nav a.nav-link",
  );
  if (header.length) rows.push({ id: "header", items: header });

  const hero = qs(".hero-actions a, .hero-actions button, .button-play, .button-info, .hero-sound");
  if (hero.length) rows.push({ id: "hero", items: hero });

  document.querySelectorAll<HTMLElement>(".shelf").forEach((shelf, i) => {
    const items = qs("a.media-card-link, a.collection-tile", shelf);
    if (items.length) {
      rows.push({ id: shelf.id || `shelf-${i}`, items });
    }
  });

  if (rows.length === 0) {
    const all = qs("a.media-card-link, a, button");
    if (all.length) rows.push({ id: "all", items: all });
  }
  return rows;
}

function markFocused(el: HTMLElement) {
  document.querySelectorAll(".atomix-tv-focused").forEach((n) => {
    n.classList.remove("atomix-tv-focused");
  });
  el.classList.add("atomix-tv-focused");
  el.focus({ preventScroll: true });
  el.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
  const track = el.closest(".shelf-track");
  if (track instanceof HTMLElement) {
    const er = el.getBoundingClientRect();
    const tr = track.getBoundingClientRect();
    const targetLeft = er.left - tr.left + track.scrollLeft - tr.width * 0.28;
    track.scrollTo({ left: Math.max(0, targetLeft), behavior: "smooth" });
  }
}

export function TvSpatialNav() {
  const isTv = useIsTvClient();
  const pathname = usePathname();

  useEffect(() => {
    // Se o APK já injetou atomix-tv-nav.js, não duplica o listener
    if (!isTv || window.__atomixTvNav) {
      return;
    }

    document.documentElement.classList.add("is-tv-client");
    document.documentElement.setAttribute("data-client", "tv");

    const memory: Record<string, number> = {};
    let current: HTMLElement | null = null;

    function findLocation(el: Element | null): { rows: Row[]; row: number; col: number } {
      const rows = buildRows();
      if (el instanceof HTMLElement) {
        for (let r = 0; r < rows.length; r++) {
          const c = rows[r].items.indexOf(el);
          if (c >= 0) return { rows, row: r, col: c };
        }
        const parent = el.closest("a.media-card-link, a.collection-tile, a, button");
        if (parent instanceof HTMLElement && parent !== el) {
          return findLocation(parent);
        }
      }
      return { rows, row: -1, col: -1 };
    }

    function focusAt(rows: Row[], row: number, col: number) {
      if (!rows.length) return;
      row = Math.max(0, Math.min(row, rows.length - 1));
      const items = rows[row].items;
      if (!items.length) return;
      const remembered = memory[rows[row].id];
      if (typeof remembered === "number" && col < 0) col = remembered;
      if (col < 0) col = 0;
      col = Math.max(0, Math.min(col, items.length - 1));
      memory[rows[row].id] = col;
      current = items[col];
      markFocused(items[col]);
    }

    function move(dir: Dir) {
      const loc = findLocation(current ?? document.activeElement);
      const { rows } = loc;
      if (!rows.length) return;
      let { row, col } = loc;
      if (row < 0) {
        focusAt(rows, rows[0]?.id === "header" && rows.length > 1 ? 1 : 0, 0);
        return;
      }
      if (dir === "left" && col > 0) focusAt(rows, row, col - 1);
      else if (dir === "right" && col < rows[row].items.length - 1) focusAt(rows, row, col + 1);
      else if (dir === "up" && row > 0) focusAt(rows, row - 1, -1);
      else if (dir === "down" && row < rows.length - 1) focusAt(rows, row + 1, -1);
    }

    function dirFromEvent(e: KeyboardEvent): Dir | null {
      const c = e.keyCode || e.which;
      if (e.key === "ArrowLeft" || c === 37) return "left";
      if (e.key === "ArrowRight" || c === 39) return "right";
      if (e.key === "ArrowUp" || c === 38) return "up";
      if (e.key === "ArrowDown" || c === 40) return "down";
      return null;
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
      const dir = dirFromEvent(e);
      if (dir) {
        e.preventDefault();
        e.stopPropagation();
        move(dir);
        return;
      }
      const c = e.keyCode || e.which;
      if (e.key === "Enter" || c === 13 || c === 23) {
        const el = current ?? (document.activeElement as HTMLElement | null);
        if (el?.click) {
          e.preventDefault();
          el.click();
        }
      }
    }

    function bootFocus() {
      const rows = buildRows();
      if (!rows.length) return;
      const start = rows[0]?.id === "header" && rows.length > 1 ? 1 : 0;
      focusAt(rows, start, 0);
    }

    window.addEventListener("keydown", onKeyDown, true);
    const t1 = window.setTimeout(bootFocus, 400);
    const t2 = window.setTimeout(bootFocus, 1400);

    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [isTv, pathname]);

  return null;
}

declare global {
  interface Window {
    __atomixTvNav?: boolean;
  }
}
