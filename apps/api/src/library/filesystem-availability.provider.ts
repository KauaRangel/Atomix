import type { AvailabilityProvider } from './availability-provider.js';
import {
  hasIncompleteTempSuffix,
  isIncompleteVideoCandidate,
} from './incomplete-media.js';
import {
  hasIncompleteMediaProvenance,
  type AvailabilityInspectInput,
  type ByteAvailabilityReport,
  type MediaArrivalState,
} from './media-arrival.js';

const DEFAULT_OPAQUE_MIN_SIZE = 8 * 1024 * 1024;

/**
 * Provedor universal baseado só em filesystem (Bloco 1).
 *
 * Semântica estrita: o FS sozinho NÃO comprova conclusão de torrent.
 * Crescimento, quiet time, size estável e rename temp→final nunca promovem
 * para `complete`. Só preservam `complete` legado sem proveniência incomplete.
 */
export class FilesystemAvailabilityProvider implements AvailabilityProvider {
  readonly id = 'filesystem';

  supports(_absolutePath: string, sourceRelativePath: string): boolean {
    return isIncompleteVideoCandidate(sourceRelativePath) || Boolean(sourceRelativePath);
  }

  inspect(input: AvailabilityInspectInput): ByteAvailabilityReport {
    const now = input.now ?? Date.now();
    const opaqueMinSize = input.opaqueMinSize ?? DEFAULT_OPAQUE_MIN_SIZE;
    const size = Number.isFinite(input.size) ? Math.max(0, input.size) : 0;
    const mtimeMs = Number.isFinite(input.mtimeMs) ? input.mtimeMs : now;
    const temp = hasIncompleteTempSuffix(input.sourceRelativePath);
    const previous = input.previous ?? null;
    const minObserved = previous
      ? Math.min(previous.minObservedSize, previous.size, size)
      : size;
    const sizeChanged = Boolean(previous && previous.size !== size);
    const mtimeChanged = Boolean(previous && previous.mtimeMs !== mtimeMs);
    const grew = Boolean(previous && size > previous.size);
    const sawGrowth = minObserved < size;
    const changing = sizeChanged || mtimeChanged;
    const opaque = !temp && !sawGrowth && size >= opaqueMinSize;
    const incompleteProvenance = hasIncompleteMediaProvenance({
      size,
      minObservedSize: minObserved,
      priorAllocationMode: input.priorAllocationMode,
      hadTemporarySource: input.hadTemporarySource,
    });

    let allocationMode: ByteAvailabilityReport['allocationMode'] = 'unknown';
    if (temp || size <= 0) {
      allocationMode = sizeChanged || grew || !previous ? 'growing' : 'unknown';
    } else if (opaque) {
      allocationMode = 'opaque-preallocated';
    } else if (grew || sizeChanged || sawGrowth) {
      allocationMode = 'growing';
    }

    let arrivalState: MediaArrivalState = 'arriving';
    let completeHint = false;
    let confidence: ByteAvailabilityReport['confidence'] = 'low';

    if (changing || temp || size <= 0) {
      arrivalState = 'arriving';
      completeHint = false;
      confidence = temp || grew || sizeChanged ? 'medium' : 'low';
    } else if (
      input.priorArrivalState === 'complete' &&
      !incompleteProvenance
    ) {
      // Legado / complete sem sinais do pipeline incomplete — preservar.
      arrivalState = 'complete';
      completeHint = true;
      confidence = 'medium';
    } else {
      // Inclui: arriving, provisional, pause após crescimento, opaco,
      // rename temp→final, e falsos complete com proveniência incomplete.
      arrivalState = 'arriving';
      completeHint = false;
      confidence = sawGrowth || input.hadTemporarySource ? 'medium' : 'low';
    }

    // Prefixo diagnóstico: opaco ainda arriving não anuncia bytes jogáveis.
    const contiguousPrefixLength =
      !completeHint && allocationMode === 'opaque-preallocated' ? 0 : size;

    return {
      observedSize: size,
      allocationMode,
      allocatedRanges:
        contiguousPrefixLength > 0
          ? [{ offset: 0, length: contiguousPrefixLength }]
          : [],
      contiguousPrefixLength,
      confidence,
      completeHint,
      arrivalState,
      updatedAt: new Date(now).toISOString(),
    };
  }
}

export const filesystemAvailabilityProvider = new FilesystemAvailabilityProvider();
