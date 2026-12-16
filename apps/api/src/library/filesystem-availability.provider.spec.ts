import { describe, expect, it } from 'vitest';
import { FilesystemAvailabilityProvider } from './filesystem-availability.provider.js';
import { hasIncompleteMediaProvenance } from './media-arrival.js';

describe('FilesystemAvailabilityProvider — semântica estrita de complete', () => {
  const provider = new FilesystemAvailabilityProvider();

  it('1–3. crescimento 1→4 GB + quiet (15s / 15min / 2h) permanece arriving', () => {
    const previous = {
      size: 4 * 1024 ** 3,
      mtimeMs: 1_000,
      minObservedSize: 1 * 1024 ** 3,
    };
    for (const quietMs of [15_000, 15 * 60_000, 2 * 60 * 60_000]) {
      const report = provider.inspect({
        absolutePath: 'C:/media/Partial.mkv',
        sourceRelativePath: 'Partial.mkv',
        size: 4 * 1024 ** 3,
        mtimeMs: 1_000,
        now: 1_000 + quietMs,
        previous,
        priorArrivalState: 'arriving',
        priorAllocationMode: 'growing',
      });
      expect(report.arrivalState, `quiet=${quietMs}`).toBe('arriving');
      expect(report.completeHint, `quiet=${quietMs}`).toBe(false);
      expect(report.allocationMode).toBe('growing');
    }
  });

  it('4. reinício com minObservedSize persistido não promove', () => {
    const report = provider.inspect({
      absolutePath: 'C:/media/Restart.mkv',
      sourceRelativePath: 'Restart.mkv',
      size: 4_000_000_000,
      mtimeMs: 10_000,
      now: 10_000 + 3_600_000,
      previous: {
        size: 4_000_000_000,
        mtimeMs: 10_000,
        minObservedSize: 500_000_000,
      },
      priorArrivalState: 'arriving',
      priorAllocationMode: 'growing',
    });
    expect(report.arrivalState).toBe('arriving');
    expect(report.completeHint).toBe(false);
  });

  it('5. rename .part→.mkv com prior arriving permanece arriving', () => {
    const report = provider.inspect({
      absolutePath: 'C:/media/Movie.mkv',
      sourceRelativePath: 'Movie.mkv',
      size: 20 * 1024 * 1024,
      mtimeMs: 1_000,
      now: 60_000,
      previous: {
        size: 20 * 1024 * 1024,
        mtimeMs: 1_000,
        minObservedSize: 20 * 1024 * 1024,
      },
      priorArrivalState: 'arriving',
      hadTemporarySource: true,
      priorAllocationMode: 'opaque-preallocated',
    });
    expect(report.arrivalState).toBe('arriving');
    expect(report.completeHint).toBe(false);
  });

  it('6. opaco pausado permanece arriving', () => {
    const report = provider.inspect({
      absolutePath: 'C:/media/Opaque.mkv',
      sourceRelativePath: 'Opaque.mkv',
      size: 50 * 1024 * 1024,
      mtimeMs: 1_000,
      now: 1_000 + 20 * 60_000,
      previous: {
        size: 50 * 1024 * 1024,
        mtimeMs: 1_000,
        minObservedSize: 50 * 1024 * 1024,
      },
      priorArrivalState: 'arriving',
      priorAllocationMode: 'opaque-preallocated',
    });
    expect(report.allocationMode).toBe('opaque-preallocated');
    expect(report.arrivalState).toBe('arriving');
    expect(report.contiguousPrefixLength).toBe(0);
  });

  it('7. complete legítimo sem proveniência incomplete é preservado', () => {
    const report = provider.inspect({
      absolutePath: 'C:/media/Library.mkv',
      sourceRelativePath: 'Library.mkv',
      size: 40 * 1024 * 1024,
      mtimeMs: 1_000,
      now: 30_000,
      previous: {
        size: 40 * 1024 * 1024,
        mtimeMs: 1_000,
        minObservedSize: 40 * 1024 * 1024,
      },
      priorArrivalState: 'complete',
      priorAllocationMode: null,
      hadTemporarySource: false,
    });
    expect(report.arrivalState).toBe('complete');
    expect(report.completeHint).toBe(true);
  });

  it('8–9. complete que volta a crescer vira arriving e não re-promove ao pausar', () => {
    const growing = provider.inspect({
      absolutePath: 'C:/media/WasComplete.mkv',
      sourceRelativePath: 'WasComplete.mkv',
      size: 50 * 1024 * 1024,
      mtimeMs: 5_000,
      now: 5_000,
      previous: {
        size: 40 * 1024 * 1024,
        mtimeMs: 1_000,
        minObservedSize: 40 * 1024 * 1024,
      },
      priorArrivalState: 'complete',
      priorAllocationMode: null,
    });
    expect(growing.arrivalState).toBe('arriving');
    expect(growing.completeHint).toBe(false);

    const pausedAgain = provider.inspect({
      absolutePath: 'C:/media/WasComplete.mkv',
      sourceRelativePath: 'WasComplete.mkv',
      size: 50 * 1024 * 1024,
      mtimeMs: 5_000,
      now: 5_000 + 2 * 60 * 60_000,
      previous: {
        size: 50 * 1024 * 1024,
        mtimeMs: 5_000,
        minObservedSize: 40 * 1024 * 1024,
      },
      priorArrivalState: 'arriving',
      priorAllocationMode: 'growing',
      hadTemporarySource: false,
    });
    expect(pausedAgain.arrivalState).toBe('arriving');
    expect(pausedAgain.completeHint).toBe(false);
  });

  it('rebaixa falso complete persistido com proveniência incomplete', () => {
    expect(
      hasIncompleteMediaProvenance({
        size: 4_000_000_000,
        minObservedSize: 1_000_000_000,
        priorAllocationMode: 'growing',
      }),
    ).toBe(true);

    const report = provider.inspect({
      absolutePath: 'C:/media/FalseComplete.mkv',
      sourceRelativePath: 'FalseComplete.mkv',
      size: 4_000_000_000,
      mtimeMs: 1_000,
      now: 100_000,
      previous: {
        size: 4_000_000_000,
        mtimeMs: 1_000,
        minObservedSize: 1_000_000_000,
      },
      priorArrivalState: 'complete',
      priorAllocationMode: 'growing',
    });
    expect(report.arrivalState).toBe('arriving');
    expect(report.completeHint).toBe(false);
  });

  it('sufixo temporário nunca é complete', () => {
    const report = provider.inspect({
      absolutePath: 'C:/media/Movie.mkv.part',
      sourceRelativePath: 'Movie.mkv.part',
      size: 8_000_000,
      mtimeMs: 1_000,
      now: 60_000,
      previous: { size: 8_000_000, mtimeMs: 1_000, minObservedSize: 1_000_000 },
      priorArrivalState: 'arriving',
    });
    expect(report.arrivalState).toBe('arriving');
    expect(report.completeHint).toBe(false);
  });
});
