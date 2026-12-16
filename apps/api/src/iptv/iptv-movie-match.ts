import { titleSimilarity } from '../library/identify.js';
import type { IdentifyConfidence, IdentifyMethod } from './iptv-poster-match.js';
import { normalizePosterPath } from './iptv-poster-match.js';
import {
  isAbbreviationOf,
  normalizeLooseTitle,
  significantTitleTokens,
  titleTokensContained,
} from './iptv-title-overlap.js';

export type MovieCandidate = {
  tmdbId: number;
  title: string;
  originalTitle?: string | null;
  year: string | null;
  posterPath: string | null;
  altTitles?: string[];
};

export type MovieEvidence = {
  posterExact: boolean;
  titleExact: boolean;
  titleAbbreviation: boolean;
  /** Todos os tokens significativos da M3U aparecem no título TMDB (ex.: "o Bárbaro" ⊂ "Conan, o Bárbaro"). */
  titleContained: boolean;
  altTitleMatch: boolean;
  yearMatch: boolean;
  similarity: number;
  matchedVia: string;
};

export type MovieMatchDecision =
  | {
      kind: 'match';
      candidate: MovieCandidate;
      score: number;
      evidence: MovieEvidence;
      method: IdentifyMethod;
      confidence: IdentifyConfidence;
    }
  | {
      kind: 'ambiguous';
      candidate: MovieCandidate | null;
      score: number;
      reason: string;
      ranked: Array<{ tmdbId: number; title: string; score: number }>;
    }
  | { kind: 'none'; reason: string };

const AUTO_HIGH = 0.86;
const AUTO_WITH_POSTER = 0.78;
/** Pôster TMDB exato + tokens do nome contidos no título oficial. */
const AUTO_POSTER_CONTAINED = 0.72;
const AUTO_UNIQUE_GAP = 0.08;

