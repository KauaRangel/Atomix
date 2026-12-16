import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ConfigService } from '@nestjs/config';
import {
  activitySubjectLabel,
  combineCredits,
  creditsDecision,
  describeSummary,
  duplicateTask,
  findSharedChromaprints,
  findSharedEndingPrints,
  findSharedIntros,
  introWindowSeconds,
  nextEpisodeId,
  retainedAutomatic,
  skipBehavior,
  skipSeconds,
  mergeDetectedSegments,
  parseFpcalc,
  parseBlackDetect,
  parseSilenceDetect,
  recoverTask,
  skipTarget,
  summarizeReports,
  taskProgress,
  validSpan,
  type FileReport,
  type MediaSegment,
  type SpectralFrame,
} from './segment-plan.js';
import { mergeSettings, normalizeSettings, SegmentStoreService } from './segment-store.service.js';

function segment(patch: Partial<MediaSegment> = {}): MediaSegment {
  return {
    id: patch.id ?? 'seg-1',
    itemId: 'item-1',
    libraryId: 'lib',
    fileName: 'episodio.mkv',
    seriesKey: 'tmdb:1',
    season: 1,
    episode: 1,
    type: 'intro',
    startMs: 10_000,
    endMs: 40_000,
    durationMs: 1_200_000,
    method: 'audio-envelope',
    confidence: 0.91,
    origin: 'automatic',
    locked: false,
    rejected: false,
    fileSize: 1000,
    fileModifiedAt: '2026-01-01T00:00:00.000Z',
    detectedAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...patch,
  };
}

function frame(seed: number): SpectralFrame {
  return Array.from({ length: 8 }, (_, band) => {
    const raw = Math.sin(seed * 12.9898 + band * 78.233) * 43758.5453;
    return raw - Math.floor(raw);
  });
}

function hash32(seed: number) {
  let value = Math.imul(seed | 0, 0x9e3779b1) >>> 0;
  value ^= value >>> 16;
  value = Math.imul(value, 0x85ebca6b) >>> 0;
  value ^= value >>> 13;
  return value >>> 0;
}

function fingerprint(
  id: string,
  introAt: number,
  introLength: number,
  introSeed: number,
  noiseSeed: number,
  total = 160,
) {
  return {
    id,
    secondsPerHash: 1,
    hashes: Array.from({ length: total }, (_, index) =>
      index >= introAt && index < introAt + introLength
        ? hash32(introSeed * 1000 + index - introAt + 17)
        : hash32(noiseSeed * 10000 + index * 13 + 91),
    ),
  };
}

function sequence(
  id: string,
  parts: Array<{ at: number; length: number; seed: number; distort?: boolean; distortAll?: boolean }>,
  noiseSeed: number,
  total = 180,
) {
  const hashes = Array.from({ length: total }, (_, index) => hash32(noiseSeed * 10000 + index * 13 + 91));
  for (const part of parts) {
    for (let offset = 0; offset < part.length; offset += 1) {
      let value = hash32(part.seed * 1000 + offset + 17);
      if (part.distortAll || (part.distort && offset % 2 === 1)) {
        value = (value ^ 0b1111) >>> 0;
      }
      hashes[part.at + offset] = value;
    }
  }
  return { id, secondsPerHash: 1, hashes };
}

function episode(
  id: string,
  introAt: number,
  introLength: number,
  introSeed: number,
  noiseSeed: number,
  total = 180,
) {
  return {
    id,
    frames: Array.from({ length: total }, (_, index) =>
      index >= introAt && index < introAt + introLength
        ? frame(introSeed * 40 + index - introAt)
        : frame(noiseSeed * 10007 + index * (noiseSeed + 3.1)),
    ),
  };
}

