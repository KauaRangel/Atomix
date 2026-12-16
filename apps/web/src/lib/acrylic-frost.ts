/** Ofusca a arte uma vez no canvas. Depois é JPEG estática — sem blur CSS contínuo. */

const frostCache = new Map<string, string>();
const frostInflight = new Map<string, Promise<string | null>>();
/** Contagem de uso dos blobs ainda referenciados pelo background. */
const frostRetainCount = new Map<string, number>();
/** Revoke adiado — evita apagar blob em remount rápido / troca de página. */
const frostRevokeTimers = new Map<string, ReturnType<typeof setTimeout>>();
const FROST_REVOKE_DELAY_MS = 4_000;

/** Soften moderado — texto do fundo some, sem “borracha” demais. */
const FROST_VERSION = "soft-4";
const MAX_WIDTH = 960;
const BLUR_PX = 12;
/** Desvio mínimo de luminância — rejeita card chapado / cor sólida. */
const MIN_LUMA_STDEV = 18;
/** Média mínima — rejeita frame preto do trailer. */
const MIN_LUMA_MEAN = 28;

type LumaStats = { mean: number; stdev: number };

function urlCacheKey(src: string) {
  return `${FROST_VERSION}:url:${src}`;
}

function domCacheKey(src: string) {
  return `${FROST_VERSION}:dom:${src}`;
}

/**
 * Revoga um blob só se ninguém o estiver exibindo.
 * Remove entradas de cache que apontam para ele.
 */
function revokeFrostBlob(url: string) {
  if ((frostRetainCount.get(url) ?? 0) > 0) {
    return false;
  }
  try {
    URL.revokeObjectURL(url);
  } catch {
    /* ignore */
  }
  for (const [key, value] of frostCache) {
    if (value === url) {
      frostCache.delete(key);
    }
  }
  return true;
}

function rememberFrostBlob(cacheKey: string, url: string) {
  const previous = frostCache.get(cacheKey);
  frostCache.set(cacheKey, url);
  if (previous && previous !== url) {
    revokeFrostBlob(previous);
  }
}

function cancelDeferredRevoke(url: string) {
  const timer = frostRevokeTimers.get(url);
  if (timer == null) {
    return;
  }
  clearTimeout(timer);
  frostRevokeTimers.delete(url);
}

/**
 * Marca um blob frosted como em uso pelo background.
 * Impede revoke enquanto o <img> ainda aponta para ele.
 */
export function retainFrostedUrl(url: string | null | undefined) {
  if (!url || !url.startsWith("blob:")) {
    return;
  }
  cancelDeferredRevoke(url);
  frostRetainCount.set(url, (frostRetainCount.get(url) ?? 0) + 1);
}

/**
 * Libera uma referência ao blob. Com contagem zero, agenda revoke (não imediato).
 */
export function releaseFrostedUrl(url: string | null | undefined) {
  if (!url || !url.startsWith("blob:")) {
    return;
  }
  const current = frostRetainCount.get(url) ?? 0;
  if (current <= 1) {
    frostRetainCount.delete(url);
    cancelDeferredRevoke(url);
    const timer = setTimeout(() => {
      frostRevokeTimers.delete(url);
      if ((frostRetainCount.get(url) ?? 0) > 0) {
        return;
      }
      revokeFrostBlob(url);
    }, FROST_REVOKE_DELAY_MS);
    frostRevokeTimers.set(url, timer);
    return;
  }
  frostRetainCount.set(url, current - 1);
}

function loadImage(src: string, useCors: boolean) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    if (useCors) {
      image.crossOrigin = "anonymous";
      // Evita cache HTTP de <img> sem CORS (senão getImageData falha em TMDB etc.).
      const join = src.includes("?") ? "&" : "?";
      image.src = `${src}${join}atomix-cors=1`;
    } else {
      image.src = src;
    }
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("acrylic-frost-load"));
  });
}

function lumaStats(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
): LumaStats {
  const sample = context.getImageData(0, 0, width, height).data;
  const step = Math.max(1, Math.floor((width * height) / 1200));
  let count = 0;
  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < sample.length; i += 4 * step) {
    const r = sample[i] ?? 0;
    const g = sample[i + 1] ?? 0;
    const b = sample[i + 2] ?? 0;
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    sum += luma;
    sumSq += luma * luma;
    count += 1;
  }
  if (count < 8) {
    return { mean: 0, stdev: 0 };
  }
  const mean = sum / count;
  return { mean, stdev: Math.sqrt(Math.max(0, sumSq / count - mean * mean)) };
}

