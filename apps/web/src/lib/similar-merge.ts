import type { CatalogItem } from "./catalog";

/** Une itens preservando a ordem já exibida; não reordena cards existentes. */
export function mergeSimilarItems(
  current: CatalogItem[],
  incoming: CatalogItem[],
  options: { type: "movie" | "series"; currentId: number; limit?: number },
): CatalogItem[] {
  const limit = options.limit ?? 12;
  const out: CatalogItem[] = [];
  const seen = new Set<number>([options.currentId]);

  for (const item of [...current, ...incoming]) {
    if (!item || item.type !== options.type || !(item.tmdbId > 0)) {
      continue;
    }
    if (seen.has(item.tmdbId)) {
      continue;
    }
    seen.add(item.tmdbId);
    out.push(item);
    if (out.length >= limit) {
      break;
    }
  }
  return out;
}
