import { describe, expect, it } from 'vitest';

/**
 * Espelha a regra do titleCache: consultas completas do player não podem
 * reutilizar (nem ser sobrescritas por) resultados de probe stopAfterFirst.
 */
function shouldUseTitleCache(options: {
  stopAfterFirst: boolean;
  cachedComplete: boolean;
  cachedFresh: boolean;
  aliveCount: number;
}) {
  if (!options.cachedFresh) {
    return false;
  }
  if (!options.stopAfterFirst && !options.cachedComplete) {
    return false;
  }
  return options.aliveCount > 0;
}

function shouldWriteTitleCache(options: {
  stopAfterFirst: boolean;
  previousComplete: boolean;
  previousFresh: boolean;
}) {
  if (
    options.stopAfterFirst &&
    options.previousComplete &&
    options.previousFresh
  ) {
    return false;
  }
  return true;
}

describe('addon title cache completeness', () => {
  it('ignora cache parcial quando o player pede a lista completa', () => {
    expect(
      shouldUseTitleCache({
        stopAfterFirst: false,
        cachedComplete: false,
        cachedFresh: true,
        aliveCount: 1,
      }),
    ).toBe(false);
  });

  it('reutiliza cache completo no seletor do player', () => {
    expect(
      shouldUseTitleCache({
        stopAfterFirst: false,
        cachedComplete: true,
        cachedFresh: true,
        aliveCount: 8,
      }),
    ).toBe(true);
  });

  it('permite probe usar cache parcial', () => {
    expect(
      shouldUseTitleCache({
        stopAfterFirst: true,
        cachedComplete: false,
        cachedFresh: true,
        aliveCount: 1,
      }),
    ).toBe(true);
  });

  it('não deixa probe sobrescrever cache completo', () => {
    expect(
      shouldWriteTitleCache({
        stopAfterFirst: true,
        previousComplete: true,
        previousFresh: true,
      }),
    ).toBe(false);
    expect(
      shouldWriteTitleCache({
        stopAfterFirst: false,
        previousComplete: false,
        previousFresh: true,
      }),
    ).toBe(true);
  });
});
