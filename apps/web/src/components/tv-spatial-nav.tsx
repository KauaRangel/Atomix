"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useIsTvClient } from "@/lib/use-client-mode";

/**
 * Navegação D-pad / setas no modo TV (Fire TV WebView).
 * Sem isso, a página abre mas o foco não anda entre os cards das prateleiras.
 */

const FOCUSABLE_SELECTOR = [
  "a.media-card-link",
  "a.collection-tile",
  ".hero-actions a",
  ".hero-actions button",
  ".hero-sound",
  ".main-nav a",
  ".atomix-gooey-nav a",
  ".mobile-nav a.nav-link",
  "a.nav-link",
  ".search-toggle",
  ".avatar-button",
  ".user-menu-item",
  ".who-profile",
  ".button-play",
  ".button-info",
  "a.live-tv-card",
  ".episode-card-play",
].join(", ");

const IGNORE_SELECTOR = [
  ".shelf-arrow",
  ".continue-card-action",
  "[aria-hidden='true']",
  "[disabled]",
  ".is-preview",
].join(", ");

type Dir = "left" | "right" | "up" | "down";

function isVisible(el: HTMLElement): boolean {
  if (el.closest(IGNORE_SELECTOR)) {
    return false;
  }
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
    return false;
  }
  const rect = el.getBoundingClientRect();
  if (rect.width < 8 || rect.height < 8) {
    return false;
  }
  // Pelo menos parcialmente na viewport (com folga para prateleiras)
  if (rect.bottom < -80 || rect.top > window.innerHeight + 80) {
    return false;
  }
  if (rect.right < -40 || rect.left > window.innerWidth + 40) {
    return false;
  }
  return true;
}

function collectFocusables(): HTMLElement[] {
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  const seen = new Set<HTMLElement>();
  const out: HTMLElement[] = [];
  for (const node of nodes) {
    if (seen.has(node) || !isVisible(node)) {
      continue;
    }
    seen.add(node);
    out.push(node);
  }
  return out;
}

function rectOf(el: HTMLElement) {
  return el.getBoundingClientRect();
}

function centerOf(r: DOMRect) {
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** Escolhe o melhor candidato na direção (navegação espacial geométrica). */
function pickInDirection(current: HTMLElement, dir: Dir, candidates: HTMLElement[]): HTMLElement | null {
  const from = rectOf(current);
  const fromCenter = centerOf(from);
  let best: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const candidate of candidates) {
    if (candidate === current) {
      continue;
    }
    const to = rectOf(candidate);
    const toCenter = centerOf(to);

    const dx = toCenter.x - fromCenter.x;
    const dy = toCenter.y - fromCenter.y;

    // Tem que estar claramente na direção pedida
    const primary =
      dir === "left" || dir === "right" ? dx : dy;
    const secondary =
      dir === "left" || dir === "right" ? dy : dx;

    if (dir === "left" && primary >= -12) continue;
    if (dir === "right" && primary <= 12) continue;
    if (dir === "up" && primary >= -12) continue;
    if (dir === "down" && primary <= 12) continue;

    const primaryDist = Math.abs(primary);
    const secondaryDist = Math.abs(secondary);

    // Penaliza desvio no eixo perpendicular (mantém na mesma prateleira)
    const score = primaryDist + secondaryDist * 2.8;

    // Bônus se houver sobreposição no eixo perpendicular (mesmo “fileira/coluna”)
    const overlap =
      dir === "left" || dir === "right"
        ? Math.min(from.bottom, to.bottom) - Math.max(from.top, to.top)
        : Math.min(from.right, to.right) - Math.max(from.left, to.left);
    const adjusted = overlap > 0 ? score - overlap * 0.35 : score + 120;

    if (adjusted < bestScore) {
      bestScore = adjusted;
      best = candidate;
    }
  }

  return best;
}

function focusElement(el: HTMLElement) {
  el.focus({ preventScroll: true });
  // Centraliza o card na prateleira / viewport
  el.scrollIntoView({
    behavior: "smooth",
    block: "nearest",
    inline: "center",
  });
  // Garante scroll do ancestral .shelf-track (alguns WebViews ignoram inline no scrollIntoView)
  const track = el.closest(".shelf-track") as HTMLElement | null;
  if (track) {
    const cardRect = el.getBoundingClientRect();
    const trackRect = track.getBoundingClientRect();
    const delta =
      cardRect.left +
      cardRect.width / 2 -
      (trackRect.left + trackRect.width / 2);
    if (Math.abs(delta) > 8) {
      track.scrollBy({ left: delta, behavior: "smooth" });
    }
  }
}

function keyToDir(key: string): Dir | null {
  switch (key) {
    case "ArrowLeft":
      return "left";
    case "ArrowRight":
      return "right";
    case "ArrowUp":
      return "up";
    case "ArrowDown":
      return "down";
    default:
      return null;
  }
}

export function TvSpatialNav() {
  const isTv = useIsTvClient();
  const pathname = usePathname();

  useEffect(() => {
    if (!isTv) {
      return;
    }

    document.documentElement.classList.add("is-tv-client");

    let cancelled = false;

    const ensureInitialFocus = () => {
      if (cancelled) return;
      const active = document.activeElement as HTMLElement | null;
      if (active && active !== document.body && active.matches?.(FOCUSABLE_SELECTOR)) {
        return;
      }
      const list = collectFocusables();
      const preferred =
        list.find((el) => el.matches(".hero-actions a, .hero-actions button, .button-play")) ??
        list.find((el) => el.matches("a.media-card-link")) ??
        list[0];
      if (preferred) {
        focusElement(preferred);
      }
    };

    // Espera a home/hídratar cards
    const t1 = window.setTimeout(ensureInitialFocus, 400);
    const t2 = window.setTimeout(ensureInitialFocus, 1200);

    function onKeyDown(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey) {
        return;
      }
      // Não intercepta digitação em campos
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      const dir = keyToDir(event.key);
      if (!dir) {
        return;
      }

      const candidates = collectFocusables();
      if (candidates.length === 0) {
        return;
      }

      let current = document.activeElement as HTMLElement | null;
      if (!current || current === document.body || !candidates.includes(current)) {
        // Se o foco está num filho (ex.: botão dentro do card), sobe pro card
        const shell = current?.closest?.(FOCUSABLE_SELECTOR) as HTMLElement | null;
        current = shell && candidates.includes(shell) ? shell : null;
      }

      if (!current) {
        event.preventDefault();
        focusElement(candidates[0]);
        return;
      }

      const next = pickInDirection(current, dir, candidates);
      if (next) {
        event.preventDefault();
        event.stopPropagation();
        focusElement(next);
      } else {
        // Evita o WebView “rolar a página inteira” sem mover o foco
        event.preventDefault();
      }
    }

    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      cancelled = true;
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [isTv, pathname]);

  return null;
}
