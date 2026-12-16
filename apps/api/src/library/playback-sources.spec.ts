import { describe, expect, it } from 'vitest';
import {
  availabilityLabel,
  preferredPlaybackSource,
  qualityLabelFromText,
  rankPlaybackSources,
  sourceDisplayLabel,
} from './playback-sources.js';

describe('playback-sources', () => {
  it('prioriza fonte local sobre externa mesmo com resolução menor', () => {
    const ranked = rankPlaybackSources([
      {
        itemId: 'iptv:a',
        origin: 'iptv',
        label: 'Fonte A — 4K',
        libraryId: 'a',
        libraryName: 'A',
        fileName: 'x',
        season: null,
        episode: null,
        title: 'Filme',
        qualityLabel: '4K',
      },
      {
        itemId: 'lib:1',
        origin: 'local',
        label: 'Biblioteca — 1080p',
        libraryId: 'lib',
        libraryName: 'Filmes',
        fileName: 'x.mkv',
        season: null,
        episode: null,
        title: 'Filme',
        qualityLabel: '1080p',
      },
    ]);
    expect(ranked[0]?.itemId).toBe('lib:1');
  });

  it('entre externas escolhe a melhor qualidade verificável', () => {
    const preferred = preferredPlaybackSource([
      {
        itemId: 'iptv:720',
        origin: 'iptv',
        label: 'A',
        libraryId: 'a',
        libraryName: 'A',
        fileName: 'a',
        season: null,
        episode: null,
        title: 'Filme',
        qualityLabel: '720p',
      },
      {
        itemId: 'iptv:4k',
        origin: 'iptv',
        label: 'B',
        libraryId: 'b',
        libraryName: 'B',
        fileName: 'b',
        season: null,
        episode: null,
        title: 'Filme',
        qualityLabel: '4K',
      },
    ]);
    expect(preferred?.itemId).toBe('iptv:4k');
  });

  it('monta rótulo de disponibilidade', () => {
    expect(availabilityLabel([{ itemId: 'a' }]).label).toBe('Disponível na biblioteca');
    expect(availabilityLabel([{ itemId: 'iptv:1' }]).label).toBe(
      'Disponível em fonte externa',
    );
    expect(
      availabilityLabel([{ itemId: 'a' }, { itemId: 'iptv:1' }]).label,
    ).toBe('Biblioteca local + Fontes externas');
  });

  it('extrai qualidade só de padrões claros', () => {
    expect(qualityLabelFromText('Homem-Aranha 1080p')).toBe('1080p');
    expect(qualityLabelFromText('Filme 4K HDR')).toBe('4K');
    expect(qualityLabelFromText('Filme sem marca')).toBeNull();
  });

  it('formata label de fonte', () => {
    expect(
      sourceDisplayLabel({
        origin: 'local',
        libraryName: 'Filmes',
        qualityLabel: '1080p',
      }),
    ).toBe('Filmes — 1080p');
    expect(
      sourceDisplayLabel({
        origin: 'iptv',
        libraryName: 'Lista A',
        qualityLabel: '4K',
      }),
    ).toBe('Fonte Lista A — 4K');
  });
});
