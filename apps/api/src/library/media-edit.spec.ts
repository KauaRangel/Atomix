import { describe, expect, it } from 'vitest';
import type { LibraryFileRecord } from './library.types.js';
import {
  applyMetadataEdit,
  applyRemoteIdentity,
  clearSeriesArtwork,
  imageKindsFor,
  isTmdbImagePath,
  tagKey,
} from './media-edit.js';

function file(partial: Partial<LibraryFileRecord> = {}): LibraryFileRecord {
  return {
    id: 'file-1',
    relativePath: 'Filmes/exemplo.mkv',
    absolutePath: 'D:/Midia/exemplo.mkv',
    fileName: 'exemplo.mkv',
    title: 'Título local',
    year: 1999,
    season: null,
    episode: null,
    tmdbId: 10,
    overview: 'Sinopse local',
    posterPath: null,
    backdropPath: null,
    identified: true,
    ...partial,
  };
}

describe('edição de mídia', () => {
  it('normaliza tags sem confundir maiúsculas e espaços', () => {
    expect(tagKey('  Ficção   Científica ')).toBe(tagKey('ficção científica'));
  });

  it('preserva o arquivo de vídeo e o título editado à mão', () => {
    const current = file({ manualTitle: true });
    const edited = applyMetadataEdit(current, { overview: 'Nova sinopse' });
    expect(edited.item?.absolutePath).toBe(current.absolutePath);
    expect(edited.item?.fileName).toBe(current.fileName);
    const identified = applyRemoteIdentity(edited.item ?? current, {
      tmdbId: 550,
      title: 'Outro título',
      overview: 'Sinopse remota',
      year: 1999,
      releaseDate: '1999-10-15',
      rating: 8.4,
      certification: '16',
      originalLanguage: 'en',
      genreIds: [18],
      posterPath: '/poster.jpg',
      backdropPath: null,
      voteCount: 10,
      popularity: 1,
      companyIds: [],
      personIds: [],
      collectionId: null,
    });
    expect(identified.title).toBe('Título local');
    expect(identified.overview).toBe('Nova sinopse');
    expect(identified.id).toBe(current.id);
    expect(identified.absolutePath).toBe(current.absolutePath);
    expect(identified.tmdbId).toBe(550);
  });

  it('descarta a arte da identidade anterior e preserva a imagem do episódio', () => {
    const cleared = clearSeriesArtwork(
      file({
        localArtwork: {
          poster: 'D:/Midia/poster.jpg',
          still: 'D:/Midia/episodio-thumb.jpg',
          preferred: { poster: 'D:/cache/poster.jpg', still: 'D:/cache/still.jpg' },
        },
      }),
    );
    expect(cleared.localArtwork?.poster).toBeNull();
    expect(cleared.localArtwork?.preferred?.poster).toBeUndefined();
    expect(cleared.localArtwork?.still).toBe('D:/Midia/episodio-thumb.jpg');
    expect(cleared.localArtwork?.preferred?.still).toBe('D:/cache/still.jpg');
  });

  it('rejeita ano inválido sem alterar o registro', () => {
    const result = applyMetadataEdit(file(), { year: 1200 });
    expect(result.error).toBeTruthy();
    expect(result.item).toBeUndefined();
  });

  it('oferece still só para episódio e não oferece temporada para filme', () => {
    expect(imageKindsFor({ season: 1, episode: 2 })).toEqual(['still']);
    expect(imageKindsFor({ season: null, episode: null })).not.toContain('seasonPoster');
    expect(isTmdbImagePath('/abc.jpg')).toBe(true);
    expect(isTmdbImagePath('../segredo.jpg')).toBe(false);
  });
});
