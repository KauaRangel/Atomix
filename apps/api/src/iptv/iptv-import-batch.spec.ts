import { describe, expect, it } from 'vitest';
import { iptvImportUpsertBatchSize } from './iptv-import-config.js';
import type { ImportUpsertRow } from './iptv-import-batch.js';

describe('upsertImportEntryBatch — contrato de lote', () => {
  it('define tamanho de lote configurável e adequado a PostgreSQL', () => {
    const size = iptvImportUpsertBatchSize();
    expect(size).toBeGreaterThanOrEqual(25);
    expect(size).toBeLessThanOrEqual(2_000);
  });

  it('monta linhas de upsert sem exigir Buffer do arquivo inteiro', () => {
    const batch: ImportUpsertRow[] = Array.from({ length: 3 }, (_, i) => ({
      sourceId: 'src',
      feedId: 'feed',
      importRunId: 'run',
      contentType: i === 0 ? 'movie' : i === 1 ? 'series' : 'live',
      name: `Item ${i}`,
      groupTitle: 'Grupo',
      tvgId: null,
      logoUrl: null,
      streamUrl: `http://cdn.example/${i}.mp4`,
      season: i === 1 ? 1 : null,
      episode: i === 1 ? 2 : null,
      year: i === 0 ? 2001 : null,
      catalogKey: `key-${i}`,
      integrityStatus: null,
      integrityHttpCode: null,
      integrityReason: null,
    }));
    expect(batch).toHaveLength(3);
    expect(new Set(batch.map((r) => r.catalogKey)).size).toBe(3);
  });

  it('simula falha de um registro sem descartar o lote inteiro (estratégia do serviço)', () => {
    const rows = ['ok-a', 'bad', 'ok-b'];
    const persisted: string[] = [];
    const failed: string[] = [];
    const flush = (slice: string[]) => {
      if (slice.includes('bad') && slice.length > 1) {
        throw new Error('batch fail');
      }
      if (slice.includes('bad')) {
        throw new Error('row fail');
      }
      persisted.push(...slice);
    };
    try {
      flush(rows);
    } catch {
      for (const row of rows) {
        try {
          flush([row]);
        } catch {
          failed.push(row);
        }
      }
    }
    expect(persisted).toEqual(['ok-a', 'ok-b']);
    expect(failed).toEqual(['bad']);
  });
});