/** Gera variantes de busca sem inventar títulos longos demais. */
export function buildMovieSearchQueries(title: string): string[] {
  const trimmed = title.trim().replace(/\s+/g, ' ');
  if (!trimmed) {
    return [];
  }
  const variants = [trimmed];
  const withoutArticle = trimmed.replace(
    /^(o|a|os|as|um|uma|the|an|le|la|les|el|los|las)\s+/i,
    '',
  );
  if (withoutArticle && withoutArticle.toLowerCase() !== trimmed.toLowerCase()) {
    variants.push(withoutArticle);
  }
  // Remove pontuação fraca, mantendo palavras.
  const noPunct = trimmed.replace(/[,:;!?./\\|_]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (noPunct && noPunct.toLowerCase() !== trimmed.toLowerCase()) {
    variants.push(noPunct);
  }
  // Sem acentos (listas IPTV costumam misturar "Barbaro" / "Bárbaro").
  const ascii = normalizeLooseTitle(trimmed);
  if (ascii && ascii !== trimmed.toLowerCase()) {
    variants.push(ascii);
  }
  return [...new Set(variants)];
}

/**
 * Pontua um candidato combinando pôster, abreviação, título alternativo, ano e similaridade.
 * Não promove match só por um token curto isolado (ex.: "Duna").
 */
export function scoreMovieCandidate(input: {
  queryTitle: string;
  year: number | null;
  candidate: MovieCandidate;
  m3uPosterPath?: string | null;
}): { score: number; evidence: MovieEvidence; method: IdentifyMethod; confidence: IdentifyConfidence } {
  const titles = [
    input.candidate.title,
    input.candidate.originalTitle,
    ...(input.candidate.altTitles ?? []),
  ].filter((value): value is string => Boolean(value?.trim()));

  let bestSimilarity = 0;
  let titleExact = false;
  let titleAbbreviation = false;
  let titleContained = false;
  let altTitleMatch = false;
  let matchedVia = 'nenhuma';

  for (const [index, title] of titles.entries()) {
    const similarity = titleSimilarity(input.queryTitle, title);
    const exact = normalizeLoose(input.queryTitle) === normalizeLoose(title);
    const abbreviation = isAbbreviationOf(input.queryTitle, title);
    const contained = titleTokensContained(input.queryTitle, title);
    if (similarity > bestSimilarity) {
      bestSimilarity = similarity;
      matchedVia = index === 0 ? 'title' : index === 1 ? 'originalTitle' : 'altTitle';
    }
    if (exact) {
      titleExact = true;
      matchedVia = index === 0 ? 'title_exact' : index === 1 ? 'original_exact' : 'alt_exact';
    }
    if (abbreviation) {
      titleAbbreviation = true;
      if (!titleExact) {
        matchedVia = index <= 1 ? 'abbreviation' : 'alt_abbreviation';
      }
    }
    if (contained) {
      titleContained = true;
      if (!titleExact && !titleAbbreviation) {
        matchedVia = index <= 1 ? 'title_contained' : 'alt_contained';
      }
    }
    if (index >= 2 && (exact || abbreviation || contained || similarity >= 0.9)) {
      altTitleMatch = true;
    }
  }

  // Alt titles explícitos também contam quando o título principal já bateu por abreviação.
  if (!altTitleMatch && (input.candidate.altTitles?.length ?? 0) > 0) {
    for (const alt of input.candidate.altTitles ?? []) {
      if (
        normalizeLoose(input.queryTitle) === normalizeLoose(alt) ||
        isAbbreviationOf(input.queryTitle, alt) ||
        titleSimilarity(input.queryTitle, alt) >= 0.9
      ) {
        altTitleMatch = true;
        break;
      }
    }
  }

  const yearMatch =
    input.year != null &&
    input.candidate.year != null &&
    Number.isFinite(Number(input.candidate.year)) &&
    Math.abs(Number(input.candidate.year) - input.year) <= 1;

  const posterExact =
    Boolean(input.m3uPosterPath) &&
    input.candidate.posterPath != null &&
    normalizePosterPath(input.candidate.posterPath) ===
      normalizePosterPath(input.m3uPosterPath!);

  let score = bestSimilarity * 0.34;
  if (posterExact) score += 0.42;
  if (titleExact) score += 0.4;
  else if (altTitleMatch) score += 0.36;
  else if (titleAbbreviation) score += 0.32;
  else if (titleContained) {
    // Contenção parcial: forte com pôster; fraca sozinha (evita "Duna" → qualquer Duna:).
    score += posterExact ? 0.3 : significantTitleTokens(input.queryTitle).length >= 2 ? 0.18 : 0.06;
  }
  if (yearMatch) score += 0.14;
  score = Math.min(1, score);

  const evidence: MovieEvidence = {
    posterExact,
    titleExact,
    titleAbbreviation,
    titleContained,
    altTitleMatch,
    yearMatch,
    similarity: Math.round(bestSimilarity * 1000) / 1000,
    matchedVia,
  };

  const method = resolveMethod(evidence);
  const confidence = resolveConfidence(score, evidence);
  return { score, evidence, method, confidence };
}

export function pickMovieMatch(input: {
  queryTitle: string;
  year: number | null;
  candidates: MovieCandidate[];
  m3uPosterPath?: string | null;
}): MovieMatchDecision {
  if (input.candidates.length === 0) {
    return { kind: 'none', reason: 'nenhum candidato na busca TMDB' };
  }

  const ranked = input.candidates
    .map((candidate) => {
      const scored = scoreMovieCandidate({
        queryTitle: input.queryTitle,
        year: input.year,
        candidate,
        m3uPosterPath: input.m3uPosterPath,
      });
      return { candidate, ...scored };
    })
    .sort((left, right) => right.score - left.score);

  const best = ranked[0]!;
  const second = ranked[1];
  const slim = ranked.slice(0, 5).map((row) => ({
    tmdbId: row.candidate.tmdbId,
    title: row.candidate.title,
    score: Math.round(row.score * 1000) / 1000,
  }));

  // Poster exato com título totalmente hostil → nunca associa automaticamente.
  if (
    best.evidence.posterExact &&
    !best.evidence.titleExact &&
    !best.evidence.titleAbbreviation &&
    !best.evidence.titleContained &&
    !best.evidence.altTitleMatch &&
    best.evidence.similarity < 0.35
  ) {
    return {
      kind: 'ambiguous',
      candidate: best.candidate,
      score: best.score,
      reason: 'pôster TMDB diverge fortemente do nome da M3U',
      ranked: slim,
    };
  }

  const uniqueEnough =
    !second ||
    second.candidate.tmdbId === best.candidate.tmdbId ||
    best.score - second.score >= AUTO_UNIQUE_GAP;

  const auto =
    best.score >= AUTO_HIGH ||
    (best.evidence.posterExact && best.score >= AUTO_WITH_POSTER) ||
    (best.evidence.posterExact &&
      best.evidence.titleContained &&
      best.score >= AUTO_POSTER_CONTAINED) ||
    (best.evidence.yearMatch &&
      (best.evidence.titleAbbreviation ||
        best.evidence.altTitleMatch ||
        best.evidence.titleContained) &&
      best.score >= 0.8);

  if (!auto) {
    if (best.score >= 0.68) {
      return {
        kind: 'ambiguous',
        candidate: best.candidate,
        score: best.score,
        reason: 'confiança intermediária — precisa revisão',
        ranked: slim,
      };
    }
    return { kind: 'none', reason: 'nenhum candidato com evidência suficiente' };
  }

  if (!uniqueEnough) {
    return {
      kind: 'ambiguous',
      candidate: best.candidate,
      score: best.score,
      reason: 'candidatos com pontuação próxima',
      ranked: slim,
    };
  }

  return {
    kind: 'match',
    candidate: best.candidate,
    score: best.score,
    evidence: best.evidence,
    method: best.method,
    confidence: best.confidence,
  };
}

export { isAbbreviationOf, significantTitleTokens, titleTokensContained } from './iptv-title-overlap.js';

function resolveMethod(evidence: MovieEvidence): IdentifyMethod {
  if (
    evidence.posterExact &&
    (evidence.titleAbbreviation ||
      evidence.titleExact ||
      evidence.titleContained ||
      evidence.altTitleMatch)
  ) {
    return 'poster_title';
  }
  if (evidence.posterExact) {
    return 'poster_exact';
  }
  if (evidence.altTitleMatch) {
    return 'alt_title';
  }
  if (evidence.yearMatch && (evidence.titleExact || evidence.titleAbbreviation || evidence.similarity >= 0.74)) {
    return 'name_year';
  }
  return 'name';
}

function resolveConfidence(score: number, evidence: MovieEvidence): IdentifyConfidence {
  if (
    score >= 0.9 ||
    (evidence.posterExact && score >= AUTO_WITH_POSTER) ||
    (evidence.posterExact && evidence.titleContained && score >= AUTO_POSTER_CONTAINED)
  ) {
    return 'high';
  }
  if (score >= AUTO_HIGH) {
    return 'high';
  }
  if (score >= 0.74) {
    return 'medium';
  }
  return 'low';
}

function normalizeLoose(value: string) {
  return normalizeLooseTitle(value);
}
