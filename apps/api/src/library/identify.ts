import {
  cleanTitle,
  imdbIdFrom,
  normalizeTitle,
  releaseYear,
  tmdbIdFrom,
} from './filename-parse.js';

const ARTICLES = new Set([
  'a',
  'an',
  'the',
  'o',
  'os',
  'as',
  'um',
  'uma',
  'de',
  'da',
  'do',
  'das',
  'dos',
  'e',
  'and',
]);

const SEASON_FOLDER = /season[\s._-]*\d{1,2}|temporada[\s._-]*\d{1,2}/i;
const GENERIC_FOLDER =
  /^(filmes?|movies?|series|séries|tv|shows?|downloads?|videos?|media)$/i;

export type IdentifyQuery = {
  source: 'file' | 'folder' | 'imdb' | 'tmdb' | 'nfo';
  title: string;
  year: number | null;
  imdbId: string | null;
  tmdbId: number | null;
};

export type IdentifyCandidate = {
  tmdbId: number;
  title: string;
  originalTitle?: string | null;
  year: string | null;
};

export type RankedCandidate = {
  tmdbId: number;
  title: string;
  year: string | null;
  score: number;
};

export function buildSearchQueries(relativePath: string): IdentifyQuery[] {
  const parts = relativePath.split(/[/\\]/).filter(Boolean);
  const fileName = parts[parts.length - 1] ?? '';
  const stem = fileName.replace(/\.[^.]+$/, '');
  const parent = parts.length > 1 ? parts[parts.length - 2] : '';
  const folder = SEASON_FOLDER.test(parent) ? (parts[0] ?? '') : parent;
  const fileTitle = cleanTitle(stem);
  const folderTitle = folder ? cleanTitle(folder) : '';
  const fileYear = releaseYear(stem);
  const folderYear = folder ? releaseYear(folder) : null;
  const year = fileYear ?? folderYear;
  const queries: IdentifyQuery[] = [];
  const seen = new Set<string>();
  const push = (query: IdentifyQuery) => {
    const key = `${query.source}|${query.tmdbId ?? ''}|${query.imdbId ?? ''}|${normalizeTitle(query.title)}|${query.year ?? ''}`;
    if (!query.tmdbId && !query.imdbId && !query.title) {
      return;
    }
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    queries.push(query);
  };

  const providerId = tmdbIdFrom(relativePath);
  if (providerId) {
    push({
      source: 'tmdb',
      title: fileTitle || folderTitle,
      year,
      imdbId: null,
      tmdbId: providerId,
    });
  }
  const imdbId = imdbIdFrom(relativePath);
  if (imdbId) {
    push({
      source: 'imdb',
      title: fileTitle || folderTitle,
      year,
      imdbId,
      tmdbId: null,
    });
  }
  if (fileTitle) {
    push({ source: 'file', title: fileTitle, year, imdbId: null, tmdbId: null });
    if (year) {
      push({ source: 'file', title: fileTitle, year: null, imdbId: null, tmdbId: null });
    }
  }
  if (
    folderTitle &&
    !GENERIC_FOLDER.test(folderTitle) &&
    normalizeTitle(folderTitle) !== normalizeTitle(fileTitle)
  ) {
    push({
      source: 'folder',
      title: folderTitle,
      year: folderYear ?? fileYear,
      imdbId: null,
      tmdbId: null,
    });
    push({ source: 'folder', title: folderTitle, year: null, imdbId: null, tmdbId: null });
  }
  return queries;
}

export function titleSimilarity(left: string, right: string): number {
  const a = significantTokens(left);
  const b = significantTokens(right);
  if (a.length === 0 || b.length === 0) {
    return 0;
  }
  if (a.join(' ') === b.join(' ')) {
    return 1;
  }
  const rightSet = new Set(b);
  let shared = 0;
  for (const token of new Set(a)) {
    if (rightSet.has(token)) {
      shared += 1;
    }
  }
  return (2 * shared) / (new Set(a).size + rightSet.size);
}

export function pickConfidentMatch<T extends IdentifyCandidate>(
  query: { title: string; year: number | null },
  candidates: T[],
): { match: T | null; ranked: RankedCandidate[]; reason: string } {
  const ranked = candidates
    .map((candidate) => ({
      candidate,
      tmdbId: candidate.tmdbId,
      title: candidate.title,
      year: candidate.year,
      score: scoreCandidate(query, candidate),
    }))
    .sort((left, right) => right.score - left.score);
  const slim = ranked.slice(0, 5).map(({ tmdbId, title, year, score }) => ({
    tmdbId,
    title,
    year,
    score: Math.round(score * 1000) / 1000,
  }));
  const best = ranked[0];
  const second = ranked[1];
  if (!best || best.score < 0.74) {
    return { match: null, ranked: slim, reason: 'nenhum candidato parecido o suficiente' };
  }
  const yearMatches = yearsAgree(query.year, best.year);
  if (!(best.score >= 0.9 || (yearMatches && best.score >= 0.74))) {
    return {
      match: null,
      ranked: slim,
      reason: 'semelhança insuficiente sem confirmação de ano',
    };
  }
  if (
    second &&
    second.tmdbId !== best.tmdbId &&
    second.score >= best.score - 0.04 &&
    yearsAgree(query.year, second.year) === yearMatches
  ) {
    return { match: null, ranked: slim, reason: 'candidatos parecidos demais' };
  }
  return {
    match: best.candidate,
    ranked: slim,
    reason: yearMatches ? 'título e ano conferem' : 'título muito parecido',
  };
}

function scoreCandidate(
  query: { title: string; year: number | null },
  candidate: IdentifyCandidate,
): number {
  const similarity = Math.max(
    titleSimilarity(query.title, candidate.title),
    candidate.originalTitle ? titleSimilarity(query.title, candidate.originalTitle) : 0,
    containedTitleScore(query.title, candidate.title),
    candidate.originalTitle ? containedTitleScore(query.title, candidate.originalTitle) : 0,
  );
  if (query.year == null || !candidate.year) {
    return similarity;
  }
  const year = Number(candidate.year);
  if (!Number.isFinite(year)) {
    return similarity;
  }
  if (Math.abs(year - query.year) > 1) {
    return Math.min(similarity, 0.2);
  }
  if (year === query.year) {
    return Math.min(1, similarity + 0.05);
  }
  return similarity;
}

function yearsAgree(expected: number | null, candidate: string | null): boolean {
  if (expected == null || !candidate) {
    return false;
  }
  const year = Number(candidate);
  return Number.isFinite(year) && Math.abs(year - expected) <= 1;
}

function containedTitleScore(query: string, candidate: string): number {
  const left = significantTokens(query);
  const right = new Set(significantTokens(candidate));
  if (left.length < 3 || !left.every((token) => right.has(token))) {
    return 0;
  }
  return 0.93;
}

function significantTokens(value: string): string[] {
  return normalizeTitle(value)
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((token) => token && !ARTICLES.has(token));
}
