"use client";

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

const useIsomorphicLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

type SlidingPillOptions = {
  /** Só posiciona quando true (ex.: nav admin já montada). */
  enabled?: boolean;
};

/**
 * Pill deslizante (mesmo movimento da nav principal / FloatingPillNavigation).
 * Posiciona um elemento absoluto sobre o alvo ativo dentro do container.
 */
export function useSlidingPill(
  containerRef: RefObject<HTMLElement | null>,
  pillRef: RefObject<HTMLElement | null>,
  activeKey: string | number,
  activeSelector: string,
  options: SlidingPillOptions = {},
) {
  const { enabled = true } = options;
  const readyRef = useRef(false);
  const animatingUntilRef = useRef(0);
  const placeRef = useRef<(animate: boolean) => void>(() => undefined);

  useIsomorphicLayoutEffect(() => {
    if (!enabled) {
      readyRef.current = false;
      placeRef.current = () => undefined;
      return;
    }

    const container = containerRef.current;
    const pill = pillRef.current;
    if (!container || !pill) {
      return;
    }

    const place = (animate: boolean) => {
      const matches = container.querySelectorAll<HTMLElement>(activeSelector);
      // Preferir o último (ex.: subitem ativo em vez do pai também marcado)
      const active = matches[matches.length - 1];
      if (!active) {
        pill.style.opacity = "0";
        return;
      }
      const containerRect = container.getBoundingClientRect();
      const rect = active.getBoundingClientRect();
      const x = rect.left - containerRect.left + container.scrollLeft;
      const y = rect.top - containerRect.top + container.scrollTop;
      const reduceMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      const canAnimate = readyRef.current && !reduceMotion;
      const animating = performance.now() < animatingUntilRef.current;
      const useTransition = canAnimate && (animate || animating);
      if (!useTransition) {
        pill.style.transition = "none";
      } else {
        pill.style.transition = "";
        if (animate) {
          animatingUntilRef.current = performance.now() + 480;
        }
      }
      pill.style.width = `${rect.width}px`;
      pill.style.height = `${rect.height}px`;
      pill.style.transform = `translate(${x}px, ${y}px)`;
      pill.style.opacity = "1";
      if (!useTransition && canAnimate) {
        void pill.offsetWidth;
        pill.style.transition = "";
      }
      if (!readyRef.current) {
        requestAnimationFrame(() => {
          readyRef.current = true;
          pill.style.transition = "";
        });
      }
    };

    placeRef.current = place;
    place(false);

    const onScroll = () => place(false);
    const observer = new ResizeObserver(() => place(false));
    observer.observe(container);
    for (const child of container.querySelectorAll<HTMLElement>("*")) {
      if (child === pill) continue;
      observer.observe(child);
    }
    container.addEventListener("scroll", onScroll, { passive: true });

    return () => {
      observer.disconnect();
      container.removeEventListener("scroll", onScroll);
      placeRef.current = () => undefined;
    };
  }, [containerRef, pillRef, activeSelector, enabled]);

  useIsomorphicLayoutEffect(() => {
    if (!enabled) {
      return;
    }
    placeRef.current(true);
  }, [activeKey, enabled]);
}
