import { describe, expect, it } from 'vitest';
import { classifyM3uEntry } from './m3u-classify.js';
import { parseM3uPlaylist } from './m3u-parser.js';

const SAMPLE = `#EXTM3U
#EXTINF:-1 tvg-id="cnn.br" tvg-logo="https://cdn.example/cnn.png" group-title="Notícias",CNN Brasil
https://cdn.example/live/cnn.m3u8
#EXTINF:5400 tvg-name="Matrix" group-title="Filmes",The Matrix (1999)
https://cdn.example/vod/matrix.mp4
#EXTINF:-1 group-title="Séries",Breaking Bad S01E01
https://cdn.example/vod/bb-s01e01.mkv
#EXTGRP:Esportes
#EXTINF:-1,ESPN
https://cdn.example/live/espn.ts
`;

describe('parseM3uPlaylist', () => {
  it('lê EXTINF, atributos e EXTGRP', () => {
    const entries = parseM3uPlaylist(SAMPLE);
    expect(entries).toHaveLength(4);
    expect(entries[0]).toMatchObject({
      name: 'CNN Brasil',
      groupTitle: 'Notícias',
      tvgId: 'cnn.br',
      logoUrl: 'https://cdn.example/cnn.png',
      streamUrl: 'https://cdn.example/live/cnn.m3u8',
    });
    expect(entries[3].groupTitle).toBe('Esportes');
  });
});

describe('classifyM3uEntry', () => {
  it('classifica live, filme e série', () => {
    const [live, movie, series] = parseM3uPlaylist(SAMPLE).map(classifyM3uEntry);
    expect(live.contentType).toBe('live');
    expect(movie.contentType).toBe('movie');
    expect(movie.year).toBe(1999);
    expect(series.contentType).toBe('series');
    expect(series.season).toBe(1);
    expect(series.episode).toBe(1);
    expect(series.catalogKey).toHaveLength(32);
  });

  it('gera catalogKey estável', () => {
    const entry = classifyM3uEntry(parseM3uPlaylist(SAMPLE)[1]);
    const again = classifyM3uEntry(parseM3uPlaylist(SAMPLE)[1]);
    expect(entry.catalogKey).toBe(again.catalogKey);
  });

  it('reconhece filme Xtream /movie/ sem extensão e ignora token na chave', () => {
    const movie = classifyM3uEntry({
      name: 'Homem-Aranha (2002)',
      streamUrl: 'http://cdn.example/movie/user/pass/12345?token=abc',
      groupTitle: 'Filmes',
      tvgId: null,
      logoUrl: null,
      duration: null,
      attrs: {},
    });
    expect(movie.contentType).toBe('movie');
    const again = classifyM3uEntry({
      name: 'Homem-Aranha (2002)',
      streamUrl: 'http://cdn.example/movie/user/pass/12345?token=outro',
      groupTitle: 'Filmes',
      tvgId: null,
      logoUrl: null,
      duration: null,
      attrs: {},
    });
    expect(again.catalogKey).toBe(movie.catalogKey);
  });

  it('não trata group-title 16x9 como série', () => {
    const movie = classifyM3uEntry({
      name: 'Interestelar 2014',
      streamUrl: 'http://cdn.example/vod/interstellar.mkv',
      groupTitle: '16x9',
      tvgId: null,
      logoUrl: null,
      duration: null,
      attrs: {},
    });
    expect(movie.contentType).toBe('movie');
    expect(movie.season).toBeNull();
  });
});
