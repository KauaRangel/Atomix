import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  classifyProgress,
  contentProgressKey,
  continueResumeKey,
  parseContentProgressKey,
  pickContinueEntries,
  progressFraction,
} from './playback-progress.js';
import { PlaybackProgressService } from './playback-progress.service.js';

describe('contentProgressKey', () => {
  it('identifica filme e episódio de forma estável', () => {
    expect(contentProgressKey({ type: 'movie', tmdbId: 550 })).toBe('content:movie:550');
    expect(
      contentProgressKey({ type: 'series', tmdbId: 1396, season: 1, episode: 5 }),
    ).toBe('content:series:1396:1:5');
    expect(contentProgressKey({ type: 'series', tmdbId: 1396, season: 1 })).toBeNull();
    expect(parseContentProgressKey('content:movie:550')).toEqual({
      type: 'movie',
      tmdbId: 550,
      season: null,
      episode: null,
    });
    expect(parseContentProgressKey('content:series:1396:1:5')).toEqual({
      type: 'series',
      tmdbId: 1396,
      season: 1,
      episode: 5,
    });
  });
});

describe('classifyProgress', () => {
  it('ignora o que quase não foi reproduzido', () => {
    expect(classifyProgress(0, 3600)).toBe('ignore');
    expect(classifyProgress(9, 3600)).toBe('ignore');
  });

  it('mantém em aberto um título iniciado e não concluído', () => {
    expect(classifyProgress(40, 3600)).toBe('open');
    expect(classifyProgress(40, 0)).toBe('open');
  });

  it('marca como concluído perto do fim', () => {
    expect(classifyProgress(3300, 3600)).toBe('done');
  });
});

describe('prateleira continuar assistindo', () => {
  const episode = (itemId: string, episodeNumber: number, updatedAt: string) => ({
    itemId,
    key: continueResumeKey({
      id: itemId,
      season: 1,
      tmdbId: 42,
      title: 'Série X',
    }),
    episodeNumber,
    updatedAt,
    positionSeconds: episodeNumber === 1 ? 100 : 240,
  });

  it('mantém um card por série e aponta para o episódio retomado por último', () => {
    const first = episode('ep-1', 1, '2026-10-30T01:00:00.000Z');
    const fifth = episode('ep-5', 5, '2026-10-30T02:00:00.000Z');
    const picked = pickContinueEntries([first, fifth]);
    expect(picked).toEqual([fifth]);

    const back = episode('ep-1', 1, '2026-10-30T03:00:00.000Z');
    expect(pickContinueEntries([back, fifth]).map((item) => item.itemId)).toEqual(['ep-1']);
  });

  it('unifica cópias do mesmo filme e separa títulos diferentes', () => {
    const movieALocal = {
      itemId: 'movie-a',
      key: continueResumeKey({ id: 'movie-a', season: null, tmdbId: 7, title: 'Filme A' }),
      updatedAt: '2026-10-30T01:00:00.000Z',
    };
    const movieAIptv = {
      itemId: 'iptv:copy',
      key: continueResumeKey({ id: 'iptv:copy', season: null, tmdbId: 7, title: 'Filme A' }),
      updatedAt: '2026-10-30T01:30:00.000Z',
    };
    expect(pickContinueEntries([movieALocal, movieAIptv]).map((item) => item.itemId)).toEqual([
      'iptv:copy',
    ]);
    const movieA = movieALocal;
    const movieB = {
      itemId: 'movie-b',
      key: continueResumeKey({ id: 'movie-b', season: null, tmdbId: 8, title: 'Filme B' }),
      updatedAt: '2026-10-30T02:00:00.000Z',
    };
    const otherSeries = {
      itemId: 'other',
      key: continueResumeKey({ id: 'other', season: 1, tmdbId: 99, title: 'Outra' }),
      updatedAt: '2026-10-30T01:30:00.000Z',
    };
    expect(pickContinueEntries([movieA, movieB, otherSeries]).map((item) => item.itemId)).toEqual([
      'movie-b',
      'other',
      'movie-a',
    ]);
    const profileA = pickContinueEntries([
      episode('ep-1', 1, '2026-10-30T04:00:00.000Z'),
    ]);
    const profileB = pickContinueEntries([
      episode('ep-5', 5, '2026-10-30T04:00:00.000Z'),
    ]);
    expect(profileA.map((item) => item.itemId)).toEqual(['ep-1']);
    expect(profileB.map((item) => item.itemId)).toEqual(['ep-5']);
  });

  it('não usa um episódio concluído como destino em aberto', () => {
    expect(classifyProgress(3300, 3600)).toBe('done');
    expect(progressFraction({ positionSeconds: 3300, durationSeconds: 3600, completed: true })).toBe(1);
  });
});

