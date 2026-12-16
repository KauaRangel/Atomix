/** Fase dentro de uma cópia da sequência [0, unit). */
export function shelfLoopPhase(scrollLeft: number, unit: number): number {
  if (unit <= 0) {
    return 0;
  }
  return ((scrollLeft % unit) + unit) % unit;
}

/** Mantém a mesma fase, sempre na cópia do meio [unit, 2·unit). */
export function shelfLoopCenteredScroll(scrollLeft: number, unit: number): number {
  if (unit <= 0) {
    return scrollLeft;
  }
  return unit + shelfLoopPhase(scrollLeft, unit);
}

/** Fora da faixa segura da cópia do meio — precisa recentrar sem mudar o que se vê. */
export function shelfLoopNeedsNormalize(scrollLeft: number, unit: number): boolean {
  if (unit <= 0) {
    return false;
  }
  return scrollLeft < unit * 0.5 || scrollLeft >= unit * 1.5;
}

/**
 * Índice do card cujo início fica mais perto da borda esquerda do viewport.
 * Assim o 1º card visível nunca fica “cortado” no meio.
 */
export function shelfNearestCardIndex(offsets: number[], scrollLeft: number): number {
  if (offsets.length === 0) {
    return 0;
  }
  let best = 0;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < offsets.length; i++) {
    const dist = Math.abs(offsets[i]! - scrollLeft);
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  return best;
}

/**
 * Alvo de scroll alinhado ao início de um card.
 * Avança/recua `pageCards` a partir do card mais perto da borda esquerda.
 */
export function shelfAlignedScrollTarget(
  offsets: number[],
  scrollLeft: number,
  direction: -1 | 1,
  pageCards: number,
): number {
  if (offsets.length === 0) {
    return scrollLeft;
  }
  const current = shelfNearestCardIndex(offsets, scrollLeft);
  const step = Math.max(1, pageCards);
  const next = Math.min(
    offsets.length - 1,
    Math.max(0, current + direction * step),
  );
  return offsets[next]!;
}

/** Quantos cards cabem quase inteiros na largura visível (sobra o “peek” à direita). */
export function shelfPageCardCount(viewportWidth: number, stride: number): number {
  if (stride <= 0) {
    return 1;
  }
  return Math.max(1, Math.floor(viewportWidth / stride));
}
