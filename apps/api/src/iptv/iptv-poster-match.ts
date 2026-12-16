import { pickConfidentMatch, titleSimilarity } from '../library/identify.js';
import { titleTokensContained } from './iptv-title-overlap.js';

export type PosterCandidate = {
  tmdbId: number;
  title: string;
  originalTitle?: string | null;
  year: string | null;
  posterPath: string | null;
};

export type IdentifyMethod =
  | 'external_id'
  | 'poster_exact'
  | 'poster_title'
  | 'alt_title'
  | 'name_year'
  | 'name'
  | 'manual';

export type IdentifyConfidence = 'high' | 'medium' | 'low';

export type PosterMatchOutcome =
  | {
      kind: 'match';
      candidate: PosterCandidate;
      method: 'poster_exact' | 'poster_title';
      confidence: IdentifyConfidence;
    }
  | {
      kind: 'ambiguous';
      candidate: PosterCandidate;
      reason: string;
    }
  | { kind: 'none' };

/** Normaliza path TMDB (`/abc.jpg`) independente do size no URL. */
export function normalizePosterPath(path: string) {
  const trimmed = path.trim();
  if (!trimmed) {
    return '';
  }
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

/**
 * Avalia candidatos de busca TMDB contra um poster path da M3U.
 * - Poster + título compatível → match forte.
 * - Poster exato com título conflitante → ambiguous (não associa).
 * - Poster exato em um único candidato mesmo com título fraco → poster_exact (alta).
 */
export function evaluatePosterEvidence(input: {
  title: string;
  year: number | null;
  posterPath: string;
  candidates: PosterCandidate[];
  /** Candidatos cujo album de posters inclui o path (já consultados na API). */
  posterAlbumHits?: PosterCandidate[];
}): PosterMatchOutcome {
  const normalized = normalizePosterPath(input.posterPath);
  if (!normalized) {
    return { kind: 'none' };
  }

  const album = input.posterAlbumHits ?? [];
  const byPrimary = input.candidates.filter(
    (item) =>
      item.posterPath != null && normalizePosterPath(item.posterPath) === normalized,
  );
  const pool = dedupeCandidates([...byPrimary, ...album]);
  if (pool.length === 0) {
    return { kind: 'none' };
  }

  const titleCompatible = pool.filter((candidate) => {
    const { match } = pickConfidentMatch({ title: input.title, year: null }, [candidate]);
    if (match != null) {
      return true;
    }
    return (
      titleTokensContained(input.title, candidate.title) ||
      (candidate.originalTitle
        ? titleTokensContained(input.title, candidate.originalTitle)
        : false)
    );
  });

  if (titleCompatible.length === 1) {
    return {
      kind: 'match',
      candidate: titleCompatible[0]!,
      method: 'poster_title',
      confidence: 'high',
    };
  }
  if (titleCompatible.length > 1) {
    const withYear = input.year != null
      ? titleCompatible.filter((c) => yearsClose(input.year, c.year))
      : titleCompatible;
    if (withYear.length === 1) {
      return {
        kind: 'match',
        candidate: withYear[0]!,
        method: 'poster_title',
        confidence: 'high',
      };
    }
    return {
      kind: 'ambiguous',
      candidate: titleCompatible[0]!,
      reason: 'vários candidatos com o mesmo poster e título compatível',
    };
  }

  // Poster bate, mas o nome da M3U diverge do título TMDB.
  const best = pool[0]!;
  const similarity = Math.max(
    titleSimilarity(input.title, best.title),
    best.originalTitle ? titleSimilarity(input.title, best.originalTitle) : 0,
  );
  const contained =
    titleTokensContained(input.title, best.title) ||
    (best.originalTitle ? titleTokensContained(input.title, best.originalTitle) : false);
  if (similarity < 0.35 && !contained) {
    return {
      kind: 'ambiguous',
      candidate: best,
      reason: 'poster TMDB diverge do nome da entrada M3U',
    };
  }

  // Um único candidato carrega esse poster e o nome não é hostil — aceita.
  if (pool.length === 1 && (similarity >= 0.45 || contained)) {
    return {
      kind: 'match',
      candidate: best,
      method: contained || similarity >= 0.6 ? 'poster_title' : 'poster_exact',
      confidence: contained || similarity >= 0.74 ? 'high' : 'medium',
    };
  }

  return {
    kind: 'ambiguous',
    candidate: best,
    reason: 'poster compartilhado entre candidatos sem título decisivo',
  };
}

export function methodFromTitleMatch(input: {
  year: number | null;
  yearMatched: boolean;
}): { method: IdentifyMethod; confidence: IdentifyConfidence } {
  if (input.year != null && input.yearMatched) {
    return { method: 'name_year', confidence: 'high' };
  }
  if (input.year != null && !input.yearMatched) {
    return { method: 'name', confidence: 'medium' };
  }
  return { method: 'name', confidence: 'medium' };
}

function yearsClose(expected: number | null, candidate: string | null) {
  if (expected == null || !candidate) {
    return false;
  }
  const year = Number(candidate);
  return Number.isFinite(year) && Math.abs(year - expected) <= 1;
}

function dedupeCandidates(items: PosterCandidate[]) {
  const map = new Map<number, PosterCandidate>();
  for (const item of items) {
    if (!map.has(item.tmdbId)) {
      map.set(item.tmdbId, item);
    }
  }
  return [...map.values()];
}
