"use client";

import { useEffect, useRef, type RefObject } from "react";

export type AmbilightSource = "video" | "image" | "none";

type Rgb = [number, number, number];

const SAMPLE_W = 48;
const SAMPLE_H = 27;
/** ~4 fps no Chromium geral — acompanha a cena sem brigar com a rolagem */
const SAMPLE_INTERVAL_MS = 260;
/** Edge: amostragem mais rara (pipeline de vídeo + canvas é mais cara). */
const SAMPLE_INTERVAL_EDGE_MS = 520;
/** Pausa a amostragem enquanto o usuário rola (getImageData trava a main thread). */
const SCROLL_IDLE_MS = 220;
/** Ignora micro-variações pra não ficar setando CSS variable à toa. */
const MIN_DELTA = 2.5;
const SMOOTH = 0.18;

function isEdgeBrowser() {
  if (typeof navigator === "undefined") {
    return false;
  }
  return /\bEdg\//.test(navigator.userAgent);
}

function clampByte(value: number) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function mixRgb(current: Rgb, next: Rgb, amount: number): Rgb {
  return [
    current[0] + (next[0] - current[0]) * amount,
    current[1] + (next[1] - current[1]) * amount,
    current[2] + (next[2] - current[2]) * amount,
  ];
}

function colorDelta(a: Rgb, b: Rgb) {
  return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
}

/** Uma cor dominante visível no fundo escuro, sem “arco-íris”. */
function boostForGlow(rgb: Rgb): Rgb {
  const [r, g, b] = rgb;
  const max = Math.max(r, g, b, 1);
  const min = Math.min(r, g, b);
  const sat = (max - min) / max;
  const target = 118 + sat * 40;
  const scale = Math.max(1.15, target / max);
  return [
    clampByte(r * scale),
    clampByte(g * scale),
    clampByte(b * scale),
  ];
}

function rgba(rgb: Rgb, alpha: number) {
  return `rgba(${clampByte(rgb[0])}, ${clampByte(rgb[1])}, ${clampByte(rgb[2])}, ${alpha})`;
}

/** Média da metade superior — uma só cor, estilo Netflix. */
function sampleDominantColor(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  sw: number,
  sh: number,
): Rgb | null {
  if (sw < 2 || sh < 2) {
    return null;
  }
  try {
    ctx.clearRect(0, 0, SAMPLE_W, SAMPLE_H);
    ctx.drawImage(source, 0, 0, SAMPLE_W, SAMPLE_H);
    const { data } = ctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H);
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    const x0 = Math.floor(SAMPLE_W * 0.1);
    const x1 = Math.ceil(SAMPLE_W * 0.9);
    const y1 = Math.ceil(SAMPLE_H * 0.5);

    for (let y = 0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) {
        const i = (y * SAMPLE_W + x) * 4;
        const pr = data[i] ?? 0;
        const pg = data[i + 1] ?? 0;
        const pb = data[i + 2] ?? 0;
        const lum = 0.2126 * pr + 0.7152 * pg + 0.0722 * pb;
        if (lum < 12) {
          continue;
        }
        r += pr;
        g += pg;
        b += pb;
        n += 1;
      }
    }

    if (n === 0) {
      return [28, 32, 40];
    }
    return [r / n, g / n, b / n];
  } catch {
    /* Canvas tainted (CORS / YouTube) — não fingir captura dinâmica */
    return null;
  }
}

function glowOpacity(source: AmbilightSource) {
  if (source === "none") {
    return "0";
  }
  if (window.matchMedia("(prefers-reduced-transparency: reduce)").matches) {
    return "0.28";
  }
  return "0.82";
}

function isSameOriginUrl(url: string) {
  try {
    return new URL(url, window.location.origin).origin === window.location.origin;
  } catch {
    return true;
  }
}

function applyGlow(stage: HTMLElement, color: Rgb, source: AmbilightSource) {
  const glow = boostForGlow(color);
  stage.style.setProperty("--hero-glow", rgba(glow, 0.78));
  stage.style.setProperty("--hero-glow-opacity", glowOpacity(source));
  stage.dataset.ambilightSource = source;
}

/**
 * Ambilight monocromático: uma cor dominante da metade superior.
 * Pausa durante rolagem / aba oculta / Hero fora da tela — evita hitch na main thread.
 * No Edge, não amostra o <video> (só a arte estática) — getImageData no frame
 * em decodificação congela a rolagem nesse navegador com mais frequência que no Arc.
 */
