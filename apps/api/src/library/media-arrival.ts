/**
 * Contratos do Bloco 1 (play-while-downloading): estado de chegada e
 * disponibilidade de bytes. Playback progressivo (Etapas 2–3) consome estes tipos.
 */

export type MediaArrivalState = 'complete' | 'arriving' | 'provisional';

export type AllocationMode =
  | 'sparse-map'
  | 'growing'
  | 'opaque-preallocated'
  | 'unknown';

export type AvailabilityConfidence = 'high' | 'medium' | 'low';

export type ByteRange = {
  offset: number;
  length: number;
};

export type ByteAvailabilityReport = {
  observedSize: number;
  allocationMode: AllocationMode;
  allocatedRanges: ByteRange[];
  contiguousPrefixLength: number;
  confidence: AvailabilityConfidence;
  completeHint: boolean;
  arrivalState: MediaArrivalState;
  updatedAt: string;
};

export type AvailabilityInspectInput = {
  absolutePath: string;
  sourceRelativePath: string;
  size: number;
  mtimeMs: number;
  now?: number;
  /** Histórico leve do FilesystemProvider (crescimento observado / diagnóstico). */
  previous?: {
    size: number;
    mtimeMs: number;
    minObservedSize: number;
  } | null;
  /**
   * Estado anterior do item.
   * `complete` só é preservado se não houver proveniência de incomplete-media.
   */
  priorArrivalState?: MediaArrivalState | null;
  /** allocationMode já persistido (ajuda a detectar falsos complete antigos). */
  priorAllocationMode?: AllocationMode | null;
  /** Já foi visto com sufixo temp — diagnóstico; não promove a complete. */
  hadTemporarySource?: boolean;
  promoteQuietMs?: number;
  /** @deprecated Inerte; não promove. */
  opaquePromoteMs?: number;
  opaqueMinSize?: number;
};

/**
 * Sinais de que o item passou pelo pipeline incomplete-media.
 * Usado para não preservar falsos `complete` gravados por regras antigas,
 * sem rebaixar itens legados sem esses campos.
 */
export function hasIncompleteMediaProvenance(input: {
  size: number;
  minObservedSize?: number | null;
  priorAllocationMode?: AllocationMode | null;
  hadTemporarySource?: boolean;
}): boolean {
  const min = input.minObservedSize;
  if (min != null && Number.isFinite(min) && min < input.size) {
    return true;
  }
  if (
    input.priorAllocationMode === 'growing' ||
    input.priorAllocationMode === 'opaque-preallocated'
  ) {
    return true;
  }
  if (input.hadTemporarySource) {
    return true;
  }
  return false;
}