function isUsablePhoto(stats: LumaStats) {
  return stats.stdev >= MIN_LUMA_STDEV && stats.mean >= MIN_LUMA_MEAN;
}

function frostDrawnCanvas(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  cacheKey: string,
): Promise<string | null> {
  const scale = Math.min(1, MAX_WIDTH / Math.max(sourceWidth, 1));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));

  const probe = document.createElement("canvas");
  probe.width = width;
  probe.height = height;
  const probeCtx = probe.getContext("2d", { willReadFrequently: true });
  if (!probeCtx) {
    return Promise.resolve(null);
  }
  try {
    probeCtx.drawImage(source, 0, 0, width, height);
  } catch {
    return Promise.resolve(null);
  }
  if (!isUsablePhoto(lumaStats(probeCtx, width, height))) {
    return Promise.resolve(null);
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    return Promise.resolve(null);
  }
  // Desenha um pouco maior para o blur não gerar borda preta nas laterais.
  const bleed = Math.max(8, BLUR_PX * 2);
  context.filter = `blur(${BLUR_PX}px) saturate(1.08)`;
  context.drawImage(source, -bleed, -bleed, width + bleed * 2, height + bleed * 2);
  context.filter = "none";

  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        resolve(null);
        return;
      }
      const url = URL.createObjectURL(blob);
      rememberFrostBlob(cacheKey, url);
      resolve(url);
    }, "image/jpeg", 0.86);
  });
}

function runFrostJob(
  cacheKey: string,
  work: () => Promise<string | null>,
): Promise<string | null> {
  const hit = frostCache.get(cacheKey);
  if (hit) {
    return Promise.resolve(hit);
  }

  const existing = frostInflight.get(cacheKey);
  if (existing) {
    return existing;
  }

  const pending = (async (): Promise<string | null> => {
    try {
      return await work();
    } catch {
      return null;
    } finally {
      frostInflight.delete(cacheKey);
    }
  })();

  frostInflight.set(cacheKey, pending);
  return pending;
}

/**
 * Ofusca a partir da arte visível na página:
 * prioriza billboard do título (filme/série); senão Hero da home.
 */
export async function createFrostedArtFromHeroDom(): Promise<string | null> {
  if (typeof document === "undefined") {
    return null;
  }
  const image =
    document.querySelector("img.movie-billboard-image") ??
    document.querySelector("img.hero-image");
  if (!(image instanceof HTMLImageElement)) {
    return null;
  }
  if (!image.currentSrc || image.naturalWidth < 16 || image.naturalHeight < 16) {
    return null;
  }
  const cacheKey = domCacheKey(image.currentSrc);
  return runFrostJob(cacheKey, () =>
    frostDrawnCanvas(image, image.naturalWidth, image.naturalHeight, cacheKey),
  );
}

/**
 * Gera URL blob da arte ofuscada a partir de uma URL.
 * Retorna null se a fonte for chapada, preta ou inacessível.
 */
export async function createFrostedArtUrl(src: string): Promise<string | null> {
  if (src.startsWith("data:")) {
    // Frames de vídeo / data URLs não são a arte estática da Hero.
    return null;
  }

  const cacheKey = urlCacheKey(src);
  return runFrostJob(cacheKey, async () => {
    let image: HTMLImageElement;
    try {
      image = await loadImage(src, true);
    } catch {
      image = await loadImage(src, false);
    }
    return frostDrawnCanvas(image, image.naturalWidth, image.naturalHeight, cacheKey);
  });
}

/** Utilitários só para testes automatizados. */
export function _acrylicFrostTestUtils() {
  return {
    version: FROST_VERSION,
    reset() {
      for (const timer of frostRevokeTimers.values()) {
        clearTimeout(timer);
      }
      frostRevokeTimers.clear();
      const urls = new Set<string>([
        ...frostCache.values(),
        ...frostRetainCount.keys(),
      ]);
      frostRetainCount.clear();
      frostInflight.clear();
      frostCache.clear();
      for (const url of urls) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          /* ignore */
        }
      }
    },
    revokeDelayMs: FROST_REVOKE_DELAY_MS,
    cacheGetForSrc(src: string) {
      return frostCache.get(urlCacheKey(src)) ?? null;
    },
    cacheHasSrc(src: string) {
      return frostCache.has(urlCacheKey(src));
    },
    retainCount(url: string) {
      return frostRetainCount.get(url) ?? 0;
    },
    inflightCount() {
      return frostInflight.size;
    },
    seedUrlCache(src: string, blobUrl: string) {
      frostCache.set(urlCacheKey(src), blobUrl);
    },
    replaceUrlCache(src: string, blobUrl: string) {
      rememberFrostBlob(urlCacheKey(src), blobUrl);
    },
  };
}

