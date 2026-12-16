/** Sobreposição de títulos M3U ↔ TMDB (tokens significativos). */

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

export function normalizeLooseTitle(value: string) {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Tokens significativos do título (sem artigos). */
export function significantTitleTokens(value: string): string[] {
  return normalizeLooseTitle(value)
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((token) => token && !ARTICLES.has(token));
}

/**
 * Tokens da consulta contidos no título candidato.
 * Token único curto (< 5) é fraco demais sozinho — exige pôster/ano na pontuação.
 */
export function titleTokensContained(query: string, candidate: string): boolean {
  const left = significantTitleTokens(query);
  const right = new Set(significantTitleTokens(candidate));
  if (left.length === 0) {
    return false;
  }
  if (left.length === 1 && (left[0]?.length ?? 0) < 5) {
    return false;
  }
  return left.every((token) => right.has(token));
}

export function isAbbreviationOf(query: string, candidate: string): boolean {
  const left = significantTitleTokens(query);
  const right = new Set(significantTitleTokens(candidate));
  if (left.length < 2) {
    return false;
  }
  if (!left.every((token) => right.has(token))) {
    return false;
  }
  const extra = right.size - left.length;
  return extra >= 1 && extra <= 4;
}