describe('arquivo de progresso', () => {
  it('grava o ponto, retoma o episódio aberto e zera o progresso ao remover a série', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'atomix-progress-'));
    const service = new PlaybackProgressService({ get: () => dir } as never);
    try {
      await service.save('perfil-a', 'ep-1', 100, 1000);
      await service.save('perfil-a', 'ep-5', 240, 1000);
      await service.save('perfil-b', 'ep-1', 50, 1000);
      expect((await service.listOpen('perfil-a')).map((entry) => entry.itemId)).toEqual(['ep-5', 'ep-1']);
      expect(await service.lookup('perfil-a', 'ep-5')).toMatchObject({
        positionSeconds: 240,
        completed: false,
      });
      await service.save('perfil-a', 'ep-5', 950, 1000);
      expect(await service.lookup('perfil-a', 'ep-5')).toMatchObject({
        positionSeconds: 0,
        completed: true,
      });
      expect((await service.lookup('perfil-a', 'ep-1')).positionSeconds).toBe(100);
      await service.hide('perfil-a', ['ep-1', 'ep-5']);
      expect(await service.listOpen('perfil-a')).toEqual([]);
      expect(await service.lookup('perfil-a', 'ep-1')).toMatchObject({
        positionSeconds: 0,
        completed: false,
      });
      expect(await service.lookup('perfil-a', 'ep-5')).toMatchObject({
        positionSeconds: 0,
        completed: false,
      });
      expect(await service.fractions('perfil-a', ['ep-1', 'ep-5'])).toEqual(
        new Map([
          ['ep-1', 0],
          ['ep-5', 0],
        ]),
      );
      expect((await service.listOpen('perfil-b')).map((entry) => entry.itemId)).toEqual(['ep-1']);
      expect((await service.lookup('perfil-b', 'ep-1')).positionSeconds).toBe(50);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('marca como assistido e impede retomada no meio', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'atomix-progress-complete-'));
    const service = new PlaybackProgressService({ get: () => dir } as never);
    try {
      await service.save('perfil-a', 'movie-1', 400, 2000);
      expect((await service.lookup('perfil-a', 'movie-1')).positionSeconds).toBe(400);
      await service.complete('perfil-a', ['movie-1']);
      expect(await service.listOpen('perfil-a')).toEqual([]);
      expect(await service.lookup('perfil-a', 'movie-1')).toMatchObject({
        positionSeconds: 0,
        completed: true,
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('progressFraction', () => {
  it('mostra zero quando o episódio ainda não tem progresso', () => {
    expect(progressFraction(null)).toBe(0);
    expect(progressFraction(undefined)).toBe(0);
  });

  it('mostra a fração assistida de um episódio em andamento', () => {
    expect(progressFraction({ positionSeconds: 500, durationSeconds: 1000, completed: false })).toBe(0.5);
  });

  it('preenche por completo um episódio concluído', () => {
    expect(progressFraction({ positionSeconds: 900, durationSeconds: 1000, completed: true })).toBe(1);
  });

  it('calcula cada episódio pelo próprio registro', () => {
    const episodes = [
      progressFraction(null),
      progressFraction({ positionSeconds: 250, durationSeconds: 1000, completed: false }),
      progressFraction({ positionSeconds: 950, durationSeconds: 1000, completed: true }),
    ];
    expect(episodes).toEqual([0, 0.25, 1]);
  });
});
