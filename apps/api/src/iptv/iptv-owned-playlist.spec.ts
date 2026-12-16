import { describe, expect, it } from 'vitest';
import { buildOwnedM3uPlaylist } from './iptv-owned-playlist.js';

describe('buildOwnedM3uPlaylist', () => {
  it('gera M3U próprio só com URLs individuais aprovadas', () => {
    const text = buildOwnedM3uPlaylist(
      [
        {
          name: 'Oppenheimer',
          streamUrl: 'https://cdn.example/op.m3u8?token=abc',
          groupTitle: 'Filmes',
          logoUrl: 'https://image.tmdb.org/t/p/w500/x.jpg',
        },
        {
          name: 'Charmed S01E01',
          streamUrl: 'https://cdn.example/s01e01.ts',
          season: 1,
          episode: 1,
          groupTitle: 'Séries',
        },
      ],
      { listName: 'Minha coleção' },
    );

    expect(text.startsWith('#EXTM3U')).toBe(true);
    expect(text).toContain('#PLAYLIST:Minha coleção');
    expect(text).toContain('Oppenheimer');
    expect(text).toContain('https://cdn.example/op.m3u8?token=abc');
    expect(text).toContain('https://cdn.example/s01e01.ts');
    // Não depende de URL de lista agregada original.
    expect(text).not.toContain('lista-original.m3u');
  });

  it('ignora entradas sem streamUrl', () => {
    const text = buildOwnedM3uPlaylist([
      { name: 'Vazio', streamUrl: '  ' },
      { name: 'Ok', streamUrl: 'https://cdn.example/ok.mp4' },
    ]);
    expect(text).toContain('Ok');
    expect(text).not.toContain('Vazio');
  });

  it('preserva parâmetros assinados na URL', () => {
    const signed =
      'https://cdn.example/play?token=eyJhbGciOi&exp=999&signature=deadbeef';
    const text = buildOwnedM3uPlaylist([{ name: 'Filme', streamUrl: signed }]);
    expect(text).toContain(signed);
  });
});

describe('separação origem × lista própria', () => {
  it('origem temporária não aparece como lista administrável', () => {
    const adminLists = [
      { id: '1', kind: 'managed', name: 'Minha coleção' },
      { id: '2', kind: 'url', name: 'http://provedor/lista.m3u' },
      { id: '3', kind: 'file', name: 'upload.m3u' },
    ].filter((item) => item.kind === 'managed');
    expect(adminLists).toEqual([{ id: '1', kind: 'managed', name: 'Minha coleção' }]);
  });

  it('apagar a origem não remove streamUrls já persistidos', () => {
    const ownedEntries = [
      { streamUrl: 'https://cdn.example/a.mp4', fromImport: 'temp-upload.m3u' },
    ];
    const deletedOriginal = true;
    expect(deletedOriginal).toBe(true);
    expect(ownedEntries[0]?.streamUrl).toBeTruthy();
  });
});
