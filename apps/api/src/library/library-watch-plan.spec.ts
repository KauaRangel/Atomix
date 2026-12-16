import {
  classifyWatchName,
  mergeFocusedLibrary,
  retryDelayMs,
  shouldRetry,
  stabilityDecision,
} from './library-watch-plan.js';
import type { LibraryFileRecord } from './library.types.js';

function file(relativePath: string, id = relativePath): LibraryFileRecord {
  return {
    id,
    relativePath,
    absolutePath: relativePath,
    fileName: relativePath.split('/').at(-1) ?? relativePath,
    title: 'Título',
    year: 1999,
    season: null,
    episode: null,
    tmdbId: null,
    overview: '',
    posterPath: null,
    backdropPath: null,
    identified: false,
  };
}

describe('plano do monitoramento', () => {
  it('ignora temporários, amostras e extensões que não são vídeo', () => {
    expect(classifyWatchName('Filme (1999).mkv')).toBe('video');
    expect(classifyWatchName('Filme (1999).mp4')).toBe('video');
    expect(classifyWatchName('Filme.mkv.part')).toBe('ignore');
    expect(classifyWatchName('Filme.mkv.part', { allowIncomplete: true })).toBe('video');
    expect(classifyWatchName('Filme.mkv.!qB', { allowIncomplete: true })).toBe('video');
    expect(classifyWatchName('download.crdownload')).toBe('ignore');
    expect(classifyWatchName('capa.jpg')).toBe('ignore');
    expect(classifyWatchName('legenda.srt')).toBe('ignore');
    expect(classifyWatchName('Movie.sample.mkv')).toBe('ignore');
    expect(classifyWatchName('Season 01')).toBe('directory');
  });

  it('espera o arquivo parar de crescer antes de liberar o processamento', () => {
    const first = stabilityDecision(undefined, { size: 2048, mtimeMs: 1_000 }, 5_000, 400);
    expect(first).toBe('wait');
    const growing = stabilityDecision(
      { size: 2048, mtimeMs: 1_000, at: 5_000 },
      { size: 4096, mtimeMs: 5_500 },
      6_000,
      400,
    );
    expect(growing).toBe('wait');
    const quiet = stabilityDecision(
      { size: 4096, mtimeMs: 1_000, at: 5_000 },
      { size: 4096, mtimeMs: 1_000 },
      5_500,
      400,
    );
    expect(quiet).toBe('ready');
    expect(stabilityDecision(undefined, { size: 100, mtimeMs: 1_000 }, 5_000, 400)).toBe('ignore');
  });

  it('limita novas tentativas e preserva outro arquivo ao atualizar só o caminho afetado', () => {
    expect(shouldRetry(0, 6)).toBe(true);
    expect(shouldRetry(6, 6)).toBe(false);
    expect(retryDelayMs(0)).toBeGreaterThan(0);

    const kept = file('outro.mkv', 'mantido');
    const old = file('antes.mkv', 'mesmo');
    const moved = { ...file('depois.mkv', 'mesmo'), inode: 7, device: 1 };
    const merged = mergeFocusedLibrary([kept, old], [kept, moved], ['antes.mkv', 'depois.mkv']);
    expect(merged.map((item) => item.id).sort()).toEqual(['mantido', 'mesmo']);
    expect(merged.find((item) => item.id === 'mesmo')?.relativePath).toBe('depois.mkv');
  });
});