describe('segmentos de reprodução', () => {
  it('aceita um intervalo dentro da duração e rejeita tempos invertidos', () => {
    expect(validSpan(0, 1500, 10_000)).toBe(true);
    expect(validSpan(4000, 4000, 10_000)).toBe(false);
    expect(validSpan(1000, 20_000, 10_000)).toBe(false);
  });

  it('encontra a mesma introdução e rejeita padrões diferentes, curtos demais ou ambíguos', () => {
    const shared = findSharedIntros([
      episode('a', 15, 30, 2, 3),
      episode('b', 18, 30, 2, 9),
    ]);
    const intro = shared.hits.find((hit) => hit.itemId === 'a');
    expect(shared.status).toBe('detected');
    expect(intro?.method).toBe('spectral-correlation');
    expect(intro!.start).toBeLessThanOrEqual(20);
    expect(intro!.end).toBeGreaterThan(30);
    expect(intro!.confidence).toBeGreaterThan(0.5);
    expect(intro!.confidence).toBeLessThanOrEqual(1);

    const shortened = findSharedIntros([
      episode('a', 15, 36, 4, 3),
      episode('b', 20, 16, 4, 8),
    ]);
    const shortHit = shortened.hits.find((hit) => hit.itemId === 'b');
    expect(shortened.status).toBe('detected');
    expect(shortHit).toBeTruthy();
    expect(shortHit!.end - shortHit!.start).toBeGreaterThanOrEqual(12);
    expect(shortHit!.start).toBeGreaterThanOrEqual(15);
    expect(shortHit!.start).toBeLessThan(30);

    expect(findSharedIntros([episode('only', 10, 30, 2, 3)]).status).toBe('inconclusive');
    expect(findSharedIntros([
      episode('a', 10, 30, 2, 3),
      episode('b', 10, 30, 11, 5),
    ]).status).toBe('not_found');
    expect(findSharedIntros([
      { id: 'a', frames: Array.from({ length: 80 }, (_, index) => frame(index)) },
      { id: 'b', frames: Array.from({ length: 80 }, (_, index) => frame(index * 4 + 20)) },
    ]).hits).toEqual([]);

    const repeated = episode('a', 12, 24, 6, 2);
    repeated.frames.splice(90, 24, ...episode('x', 0, 24, 6, 2).frames.slice(0, 24));
    const other = episode('b', 12, 24, 6, 7);
    other.frames.splice(90, 24, ...episode('y', 0, 24, 6, 7).frames.slice(0, 24));
    expect(findSharedIntros([repeated, other]).status).toBe('inconclusive');
  });

  it('distingue abertura compartilhada, encurtada, diferente e silêncio na impressão digital', () => {
    const shared = findSharedChromaprints([
      fingerprint('a', 10, 40, 4, 1),
      fingerprint('b', 16, 40, 4, 8),
    ]);
    const hit = shared.hits.find((item) => item.itemId === 'b');
    expect(shared.status).toBe('detected');
    expect(shared.method).toBe('chromaprint-sequence');
    expect(hit?.start).toBeGreaterThanOrEqual(12);
    expect(hit?.start).toBeLessThan(25);
    expect((hit?.end ?? 0) - (hit?.start ?? 0)).toBeGreaterThanOrEqual(15);
    expect(hit?.confidence).toBeGreaterThan(0.5);

    const shortened = findSharedChromaprints([
      fingerprint('a', 8, 50, 6, 2),
      fingerprint('b', 12, 18, 6, 9),
    ]);
    const shortHit = shortened.hits.find((item) => item.itemId === 'b');
    expect(shortened.status).toBe('detected');
    expect((shortHit?.end ?? 0) - (shortHit?.start ?? 0)).toBeLessThanOrEqual(30);

    expect(findSharedChromaprints([
      fingerprint('a', 10, 40, 2, 3),
      fingerprint('b', 10, 40, 19, 5),
    ]).status).not.toBe('detected');
    expect(findSharedChromaprints([
      { id: 'a', hashes: Array.from({ length: 80 }, () => 0), secondsPerHash: 1 },
      { id: 'b', hashes: Array.from({ length: 80 }, () => 0), secondsPerHash: 1 },
    ]).status).not.toBe('detected');
    expect(parseFpcalc('DURATION=12.5\nFINGERPRINT=1,2,3\n')).toBeNull();
    const parsed = parseFpcalc(`DURATION=2\nFINGERPRINT=${Array.from({ length: 20 }, (_, index) => index).join(',')}\n`);
    expect(parsed?.secondsPerHash).toBeCloseTo(0.1);
    expect(parsed?.hashes).toHaveLength(20);
  });

  it('usa o trecho analisado como base de tempo e não inclui a cena depois da abertura', () => {
    const stretched = parseFpcalc(
      `DURATION=1320\nFINGERPRINT=${Array.from({ length: 100 }, (_, index) => index + 1).join(',')}\n`,
      20,
    );
    expect(stretched?.secondsPerHash).toBeCloseTo(0.2);
    const shorterFile = parseFpcalc(
      `DURATION=8\nFINGERPRINT=${Array.from({ length: 40 }, (_, index) => index + 1).join(',')}\n`,
      30,
    );
    expect(shorterFile?.secondsPerHash).toBeCloseTo(0.2);

    const rate = 0.2;
    const introLength = 70;
    const print = (id: string, introAt: number) => ({
      id,
      secondsPerHash: rate,
      hashes: Array.from({ length: 200 }, (_, index) =>
        index >= introAt && index < introAt + introLength
          ? hash32(4 * 1000 + (index - introAt) + 17)
          : hash32(id.charCodeAt(0) * 10000 + index * 13 + 91),
      ),
    });
    const found = findSharedChromaprints([print('a', 30), print('b', 45)]);
    const first = found.hits.find((item) => item.itemId === 'a');
    const second = found.hits.find((item) => item.itemId === 'b');
    expect(found.status).toBe('detected');
    expect(first?.start).toBeGreaterThanOrEqual(5.5);
    expect(first?.start).toBeLessThanOrEqual(7);
    expect(first?.end).toBeGreaterThanOrEqual(19);
    expect(first?.end).toBeLessThanOrEqual(21);
    expect(second?.start).toBeGreaterThanOrEqual(8.5);
    expect(second?.start).toBeLessThanOrEqual(10);
    expect((second?.end ?? 0) - (second?.start ?? 0)).toBeLessThanOrEqual(15);

    const withTail = (id: string, at: number) => {
      const hashes = Array.from({ length: 220 }, (_, index) => hash32(id.charCodeAt(0) * 10000 + index * 13 + 91));
      for (let offset = 0; offset < 40; offset += 1) {
        hashes[at + offset] = hash32(8000 + offset);
      }
      for (let offset = 0; offset < 25; offset += 1) {
        hashes[at + 62 + offset] = hash32(8000 + 40 + offset);
      }
      return { id, secondsPerHash: 1, hashes };
    };
    const tailed = findSharedChromaprints([withTail('a', 20), withTail('b', 30)]);
    const tail = tailed.hits.find((item) => item.itemId === 'b');
    expect(tailed.status).toBe('detected');
    expect(tail?.start).toBeGreaterThanOrEqual(28);
    expect(tail?.end).toBeLessThanOrEqual(72);
  });

  it('confirma pela duração estável e explica a rejeição sem marcar áudio incompatível', () => {
    const planted = (id: string, at: number, length: number, seed: number, noise: number) =>
      sequence(id, [{ at, length, seed }], noise);
    const rick = findSharedChromaprints(
      Array.from({ length: 11 }, (_, index) => planted(`e${index + 1}`, 20 + index * 7, index % 2 === 0 ? 32 : 36, 4, index + 3)),
    );
    expect(rick.status).toBe('detected');
    for (const hit of rick.hits) {
      expect(hit.end - hit.start).toBeGreaterThanOrEqual(30);
      expect(hit.end - hit.start).toBeLessThanOrEqual(38);
    }
    expect(rick.hits.find((hit) => hit.itemId === 'e1')?.start).toBeGreaterThanOrEqual(18);
    expect(rick.hits.find((hit) => hit.itemId === 'e1')?.start).toBeLessThan(24);

    const curtis = findSharedChromaprints(
      Array.from({ length: 7 }, (_, index) => planted(`c${index + 1}`, 40 + index * 9, 26, 6, index + 30)),
    );
    expect(curtis.status).toBe('detected');
    expect(curtis.hits).toHaveLength(7);
    const curtisLengths = curtis.hits.map((hit) => hit.end - hit.start);
    expect(Math.max(...curtisLengths) - Math.min(...curtisLengths)).toBeLessThanOrEqual(2);

    const mixed = findSharedChromaprints([
      ...Array.from({ length: 6 }, (_, index) => planted(`s${index}`, 30 + index * 5, 32, 8, index + 11)),
      ...Array.from({ length: 4 }, (_, index) => planted(`l${index}`, 40 + index * 4, 64, 8, index + 21)),
      (() => {
        const episode = planted('gap', 50, 32, 8, 40);
        for (let index = 65; index < 68; index += 1) {
          episode.hashes[index] = hash32(9000 + index);
        }
        return episode;
      })(),
      planted('other', 20, 32, 99, 50),
    ]);
    expect(mixed.status).toBe('detected');
    expect(mixed.hits.find((hit) => hit.itemId === 'other')).toBeUndefined();
    for (const hit of mixed.hits) {
      expect(hit.end - hit.start).toBeGreaterThanOrEqual(24);
      expect(hit.end - hit.start).toBeLessThanOrEqual(40);
    }
    const recovered = mixed.hits.find((hit) => hit.itemId === 'gap');
    expect(recovered?.start).toBeGreaterThanOrEqual(48);
    expect(recovered?.start).toBeLessThan(56);

    const partial = findSharedChromaprints([
      ...Array.from({ length: 4 }, (_, index) => planted(`few${index}`, 24, 32, 5, index + 1)),
      ...Array.from({ length: 9 }, (_, index) => sequence(`no${index}`, [], index + 30, 160)),
    ]);
    expect(partial.status).toBe('detected');
    expect(partial.hits.map((hit) => hit.itemId).sort()).toEqual(['few0', 'few1', 'few2', 'few3']);
    for (const hit of partial.hits) {
      expect(hit.end - hit.start).toBeGreaterThanOrEqual(28);
      expect(hit.end - hit.start).toBeLessThanOrEqual(36);
    }

    const unrelated = findSharedChromaprints(
      Array.from({ length: 13 }, (_, index) => sequence(`u${index}`, [], index + 1, 160)),
    );
    expect(unrelated.status).not.toBe('detected');
    expect(unrelated.method).toBe('chromaprint-sequence');
    expect(unrelated.reason).toContain('Nenhum padrão recorrente');
    expect(unrelated.reason).toContain('primeira faixa');

    const paused = findSharedChromaprints([
      sequence('p', [{ at: 10, length: 8, seed: 3 }], 1, 80),
      sequence('q', [{ at: 12, length: 8, seed: 3 }], 2, 80),
    ]);
    expect(paused.status).not.toBe('detected');
    expect(paused.reason).toContain('pausas');
    expect(paused.reason).toContain('primeira faixa');
  });

  it('prefere a abertura longa quando uma vinheta curta vem antes', () => {
    const shared = findSharedChromaprints([
      sequence('a', [
        { at: 0, length: 16, seed: 9 },
        { at: 60, length: 40, seed: 4 },
      ], 1),
      sequence('b', [
        { at: 0, length: 16, seed: 9 },
        { at: 85, length: 40, seed: 4, distort: true },
      ], 2),
    ]);
    const hit = shared.hits.find((item) => item.itemId === 'a');
    expect(shared.status).toBe('detected');
    expect(hit?.start).toBeGreaterThanOrEqual(55);
    expect(hit?.start).toBeLessThan(70);
    expect((hit?.end ?? 0) - (hit?.start ?? 0)).toBeGreaterThanOrEqual(30);
    expect(shared.reason).toContain('mais curto');

    const sting = findSharedChromaprints([
      sequence('a', [{ at: 0, length: 16, seed: 9 }], 1, 120),
      sequence('b', [{ at: 0, length: 16, seed: 9 }], 2, 120),
    ]);
    expect(sting.status).toBe('inconclusive');
    expect(sting.hits).toEqual([]);

    const afterColdOpen = findSharedChromaprints([
      sequence('a', [{ at: 48, length: 35, seed: 3 }], 1),
      sequence('b', [{ at: 71, length: 35, seed: 3 }], 8),
    ]);
    const opening = afterColdOpen.hits.find((item) => item.itemId === 'a');
    expect(afterColdOpen.status).toBe('detected');
    expect(opening?.start).toBeGreaterThanOrEqual(40);

    const season = findSharedChromaprints([
      sequence('a', [{ at: 40, length: 36, seed: 4 }], 1),
      sequence('odd', [], 2),
      sequence('b', [{ at: 70, length: 36, seed: 4 }], 3),
      sequence('c', [{ at: 22, length: 36, seed: 4 }], 5),
    ]);
    expect(season.status).toBe('detected');
    expect(season.hits.map((item) => item.itemId).sort()).toEqual(['a', 'b', 'c']);
    expect(season.hits.find((item) => item.itemId === 'b')?.start).toBeGreaterThanOrEqual(65);

    const rivals = findSharedChromaprints([
      sequence('a', [
        { at: 10, length: 30, seed: 1 },
        { at: 80, length: 30, seed: 2 },
      ], 1),
      sequence('b', [
        { at: 12, length: 30, seed: 1 },
        { at: 90, length: 30, seed: 2 },
      ], 2),
    ]);
    expect(rivals.status).toBe('inconclusive');
    expect(rivals.hits).toEqual([]);
    expect(introWindowSeconds(22 * 60)).toBeGreaterThan(240);
    expect(introWindowSeconds(22 * 60)).toBeLessThanOrEqual(600);
    expect(introWindowSeconds(30)).toBe(30);
  });

  it('mede a abertura semelhante mesmo quando a vinheta já fornece hashes idênticos', () => {
    const shared = findSharedChromaprints([
      sequence('a', [
        { at: 0, length: 16, seed: 9 },
        { at: 60, length: 40, seed: 4 },
      ], 1),
      sequence('b', [
        { at: 0, length: 16, seed: 9 },
        { at: 88, length: 40, seed: 4, distortAll: true },
      ], 2),
    ]);
    const opening = shared.hits.find((item) => item.itemId === 'a');
    const shifted = shared.hits.find((item) => item.itemId === 'b');
    expect(shared.status).toBe('detected');
    expect(opening?.start).toBeGreaterThanOrEqual(55);
    expect(opening?.start).toBeLessThan(70);
    expect((opening?.end ?? 0) - (opening?.start ?? 0)).toBeGreaterThanOrEqual(30);
    expect(shifted?.start).toBeGreaterThanOrEqual(80);
    expect(shifted?.start).toBeLessThan(96);
    expect(shared.reason).toContain('mais curto');

    const season = findSharedChromaprints([
      sequence('a', [{ at: 60, length: 40, seed: 4 }], 1),
      sequence('without', [], 2),
      sequence('b', [{ at: 70, length: 40, seed: 4 }], 3),
    ]);
    expect(season.hits.find((item) => item.itemId === 'without')).toBeUndefined();
    expect(season.hits.find((item) => item.itemId === 'a')?.start).toBeGreaterThanOrEqual(55);
  });

  it('usa a impressão do final quando ela chega até o fim e recua se houver conflito', () => {
    const ending = findSharedEndingPrints([
      sequence('a', [{ at: 140, length: 40, seed: 7 }], 1),
      sequence('b', [{ at: 142, length: 38, seed: 7 }], 2),
    ]);
    expect(ending.status).toBe('detected');
    const absent = {
      status: 'not_found' as const,
      start: null,
      end: null,
      confidence: null,
      method: null,
      reason: 'O final não escurece.',
    };
    const accepted = combineCredits(
      absent,
      { status: 'detected', start: 1160, end: 1200, confidence: 0.8, reason: ending.reason },
      1200,
    );
    expect(accepted.status).toBe('detected');
    expect(accepted.method).toBe('chromaprint-ending');
    expect(accepted.end).toBe(1200);

    const early = combineCredits(
      absent,
      { status: 'detected', start: 1000, end: 1040, confidence: 0.8, reason: 'cedo' },
      1200,
    );
    expect(early.status).toBe('not_found');

    const dark = combineCredits(
      {
        status: 'detected',
        start: 1280,
        end: 1400,
        confidence: 0.7,
        method: 'ending-dark-and-quiet',
        reason: 'escuro',
      },
      null,
      1400,
    );
    expect(dark.method).toBe('ending-dark-and-quiet');

    const conflict = combineCredits(
      {
        status: 'detected',
        start: 1100,
        end: 1200,
        confidence: 0.7,
        method: 'ending-dark-and-quiet',
        reason: 'escuro',
      },
      { status: 'detected', start: 1000, end: 1200, confidence: 0.8, reason: 'áudio' },
      1200,
    );
    expect(conflict.status).toBe('inconclusive');

    const lightEnding = {
      status: 'not_found' as const,
      start: null,
      end: null,
      confidence: null,
      method: null,
      reason: 'O final não escurece. Créditos sobre imagem clara não são marcados, para não cortar a última cena.',
    };
    const unread = combineCredits(lightEnding, { availability: 'failed', reason: 'o processo de áudio falhou' }, 1200);
    expect(unread.status).toBe('not_found');
    expect(unread.reason).toContain('não pôde ser lida');
    expect(unread.reason).toContain('o processo de áudio falhou');
    const unmatched = combineCredits(
      lightEnding,
      { availability: 'compared', status: 'not_found', reason: 'sem sequência', start: null, end: null, confidence: null },
      1200,
    );
    expect(unmatched.reason).toContain('não encontrou uma sequência compartilhada');
    const awayFromEnd = combineCredits(
      lightEnding,
      { availability: 'compared', status: 'detected', start: 1000, end: 1040, confidence: 0.8, reason: 'cedo' },
      1200,
    );
    expect(awayFromEnd.status).toBe('not_found');
    expect(awayFromEnd.reason).toContain('não chega ao fim');

    const kept = segment({ origin: 'automatic' });
    expect(retainedAutomatic([kept], 'intro', 1000, kept.fileModifiedAt)?.id).toBe(kept.id);
    expect(retainedAutomatic([kept], 'intro', 1001, kept.fileModifiedAt)).toBeNull();
    expect(retainedAutomatic([segment({ origin: 'manual' })], 'intro', 1000, kept.fileModifiedAt)).toBeNull();
    expect(retainedAutomatic([segment({ rejected: true })], 'intro', 1000, kept.fileModifiedAt)).toBeNull();
  });

  it('só aceita créditos com corroboração e recusa cena posterior', () => {
    expect(parseBlackDetect('[blackdetect @ 1] black_start:2 black_end:12 black_duration:10\n', 1000)).toEqual([
      { start: 1002, end: 1012 },
    ]);
    expect(parseSilenceDetect('silence_start: 1\nsilence_end: 6\n', 10)).toEqual([{ start: 11, end: 16 }]);
    const offset = 1200;
    const loud = Array.from({ length: 80 }, (_, index) => 0.15 + (index % 2) * 0.4);
    const quiet = Array.from({ length: 120 }, () => 0.001);
    const ending = creditsDecision(1400, [{ start: 1280, end: 1400 }], [...loud, ...quiet], offset);
    expect(ending.status).toBe('detected');
    expect(ending.method).toBe('ending-dark-and-quiet');
    expect(ending.start).toBe(1280);
    expect(ending.end).toBe(1400);
    expect(ending.confidence).toBeGreaterThanOrEqual(0.5);

    const after = creditsDecision(1400, [{ start: 1200, end: 1280 }], [...quiet, ...loud], offset);
    expect(after.status).toBe('detected');
    expect(after.method).toBe('ending-dark-quiet-before-later-scene');
    expect(after.end).toBe(1280);

    const longTail = creditsDecision(
      1400,
      [{ start: 1000, end: 1120 }],
      [...Array.from({ length: 200 }, () => 0.001), ...Array.from({ length: 280 }, () => 0.4)],
      920,
    );
    expect(longTail.status).toBe('inconclusive');
    expect(longTail.start).toBeNull();

    const musicBefore = Array.from({ length: 80 }, (_, index) => 0.05 + (index % 2) * 0.7);
    const musicDuring = Array.from({ length: 120 }, () => 0.18);
    const music = creditsDecision(1400, [{ start: 1280, end: 1400 }], [...musicBefore, ...musicDuring], offset);
    expect(music.status).toBe('detected');
    expect(music.method).toBe('ending-dark-and-steady-audio');

    const scene = creditsDecision(
      1400,
      [{ start: 1280, end: 1400 }],
      Array.from({ length: 200 }, (_, index) => 0.1 + (index % 3) * 0.45),
      offset,
    );
    expect(scene.status).toBe('inconclusive');
    expect(creditsDecision(1400, [], loud, offset).status).toBe('not_found');
    expect(creditsDecision(1400, [{ start: 1300, end: 1400 }], [], offset).status).toBe('inconclusive');
  });

  it('resume resultados mistos sem contar o mesmo desfecho duas vezes', () => {
    const files: FileReport[] = [
      {
        itemId: 'ep1',
        fileName: 'ep1.mkv',
        season: 1,
        episode: 1,
        durationMs: 1_200_000,
        detections: [
          { type: 'intro', status: 'detected', startMs: 1000, endMs: 2000, method: 'spectral-correlation', confidence: 0.8, reason: null, segmentId: 'a' },
          { type: 'credits', status: 'inconclusive', startMs: null, endMs: null, method: null, confidence: null, reason: 'sem confirmação', segmentId: null },
          { type: 'recap', status: 'not_analyzed', startMs: null, endMs: null, method: null, confidence: null, reason: null, segmentId: null },
        ],
      },
      {
        itemId: 'ep2',
        fileName: 'ep2.mkv',
        season: 1,
        episode: 2,
        durationMs: 1_200_000,
        detections: [
          { type: 'intro', status: 'manual', startMs: 1000, endMs: 2000, method: 'manual', confidence: null, reason: null, segmentId: 'b' },
          { type: 'credits', status: 'not_found', startMs: null, endMs: null, method: null, confidence: null, reason: null, segmentId: null },
        ],
      },
      {
        itemId: 'ep3',
        fileName: 'ep3.mkv',
        season: 1,
        episode: 3,
        durationMs: null,
        detections: [
          { type: 'intro', status: 'failed', startMs: null, endMs: null, method: null, confidence: null, reason: 'ilegível', segmentId: null },
          { type: 'credits', status: 'failed', startMs: null, endMs: null, method: null, confidence: null, reason: 'ilegível', segmentId: null },
        ],
      },
    ];
    const counts = summarizeReports(files);
    expect(counts).toMatchObject({
      introDetected: 1,
      creditsDetected: 0,
      inconclusive: 1,
      notFound: 1,
      failed: 1,
      manualPreserved: 1,
    });
    const text = describeSummary({ ...counts, eligible: 3, analyzed: 3, durationSeconds: 12 });
    expect(text).toContain('Introduções detectadas: 1');
    expect(text).toContain('Falhas técnicas: 1');
    expect(skipTarget([], 12, new Set(), {})).toBeNull();
  });

  it('preserva correção manual e não duplica tarefa aberta', () => {
    const manual = segment({ origin: 'manual', locked: true, startMs: 12_000, endMs: 30_000 });
    const merged = mergeDetectedSegments(
      [manual],
      [segment({ id: 'novo', startMs: 0, endMs: 90_000 })],
    );
    expect(merged).toEqual([manual]);
    expect(
      duplicateTask(
        [{ type: 'analyze-episode', status: 'queued', itemId: 'item-1', seriesKey: null }],
        { type: 'analyze-episode', itemId: 'item-1' },
      ),
    ).toBe(true);
    expect(recoverTask('running', 1)).toBe('queued');
    expect(recoverTask('running', 3)).toBe('failed');
    expect(taskProgress(1, 4)).toBe(25);
  });

  it('mostra o botão só dentro do intervalo e some depois do pulo', () => {
    const segments = [segment()];
    expect(skipTarget(segments, 5, new Set(), {})).toBeNull();
    const inside = skipTarget(segments, 12, new Set(), {});
    expect(inside?.label).toBe('Pular introdução');
    expect(inside?.seekToSeconds).toBe(40);
    expect(skipTarget(segments, 12, new Set(['seg-1']), {})).toBeNull();
    expect(skipTarget(segments, 39.8, new Set(), {})).toBeNull();
  });

  it('grava segmentos e mantém a correção manual depois de uma nova análise', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'atomix-segments-'));
    const config = {
      get: (key: string) => (key === 'ATOMIX_DATA_DIR' ? dir : undefined),
    } as ConfigService;
    const store = new SegmentStoreService(config);
    const manual = segment({ origin: 'manual', locked: true, startMs: 8_000, endMs: 20_000 });
    await store.replaceAutomatic('item-1', 'intro', [manual]);
    await store.replaceAutomatic('item-1', 'intro', [segment({ id: 'auto', startMs: 0, endMs: 70_000 })]);
    const saved = await store.segmentsFor('item-1');
    expect(saved.map((item) => item.id)).toEqual(['seg-1']);
    expect(saved[0]?.startMs).toBe(8_000);
    const corrected = await store.updateSegment('seg-1', { startMs: 9_000, endMs: 18_000 });
    expect(corrected?.origin).toBe('manual');
    expect(corrected?.locked).toBe(true);
    await rm(dir, { recursive: true, force: true });
  });
});

