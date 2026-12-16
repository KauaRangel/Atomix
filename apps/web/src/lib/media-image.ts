export type MediaImageSize = "thumb" | "card" | "shelf" | "detail" | "hero" | number;

const SIZE_WIDTH: Record<Exclude<MediaImageSize, number>, number> = {
  thumb: 185,
  card: 342,
  shelf: 500,
  detail: 780,
  hero: 1280,
};

export function mediaImageWidth(size: MediaImageSize | undefined): number | null {
  if (size == null) {
    return null;
  }
  if (typeof size === "number") {
    return Number.isFinite(size) && size > 0 ? Math.round(size) : null;
  }
  return SIZE_WIDTH[size] ?? null;
}

/** Anexa `w` apenas em URLs `/media/...` de imagem servidas pela API. */
export function withMediaImageWidth(url: string, size: MediaImageSize | undefined, base = "http://local.atomix") {
  const width = mediaImageWidth(size);
  if (!width) {
    return url;
  }
  try {
    const parsed = new URL(url, base);
    if (!parsed.pathname.startsWith("/media/")) {
      return url;
    }
    // Pictorium ignora ?w= no backend; não gerar variantes inúteis.
    if (parsed.pathname.startsWith("/media/pictorium/")) {
      return url;
    }
    if (parsed.pathname.includes("/cache/hero/") && /\.(mp4|webm)$/i.test(parsed.pathname)) {
      return url;
    }
    parsed.searchParams.set("w", String(width));
    if (parsed.hostname === "local.atomix") {
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    }
    return parsed.toString();
  } catch {
    return url;
  }
}