export function useHeroAmbilight({
  enabled,
  stageRef,
  videoRef,
  imageUrl,
}: {
  enabled: boolean;
  stageRef: RefObject<HTMLElement | null>;
  videoRef: RefObject<HTMLVideoElement | null>;
  imageUrl: string | null;
}) {
  const smoothRef = useRef<Rgb | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const appliedRef = useRef<Rgb | null>(null);

  useEffect(() => {
    if (!imageUrl) {
      imageRef.current = null;
      return;
    }
    const img = new Image();
    img.decoding = "async";
    if (!isSameOriginUrl(imageUrl)) {
      img.crossOrigin = "anonymous";
    }
    img.src = imageUrl;
    imageRef.current = img;
    return () => {
      imageRef.current = null;
    };
  }, [imageUrl]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) {
      return;
    }

    if (!enabled) {
      stage.style.setProperty("--hero-glow-opacity", "0");
      stage.dataset.ambilightSource = "none";
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = SAMPLE_W;
    canvas.height = SAMPLE_H;
    const ctx = canvas.getContext("2d", {
      willReadFrequently: true,
      alpha: false,
    });
    if (!ctx) {
      stage.dataset.ambilightSource = "none";
      return;
    }

    const edge = isEdgeBrowser();
    const sampleInterval = edge ? SAMPLE_INTERVAL_EDGE_MS : SAMPLE_INTERVAL_MS;
    /** Edge: amostrar vídeo + blur CSS juntos trava a GPU na rolagem. */
    const allowVideoSample = !edge;

    let raf = 0;
    let lastSample = 0;
    let cancelled = false;
    let stageVisible = true;
    let scrolling = false;
    let scrollIdleTimer = 0;
    let loopRunning = false;

    const canSample = () =>
      !cancelled && stageVisible && !scrolling && !document.hidden;

    const stopLoop = () => {
      if (raf) {
        window.cancelAnimationFrame(raf);
        raf = 0;
      }
      loopRunning = false;
    };

    const tick = (now: number) => {
      if (cancelled || !loopRunning) {
        return;
      }
      if (!canSample()) {
        stopLoop();
        return;
      }
      raf = window.requestAnimationFrame(tick);
      if (now - lastSample < sampleInterval) {
        return;
      }
      lastSample = now;

      let sampled: Rgb | null = null;
      let source: AmbilightSource = "none";

      if (allowVideoSample) {
        const video = videoRef.current;
        if (
          video &&
          !video.paused &&
          video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
          video.videoWidth > 0 &&
          !video.ended
        ) {
          sampled = sampleDominantColor(ctx, video, video.videoWidth, video.videoHeight);
          if (sampled) {
            source = "video";
          }
        }
      }

      if (!sampled) {
        const domImg = stage.querySelector("img.hero-image");
        if (
          domImg instanceof HTMLImageElement &&
          domImg.complete &&
          domImg.naturalWidth > 0
        ) {
          sampled = sampleDominantColor(
            ctx,
            domImg,
            domImg.naturalWidth,
            domImg.naturalHeight,
          );
          if (sampled) {
            source = "image";
          }
        }
      }

      if (!sampled) {
        const img = imageRef.current;
        if (img && img.complete && img.naturalWidth > 0) {
          sampled = sampleDominantColor(ctx, img, img.naturalWidth, img.naturalHeight);
          if (sampled) {
            source = "image";
          }
        }
      }

      if (!sampled) {
        stage.style.setProperty("--hero-glow-opacity", "0");
        stage.dataset.ambilightSource = "none";
        return;
      }

      const prev = smoothRef.current;
      const next = prev ? mixRgb(prev, sampled, SMOOTH) : sampled;
      smoothRef.current = next;
      const applied = appliedRef.current;
      if (applied && colorDelta(applied, next) < MIN_DELTA) {
        return;
      }
      appliedRef.current = next;
      applyGlow(stage, next, source);
    };

    const startLoop = () => {
      if (cancelled || loopRunning || !canSample()) {
        return;
      }
      loopRunning = true;
      raf = window.requestAnimationFrame(tick);
    };

    const onScroll = () => {
      scrolling = true;
      stopLoop();
      if (scrollIdleTimer) {
        window.clearTimeout(scrollIdleTimer);
      }
      scrollIdleTimer = window.setTimeout(() => {
        scrolling = false;
        startLoop();
      }, SCROLL_IDLE_MS);
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        stageVisible = (entry?.intersectionRatio ?? 0) >= 0.2;
        if (stageVisible) {
          startLoop();
        } else {
          stopLoop();
        }
      },
      { threshold: [0, 0.2, 0.5, 1] },
    );
    observer.observe(stage);

    const onVisibility = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    };

    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    document.addEventListener("visibilitychange", onVisibility);

    startLoop();
    return () => {
      cancelled = true;
      stopLoop();
      if (scrollIdleTimer) {
        window.clearTimeout(scrollIdleTimer);
      }
      window.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("visibilitychange", onVisibility);
      observer.disconnect();
      smoothRef.current = null;
      appliedRef.current = null;
    };
  }, [enabled, stageRef, videoRef]);
}
