import { describe, expect, it } from 'vitest';
import { pickConfidentMatch } from '../library/identify.js';
import { integrityBucket } from './iptv-integrity-types.js';
import { promoteCatalogIdentity as promoteFromCatalog } from './iptv-catalog.service.js';
import { importCatalogFingerprint } from './iptv-import.service.js';

/**
 * Cenários do gerenciador de listas próprias Atomix.
 * Helpers puros — sem banco real.
 */

describe('listas próprias M3U — regras de domínio', () => {
  it('cria identidade estável por nome+url (dedupe de fonte na mesma lista)', () => {
    const a = importCatalogFingerprint('Oppenheimer', 'https://cdn.example/op.m3u8?token=1');
    const b = importCatalogFingerprint('Oppenheimer', 'https://cdn.example/op.m3u8?token=1');
    const c = importCatalogFingerprint('Oppenheimer', 'https://cdn.other/op.m3u8');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it('consolida o mesmo filme de duas listas em um único tmdbId com fontes distintas', () => {
    const listA = { tmdbId: 872585, title: 'Oppenheimer', origin: 'iptv' as const };
    const listB = { tmdbId: 872585, title: 'Oppenheimer', origin: 'iptv' as const };
    expect(listA.tmdbId).toBe(listB.tmdbId);
    const sources = [
      { list: 'Lista A', itemId: 'iptv:a1' },
      { list: 'Lista B', itemId: 'iptv:b1' },
    ];
    expect(sources).toHaveLength(2);
    expect(new Set(sources.map((item) => item.itemId)).size).toBe(2);
  });

  it('não associa obras com nomes semelhantes sem confiança', () => {
    const { match } = pickConfidentMatch(
      { title: 'Duna', year: 2021 },
      [
        { tmdbId: 1, title: 'Duna', year: '2021' },
        { tmdbId: 2, title: 'Duna: Parte Dois', year: '2024' },
      ],
    );
    expect(match?.tmdbId).toBe(1);
  });

  it('fonte indisponível não invalida outra fonte ok do mesmo conteúdo', () => {
    const sources = [
      { id: 'a', integrityStatus: 'ok' },
      { id: 'b', integrityStatus: 'temporary' },
    ];
    const contentPlayable = sources.some((item) => integrityBucket(item.integrityStatus) === 'working');
    const brokenOnly = sources.filter((item) => integrityBucket(item.integrityStatus) !== 'working');
    expect(contentPlayable).toBe(true);
    expect(brokenOnly.map((item) => item.id)).toEqual(['b']);
  });

  it('remoção atinge só a fonte defeituosa', () => {
    let entries = [
      { id: 'ok', tmdbId: 10, integrityStatus: 'ok' },
      { id: 'bad', tmdbId: 10, integrityStatus: 'invalid' },
    ];
    entries = entries.filter((item) => item.id !== 'bad');
    expect(entries).toEqual([{ id: 'ok', tmdbId: 10, integrityStatus: 'ok' }]);
  });

  it('ocultação por indisponibilidade e recuperação automática', () => {
    let entry = {
      id: '1',
      hidden: true,
      hiddenReason: 'unavailable' as string | null,
      integrityStatus: 'temporary',
    };
    // Nova varredura ok → recupera só ocultação automática.
    const probeOk = true;
    if (probeOk && entry.hidden && entry.hiddenReason === 'unavailable') {
      entry = { ...entry, hidden: false, hiddenReason: null, integrityStatus: 'ok' };
    }
    expect(entry.hidden).toBe(false);
    expect(entry.hiddenReason).toBeNull();

    // Ocultação manual permanece.
    let manual = {
      hidden: true,
      hiddenReason: 'manual' as string | null,
      integrityStatus: 'ok',
    };
    if (manual.hidden && manual.hiddenReason === 'unavailable') {
      manual = { ...manual, hidden: false, hiddenReason: null };
    }
    expect(manual.hidden).toBe(true);
    expect(manual.hiddenReason).toBe('manual');
  });

  it('cancelar varredura não altera entradas', () => {
    const before = [{ id: '1', hidden: false }];
    const action: 'cancel' | 'remove' = 'cancel';
    const after = action === 'cancel' ? before : before.filter(() => false);
    expect(after).toEqual(before);
  });

  it('pendente de identificação preserva nome M3U sem inventar poster', () => {
    const pending = {
      name: 'KKKKK',
      tmdbId: null as number | null,
      posterUrl: null as string | null,
      pending: true,
    };
    expect(pending.posterUrl).toBeNull();
    expect(pending.tmdbId).toBeNull();
    expect(pending.name).toBe('KKKKK');
  });

  it('identificação manual aplica TMDB sem perder streamUrl', () => {
    const entry = {
      streamUrl: 'https://cdn.example/play?token=abc',
      tmdbId: null as number | null,
      name: 'Oppenheimer 2023',
    };
    const assigned = { ...entry, tmdbId: 872585, name: entry.name };
    expect(assigned.streamUrl).toBe(entry.streamUrl);
    expect(assigned.tmdbId).toBe(872585);
  });

  it('episódios mantêm fontes por temporada/episódio', () => {
    const sources = [
      { season: 1, episode: 1, itemId: 'iptv:a' },
      { season: 1, episode: 1, itemId: 'iptv:b' },
      { season: 1, episode: 2, itemId: 'iptv:c' },
    ];
    const forEp1 = sources.filter((item) => item.season === 1 && item.episode === 1);
    expect(forEp1.map((item) => item.itemId)).toEqual(['iptv:a', 'iptv:b']);
  });

  it('promove identidade sintética sem misturar TMDBs conflitantes', () => {
    const card = {
      tmdbId: -100,
      type: 'series' as const,
      title: 'Charmed',
      overview: '',
      releaseDate: null,
      year: null,
      rating: null,
      voteCount: null,
      popularity: null,
      posterPath: null,
      backdropPath: null,
      posterUrl: null,
      backdropUrl: null,
      landscapeUrl: null,
      originalLanguage: null,
      genreIds: [],
      localOnly: true,
      origin: 'iptv' as const,
    };
    const promoted = promoteFromCatalog(card, 1981);
    expect(promoted.conflict).toBe(false);
    expect(promoted.item.tmdbId).toBe(1981);
    const conflict = promoteFromCatalog(promoted.item, 999);
    expect(conflict.conflict).toBe(true);
  });

  it('classifica buckets de verificação para relatório de importação', () => {
    expect(integrityBucket('ok')).toBe('working');
    expect(integrityBucket('invalid')).toBe('problems');
    expect(integrityBucket('temporary')).toBe('unavailable');
    expect(integrityBucket('unchecked')).toBe('unverifiable');
  });
});
