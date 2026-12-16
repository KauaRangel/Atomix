import { describe, expect, it } from 'vitest';
import {
  compactDownloadSource,
  dedupeDownloadSources,
  downloadUnavailableReason,
  formatFromName,
  isDownloadableStreamKind,
  sortDownloadSources,
} from './download-sources.js';

describe('download-sources', () => {
  it('extrai formato só quando a extensão é reconhecida', () => {
    expect(formatFromName('filme.mp4')).toBe('mp4');
    expect(formatFromName('https://cdn.example/a.webm?x=1')).toBe('webm');
    expect(formatFromName('https://cdn.example/hls/x')).toBe(null);
    expect(formatFromName('arquivo.bin')).toBe(null);
  });

  it('só aceita addon progressive e qualquer local', () => {
    expect(isDownloadableStreamKind('local', null)).toBe(true);
    expect(isDownloadableStreamKind('addon', 'progressive')).toBe(true);
    expect(isDownloadableStreamKind('addon', 'hls')).toBe(false);
    expect(isDownloadableStreamKind('addon', 'torrent')).toBe(false);
    expect(isDownloadableStreamKind('iptv', 'progressive')).toBe(false);
  });

  it('explica fontes não baixáveis com copy curta', () => {
    expect(downloadUnavailableReason('addon', 'progressive')).toBe(null);
    expect(downloadUnavailableReason('local', null)).toBe(null);
    expect(downloadUnavailableReason('addon', 'hls')).toBe('Só streaming — HLS');
    expect(downloadUnavailableReason('addon', 'dash')).toBe('Só streaming — DASH');
    expect(downloadUnavailableReason('addon', 'torrent')).toBe('Não baixável (torrent)');
    expect(downloadUnavailableReason('iptv', 'progressive')).toBe('Só streaming — IPTV');
  });

  it('deduplica addon pela URL e local pelo itemId', () => {
    const sources = dedupeDownloadSources([
      { itemId: 'local-1', origin: 'local' },
      { itemId: 'local-1', origin: 'local' },
      {
        itemId: 'addon:a',
        origin: 'addon',
        streamUrl: 'https://cdn.example/a.mp4?token=1',
      },
      {
        itemId: 'addon:b',
        origin: 'addon',
        streamUrl: 'https://cdn.example/a.mp4?token=2',
      },
      {
        itemId: 'addon:c',
        origin: 'addon',
        streamUrl: 'https://cdn.example/b.mp4',
      },
    ]);
    expect(sources.map((item) => item.itemId)).toEqual(['local-1', 'addon:a', 'addon:c']);
  });

  it('ordena baixáveis antes das só streaming', () => {
    const sorted = sortDownloadSources([
      { itemId: 'hls', downloadable: false },
      { itemId: 'mp4', downloadable: true },
      { itemId: 'hls2', downloadable: false },
    ]);
    expect(sorted.map((item) => item.itemId)).toEqual(['mp4', 'hls', 'hls2']);
  });

  it('compacta metadados vazios', () => {
    expect(
      compactDownloadSource({
        itemId: 'x',
        origin: 'local',
        label: 'Local',
        libraryName: 'Filmes',
        qualityLabel: '',
        format: 'mp4',
        languageHint: null,
        subtitleCount: 0,
        sizeBytes: 0,
        downloadable: true,
        unavailableReason: null,
      }),
    ).toEqual({
      itemId: 'x',
      origin: 'local',
      label: 'Local',
      libraryName: 'Filmes',
      qualityLabel: null,
      format: 'mp4',
      languageHint: null,
      subtitleCount: null,
      sizeBytes: null,
      downloadable: true,
      unavailableReason: null,
    });
  });

  it('mantém motivo quando a fonte não é baixável', () => {
    expect(
      compactDownloadSource({
        itemId: 'y',
        origin: 'addon',
        label: 'Addon',
        libraryName: 'Frost',
        qualityLabel: '1080p',
        format: null,
        languageHint: 'pt',
        subtitleCount: null,
        sizeBytes: null,
        downloadable: false,
        unavailableReason: 'Só streaming — HLS',
      }).unavailableReason,
    ).toBe('Só streaming — HLS');
  });
});