describe('nome apresentado da atividade', () => {
  it('usa o título do filme identificado', () => {
    expect(activitySubjectLabel({ title: 'A Morte de Robin Hood', season: null, episode: null }, [])).toBe(
      'A Morte de Robin Hood',
    );
  });

  it('mostra série, temporada e episódio', () => {
    const peers = [
      { title: 'The Chosen', season: 1, episode: 1 },
      { title: 'The Chosen', season: 1, episode: 2 },
    ];
    expect(activitySubjectLabel(peers[0], peers)).toBe('The Chosen — T1:E1');
  });

  it('acrescenta o título do episódio quando ele é diferente do nome da série', () => {
    const peers = [
      { title: 'The Chosen', season: 1, episode: 2 },
      { title: 'Eu Te Chamei Pelo Nome', season: 1, episode: 1 },
    ];
    expect(activitySubjectLabel(peers[1], peers)).toBe('The Chosen — T1:E1 · Eu Te Chamei Pelo Nome');
  });
});

describe('pulo de introdução e créditos', () => {
  const episodes = [
    { id: 'e1', title: 'Série', tmdbId: 1, season: 1, episode: 1 },
    { id: 'e2', title: 'Série', tmdbId: 1, season: 1, episode: 2 },
    { id: 'movie', title: 'Filme', tmdbId: 2, season: null, episode: null },
  ];

  it('encontra o episódio seguinte e não inventa continuação para filme', () => {
    expect(nextEpisodeId(episodes, 'e1')).toBe('e2');
    expect(nextEpisodeId(episodes, 'e2')).toBeNull();
    expect(nextEpisodeId(episodes, 'movie')).toBeNull();
  });

  it('preserva o modo antigo e a contagem independente', () => {
    expect(skipBehavior(undefined, true)).toBe('immediate');
    expect(skipBehavior(undefined, false)).toBe('manual');
    expect(skipSeconds(5)).toBe(5);
    const saved = normalizeSettings({ autoSkipIntro: true, creditsSkip: 'countdown', creditsSkipSeconds: 8 });
    expect(saved.introSkip).toBe('immediate');
    expect(saved.autoSkipIntro).toBe(true);
    expect(saved.creditsSkip).toBe('countdown');
    expect(saved.creditsSkipSeconds).toBe(8);
    expect(saved.autoSkipCredits).toBe(false);
  });

  it('PATCH parcial de segundos não zera o modo countdown com campos undefined do DTO', () => {
    const current = normalizeSettings({
      introSkip: 'countdown',
      introSkipSeconds: 5,
      creditsSkip: 'countdown',
      creditsSkipSeconds: 15,
    });
    const dtoLike = {
      introSkip: undefined,
      introSkipSeconds: 5,
      creditsSkip: undefined,
      creditsSkipSeconds: undefined,
      autoSkipIntro: undefined,
      autoSkipCredits: undefined,
    } as Partial<typeof current>;

    const introOnly = mergeSettings(current, dtoLike);
    expect(introOnly.introSkip).toBe('countdown');
    expect(introOnly.introSkipSeconds).toBe(5);
    expect(introOnly.creditsSkip).toBe('countdown');
    expect(introOnly.creditsSkipSeconds).toBe(15);

    const creditsOnly = mergeSettings(introOnly, {
      introSkip: undefined,
      creditsSkipSeconds: 15,
    } as Partial<typeof current>);
    expect(creditsOnly.introSkip).toBe('countdown');
    expect(creditsOnly.introSkipSeconds).toBe(5);
    expect(creditsOnly.creditsSkip).toBe('countdown');
    expect(creditsOnly.creditsSkipSeconds).toBe(15);
  });
});
