import { describe, expect, it } from 'vitest';
import {
  fileStillArriving,
  fileUnchanged,
  isKidsCertification,
  laterAddedAt,
  onlyFileBytesChanged,
  readNfoFields,
} from './local-facts.js';

describe('fatos locais da biblioteca', () => {
  it('não reconsulta um arquivo identificado que não mudou', () => {
    expect(
      fileUnchanged(
        { identified: true, fileSize: 10, fileModifiedAt: '2026-01-01T00:00:00.000Z' },
        10,
        '2026-01-01T00:00:00.000Z',
      ),
    ).toBe(true);
    expect(fileUnchanged({ identified: true, fileSize: 10, fileModifiedAt: '2026-01-01T00:00:00.000Z' }, 11, '2026-01-01T00:00:00.000Z')).toBe(false);
    expect(fileUnchanged({ identified: false, fileSize: 10, fileModifiedAt: '2026-01-01T00:00:00.000Z' }, 10, '2026-01-01T00:00:00.000Z')).toBe(false);
  });

  it('detecta mudança só de bytes em item já identificado', () => {
    expect(
      onlyFileBytesChanged(
        { identified: true, tmdbId: 1, fileSize: 10, fileModifiedAt: '2026-01-01T00:00:00.000Z' },
        20,
        '2026-01-01T00:00:00.000Z',
      ),
    ).toBe(true);
    expect(
      onlyFileBytesChanged(
        { identified: true, tmdbId: 1, fileSize: 10, fileModifiedAt: '2026-01-01T00:00:00.000Z' },
        10,
        '2026-01-01T00:00:00.000Z',
      ),
    ).toBe(false);
  });

  it('ignora arquivo vazio ou recém-gravado', () => {
    expect(fileStillArriving(0, Date.now() - 60_000)).toBe(true);
    expect(fileStillArriving(100, Date.now() - 1_000)).toBe(true);
    expect(fileStillArriving(100, Date.now() - 30_000)).toBe(false);
  });

  it('lê o identificador do NFO sem substituir o arquivo de vídeo', () => {
    const fields = readNfoFields('<movie><title>Exemplo</title><tmdbid>550</tmdbid><year>1999</year></movie>');
    expect(fields).toMatchObject({ tmdbId: 550, title: 'Exemplo', year: 1999, imdbId: null });
    expect(
      readNfoFields('<movie><imdbid>tt0133093</imdbid></movie>').imdbId,
    ).toBe('tt0133093');
  });

  it('guarda a entrada mais recente quando o mesmo título tem outro arquivo', () => {
    expect(laterAddedAt('2024-01-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z')).toBe(
      '2026-02-01T00:00:00.000Z',
    );
    expect(laterAddedAt('2026-02-01T00:00:00.000Z', '2024-01-01T00:00:00.000Z')).toBe(
      '2026-02-01T00:00:00.000Z',
    );
    expect(laterAddedAt(null, null)).toBeNull();
  });

  it('só considera infantil uma classificação que realmente existe', () => {
    expect(isKidsCertification('L')).toBe(true);
    expect(isKidsCertification('14')).toBe(false);
    expect(isKidsCertification(null)).toBe(false);
  });
});
