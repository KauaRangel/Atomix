import type { CatalogItem } from '../catalog/catalog.types.js';

export type DerivedCollectionShelf = {
  id: string;
  name: string;
  items: CatalogItem[];
};

/** Nomes TMDB (filme + série) para rotular linhas por gênero. */
const GENRE_LABELS: Record<number, string> = {
  28: 'Ação',
  12: 'Aventura',
  16: 'Animação',
  35: 'Comédia',
  80: 'Crime',
  99: 'Documentário',
  18: 'Drama',
  10751: 'Família',
  14: 'Fantasia',
  36: 'História',
  27: 'Terror',
  10402: 'Música',
  9648: 'Mistério',
  10749: 'Romance',
  878: 'Ficção científica',
  10770: 'Cinema TV',
  53: 'Suspense',
  10752: 'Guerra',
  37: 'Faroeste',
  10759: 'Ação e aventura',
  10762: 'Kids',
  10763: 'Notícias',
  10764: 'Reality',
  10765: 'Sci-Fi e fantasia',
  10766: 'Novela',
  10767: 'Talk',
  10768: 'Guerra e política',
};

const MIN_ROW = 4;
const MIN_GENRE_COUNT = 6;
const MAX_GENRE_SHELVES = 6;
const OVERLAP_DROP = 0.8;

function itemKey(item: CatalogItem) {
  return `${item.type}:${item.tmdbId}`;
}

function takeUnique(items: CatalogItem[], limit: number) {
  const seen = new Set<string>();
  const out: CatalogItem[] = [];
  for (const item of items) {
    const key = itemKey(item);
    if (item.tmdbId <= 0 || seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(item);
    if (out.length >= limit) {
      break;
    }
  }
  return out;
}

function overlapRatio(left: CatalogItem[], right: CatalogItem[]) {
  if (left.length === 0 || right.length === 0) {
    return 0;
  }
  const rightKeys = new Set(right.map(itemKey));
  let hits = 0;
  for (const item of left) {
    if (rightKeys.has(itemKey(item))) {
      hits += 1;
    }
  }
  return hits / Math.min(left.length, right.length);
}

function byPopularity(left: CatalogItem, right: CatalogItem) {
  return (right.popularity ?? 0) - (left.popularity ?? 0);
}

function byRating(left: CatalogItem, right: CatalogItem) {
  const ratingDelta = (right.rating ?? 0) - (left.rating ?? 0);
  if (ratingDelta !== 0) {
    return ratingDelta;
  }
  return (right.voteCount ?? 0) - (left.voteCount ?? 0);
}

function byYearDesc(left: CatalogItem, right: CatalogItem) {
  return (Number(right.year) || 0) - (Number(left.year) || 0);
}

function genreLabel(id: number) {
  return GENRE_LABELS[id] ?? `Gênero ${id}`;
}

/**
 * Parte o universo do card em prateleiras nomeadas (destaque, nota, lançamentos, gêneros).
 * Linhas quase idênticas são descartadas.
 */
export function deriveCollectionShelves(
  pool: CatalogItem[],
  options: { limit: number; title?: string },
): DerivedCollectionShelf[] {
  const limit = Math.min(100, Math.max(1, options.limit || 12));
  const unique = takeUnique(pool, Math.max(pool.length, limit));
  if (unique.length === 0) {
    return [];
  }

  const candidates: DerivedCollectionShelf[] = [];

  const featured = takeUnique([...unique].sort(byPopularity), limit);
  if (featured.length >= MIN_ROW) {
    candidates.push({ id: 'featured', name: 'Em destaque', items: featured });
  }

  const rated = takeUnique(
    [...unique]
      .filter((item) => item.rating != null && (item.voteCount ?? 0) >= 20)
      .sort(byRating),
    limit,
  );
  if (rated.length >= MIN_ROW) {
    candidates.push({ id: 'rated', name: 'Mais bem avaliados', items: rated });
  }

  const recent = takeUnique([...unique].sort(byYearDesc), limit);
  if (recent.length >= MIN_ROW) {
    candidates.push({ id: 'recent', name: 'Lançamentos recentes', items: recent });
  }

  const genreCounts = new Map<number, number>();
  for (const item of unique) {
    for (const genreId of item.genreIds ?? []) {
      genreCounts.set(genreId, (genreCounts.get(genreId) ?? 0) + 1);
    }
  }
  const topGenres = [...genreCounts.entries()]
    .filter(([, count]) => count >= MIN_GENRE_COUNT)
    .sort((left, right) => right[1] - left[1])
    .slice(0, MAX_GENRE_SHELVES);

  for (const [genreId] of topGenres) {
    const items = takeUnique(
      unique.filter((item) => (item.genreIds ?? []).includes(genreId)).sort(byPopularity),
      limit,
    );
    if (items.length >= MIN_ROW) {
      candidates.push({
        id: `genre-${genreId}`,
        name: genreLabel(genreId),
        items,
      });
    }
  }

  const kept: DerivedCollectionShelf[] = [];
  for (const candidate of candidates) {
    const tooSimilar = kept.some(
      (existing) => overlapRatio(existing.items, candidate.items) >= OVERLAP_DROP,
    );
    if (tooSimilar) {
      continue;
    }
    kept.push(candidate);
  }

  if (kept.length === 0) {
    return [
      {
        id: 'all',
        name: options.title?.trim() || 'Coleção',
        items: takeUnique(unique, limit),
      },
    ];
  }

  return kept;
}

export function flatCollectionShelf(
  pool: CatalogItem[],
  options: { limit: number; title?: string },
): DerivedCollectionShelf[] {
  const limit = Math.min(100, Math.max(1, options.limit || 12));
  const items = takeUnique(pool, limit);
  if (items.length === 0) {
    return [];
  }
  return [
    {
      id: 'all',
      name: options.title?.trim() || 'Coleção',
      items,
    },
  ];
}
