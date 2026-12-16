import { describe, expect, it } from 'vitest';
import {
  artworkMatchIsConfident,
  chooseRemoteArtwork,
  classifyArtworkName,
  contentDirectory,
  downloadName,
  episodeStillFileName,
  isEpisodeStillName,
  planArtwork,
  sameSeriesRelease,
  seasonDirectory,
  seriesDirectory,
  sniffImage,
} from './artwork.js';

describe('artes locais', () => {
  it('prioriza o pôster local e não pede outro', () => {
    const plan = planArtwork([
      { name: 'filme.mkv', valid: true },
      { name: 'poster.jpg', valid: true },
      { name: 'folder.jpg', valid: true },
    ]);
    expect(plan.found.poster).toBe('poster.jpg');
    expect(plan.missing).not.toContain('poster');
    expect(plan.missing).toContain('logo');
    expect(plan.missing).toContain('backdrop');
  });

  it('não trata um pôster de temporada como capa da série', () => {
    const root = 'C:/biblioteca';
    expect(seriesDirectory(root, 'Serie/Season 1/episodio.mkv')).toMatch(/Serie$/);
    expect(seasonDirectory(root, 'Serie/Season 1/episodio.mkv')).toMatch(/Season 1$/);
    expect(seriesDirectory(root, 'Season 1/episodio.mkv')).toBeNull();
    expect(contentDirectory('C:/biblioteca', 'C:/biblioteca/Filme/filme.mkv')).toMatch(/Filme$/);
    expect(contentDirectory('C:/biblioteca', 'C:/biblioteca/filme.mkv')).toBeNull();
  });

  it('ignora imagem inválida sem apagá-la da lista de problemas', () => {
    const plan = planArtwork([
      { name: 'poster.jpg', valid: false },
      { name: 'logo.png', valid: true },
    ]);
    expect(plan.found.poster).toBeUndefined();
    expect(plan.invalid).toEqual(['poster.jpg']);
    expect(plan.found.logo).toBe('logo.png');
  });

  it('reconhece a miniatura ao lado do arquivo do episódio', () => {
    expect(isEpisodeStillName('Serie - S01E01.jpg', 'Serie - S01E01.mkv')).toBe(true);
    expect(isEpisodeStillName('outro.jpg', 'Serie - S01E01.mkv')).toBe(false);
    const plan = planArtwork(
      [
        { name: 'Serie - S01E01.jpg', valid: true },
        { name: 'landscape.jpg', valid: true },
      ],
      { stem: 'Serie - S01E01', allowFolderArt: false, episodeStill: true },
    );
    expect(plan.found.landscape).toBe('Serie - S01E01.jpg');
  });

  it('aceita só bytes de imagem', () => {
    expect(sniffImage(Uint8Array.from([0xff, 0xd8, 0xff, 0x00]))).toBe('jpeg');
    expect(sniffImage(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]))).toBe('png');
    expect(sniffImage(new TextEncoder().encode('<html>erro</html>'))).toBeNull();
  });

  it('não baixa arte quando o título é só parecido e o ano não confirma', () => {
    expect(artworkMatchIsConfident('Duna', null, 'Duna: Parte Dois', '2024')).toBe(false);
    expect(artworkMatchIsConfident('Duna', 2021, 'Duna', '2021')).toBe(true);
    expect(artworkMatchIsConfident('Duna', 2021, 'Duna', '2024')).toBe(false);
    expect(artworkMatchIsConfident('Duna Parte Dois', 2024, 'Duna: Parte Dois', '2024')).toBe(true);
  });

  it('escolhe pôster, fundo limpo, arte horizontal com texto e logotipo transparente', () => {
    const chosen = chooseRemoteArtwork({
      posters: [
        { file_path: '/en.jpg', iso_639_1: 'en', vote_average: 1 },
        { file_path: '/pt.jpg', iso_639_1: 'pt', vote_average: 1 },
      ],
      backdrops: [
        { file_path: '/text.jpg', iso_639_1: 'en', width: 1000 },
        { file_path: '/clean.jpg', iso_639_1: null, width: 1920 },
        { file_path: '/clean-2.jpg', iso_639_1: null, width: 1280 },
      ],
      logos: [
        { file_path: '/logo.jpg', iso_639_1: 'pt' },
        { file_path: '/logo.png', iso_639_1: 'pt' },
      ],
    });
    expect(chosen.poster).toBe('/pt.jpg');
    expect(chosen.backdrop).toBe('/clean.jpg');
    expect(chosen.landscape).toBe('/text.jpg');
    expect(chosen.backdrops).toEqual(['/clean-2.jpg']);
    expect(chosen.logo).toBe('/logo.png');
    expect(downloadName('logo', 'jpeg')).toBeNull();
    expect(classifyArtworkName('banner.jpg')?.kind).toBe('banner');
  });

  it('não usa a capa da pasta quando há mais de um vídeo no mesmo diretório', () => {
    const plan = planArtwork(
      [
        { name: 'poster.jpg', valid: true },
        { name: 'filme-a-poster.jpg', valid: true },
      ],
      { stem: 'filme-a', allowFolderArt: false },
    );
    expect(plan.found.poster).toBe('filme-a-poster.jpg');
  });

  it('reconhece a miniatura do episódio e grava o nome com sufixo thumb', () => {
    expect(episodeStillFileName('Ben 10 S01E01.mkv')).toBe('Ben 10 S01E01-thumb.jpg');
    expect(isEpisodeStillName('Ben 10 S01E01-thumb.jpg', 'Ben 10 S01E01.mkv')).toBe(true);
    expect(isEpisodeStillName('Ben 10 S01E01.jpg', 'Ben 10 S01E01.mkv')).toBe(true);
    expect(isEpisodeStillName('Ben 10 S01E02-thumb.jpg', 'Ben 10 S01E01.mkv')).toBe(false);
  });

  it('agrupa episódios da mesma pasta de série e não mistura obras diferentes', () => {
    const root = 'D:/Midia';
    const original = { relativePath: 'Ben 10/Season 01/S01E01.mkv', season: 1 };
    expect(
      sameSeriesRelease(root, original, {
        relativePath: 'Ben 10/Season 01/S01E02.mkv',
        season: 1,
      }),
    ).toBe(true);
    expect(
      sameSeriesRelease(root, original, {
        relativePath: 'Outra/Season 01/S01E01.mkv',
        season: 1,
      }),
    ).toBe(false);
    expect(
      sameSeriesRelease(root, original, {
        relativePath: 'Ben 10/Ben 10.mkv',
        season: null,
      }),
    ).toBe(false);
  });
});