/** Paleta ambient Apple TV: só cores, zero foto (evita logo/rosto fantasma). */
export type AmbientPalette = {
  left: string;
  right: string;
  mid: string;
  deep: string;
};

const paletteCache = new Map<string, AmbientPalette>();

function averageRegion(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): string {
  const left = Math.max(0, Math.floor(x0 * width));
  const top = Math.max(0, Math.floor(y0 * height));
  const right = Math.min(width, Math.ceil(x1 * width));
  const bottom = Math.min(height, Math.ceil(y1 * height));
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let n = 0;
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const i = (y * width + x) * 4;
      rSum += data[i] ?? 0;
      gSum += data[i + 1] ?? 0;
      bSum += data[i + 2] ?? 0;
      n += 1;
    }
  }
  if (n < 1) {
    return "rgb(20, 28, 36)";
  }
  // Um pouco mais escuro, mas com saturação alta (bleed Apple TV).
  const dim = 0.72;
  let r = (rSum / n) * dim;
  let g = (gSum / n) * dim;
  let b = (bSum / n) * dim;
  const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const sat = 1.45;
  r = Math.min(255, Math.max(0, gray + (r - gray) * sat));
  g = Math.min(255, Math.max(0, gray + (g - gray) * sat));
  b = Math.min(255, Math.max(0, gray + (b - gray) * sat));
  return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
}

function paletteFromImageData(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): AmbientPalette {
  return {
    left: averageRegion(data, width, height, 0, 0.2, 0.38, 0.8),
    right: averageRegion(data, width, height, 0.62, 0.15, 1, 0.78),
    mid: averageRegion(data, width, height, 0.28, 0.4, 0.72, 0.95),
    deep: averageRegion(data, width, height, 0.1, 0.65, 0.9, 1),
  };
}

/**
 * Amostra cores da arte (esquerda/direita/centro) pra montar o glow ambient.
 * Sem imagem no fundo → impossível aparecer logo ou capa fantasma.
 */
export async function extractAmbientPalette(src: string): Promise<AmbientPalette | null> {
  if (src.startsWith("data:")) {
    return null;
  }

  const hit = paletteCache.get(src);
  if (hit) {
    return hit;
  }

  try {
    let image: HTMLImageElement;
    try {
      image = await loadImage(src, true);
    } catch {
      image = await loadImage(src, false);
    }

    const sw = image.naturalWidth;
    const sh = image.naturalHeight;
    if (sw < 16 || sh < 16) {
      return null;
    }

    const tw = 48;
    const th = Math.max(1, Math.round((tw * sh) / sw));
    const canvas = document.createElement("canvas");
    canvas.width = tw;
    canvas.height = th;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      return null;
    }
    ctx.drawImage(image, 0, 0, tw, th);
    if (!isUsablePhoto(lumaStats(ctx, tw, th))) {
      return null;
    }
    const { data } = ctx.getImageData(0, 0, tw, th);
    const palette = paletteFromImageData(data, tw, th);
    paletteCache.set(src, palette);
    return palette;
  } catch {
    return null;
  }
}

/**
 * Fallback: URL da arte já no DOM, reamostrada com CORS
 * (não lê o elemento direto — <img> sem crossOrigin tinge o canvas).
 */
export async function extractAmbientPaletteFromBillboardDom(): Promise<AmbientPalette | null> {
  if (typeof document === "undefined") {
    return null;
  }
  const image =
    document.querySelector("img.movie-billboard-image") ??
    document.querySelector("img.detail-trailer-still") ??
    document.querySelector("img.movie-ambient-wash");
  if (!(image instanceof HTMLImageElement)) {
    return null;
  }
  const src = image.currentSrc || image.src;
  if (!src || image.naturalWidth < 16 || image.naturalHeight < 16) {
    return null;
  }
  return extractAmbientPalette(src);
}
