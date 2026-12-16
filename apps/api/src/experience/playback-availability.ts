import type { CatalogItem } from '../catalog/catalog.types.js';

export type AvailabilityKey = {
  type: 'movie' | 'series';
  tmdbId: number;
};

export function availabilityCacheKey(input: AvailabilityKey) {
  return `${input.type}:${input.tmdbId}`;
}

/** Une candidatos por tmdbId+type, preservando a ordem e preferindo a primeira ocorrência. */
export function mergeUniqueCatalogItems(items: CatalogItem[]): CatalogItem[] {
  const seen = new Set<string>();
  const out: CatalogItem[] = [];
  for (const item of items) {
    if (!item || item.tmdbId <= 0) {
      continue;
    }
    const key = `${item.type}:${item.tmdbId}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(item);
  }
  return out;
}

/**
 * Percorre candidatos na ordem e acumula só os playable até `limit`.
 * `check` deve retornar true somente com fonte de reprodução confirmada.
 * `maxMs`: encerra cedo com o que já achou (evita prateleira travada em probe de add-on).
 * `perCheckMs`: teto por candidato (corrida com false) — não cancela o trabalho em
 * background, mas libera o lote a tempo do orçamento da prateleira.
 */
export async function selectPlayableUntilLimit(
  candidates: CatalogItem[],
  limit: number,
  check: (item: CatalogItem) => Promise<boolean>,
  options?: { concurrency?: number; maxMs?: number; perCheckMs?: number },
): Promise<CatalogItem[]> {
  const max = Math.max(0, Math.floor(limit));
  if (max === 0 || candidates.length === 0) {
    return [];
  }
  const concurrency = Math.max(1, Math.min(options?.concurrency ?? 6, 12));
  const deadline =
    options?.maxMs != null && options.maxMs > 0
      ? Date.now() + options.maxMs
      : null;
  const perCheckMs =
    options?.perCheckMs != null && options.perCheckMs > 0
      ? options.perCheckMs
      : null;
  const selected: CatalogItem[] = [];
  let index = 0;

  while (index < candidates.length && selected.length < max) {
    const remainingMs =
      deadline != null ? Math.max(0, deadline - Date.now()) : null;
    if (remainingMs === 0) {
      break;
    }
    const batch = candidates.slice(index, index + concurrency);
    index += batch.length;
    const flags = await Promise.all(
      batch.map((item) => {
        const checkMs =
          perCheckMs == null
            ? null
            : remainingMs == null
              ? perCheckMs
              : Math.min(perCheckMs, remainingMs);
        if (checkMs == null) {
          return check(item);
        }
        return Promise.race([
          check(item),
          new Promise<boolean>((resolve) => {
            setTimeout(() => resolve(false), checkMs);
          }),
        ]);
      }),
    );
    for (let i = 0; i < batch.length; i += 1) {
      if (!flags[i]) {
        continue;
      }
      selected.push(batch[i]!);
      if (selected.length >= max) {
        break;
      }
    }
  }
  return selected;
}

/** Quantas páginas TMDB (~20 itens) buscar por rodada ao preencher o limite. */
export function discoverPagesForFill(limit: number, already: number) {
  const remaining = Math.max(0, limit - already);
  if (remaining <= 0) {
    return 0;
  }
  // Folga: muitos candidatos do Discover não têm reprodução.
  const estimate = Math.ceil((remaining * 4) / 20);
  return Math.min(25, Math.max(1, estimate));
}

/**
 * Completa a prateleira com candidatos restantes sem nova checagem.
 * Usado após filtrar local/IPTV: o restante pode tocar via add-on no detalhe.
 */
export function padCatalogToLimit(
  selected: CatalogItem[],
  candidates: CatalogItem[],
  limit: number,
): CatalogItem[] {
  const max = Math.max(0, Math.floor(limit));
  if (max === 0) {
    return [];
  }
  if (selected.length >= max) {
    return selected.slice(0, max);
  }
  const out = selected.slice(0, max);
  const seen = new Set(out.map((item) => `${item.type}:${item.tmdbId}`));
  for (const item of candidates) {
    if (out.length >= max) {
      break;
    }
    if (!item || item.tmdbId <= 0) {
      continue;
    }
    const key = `${item.type}:${item.tmdbId}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(item);
  }
  return out;
}
