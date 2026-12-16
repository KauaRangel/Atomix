import { describe, expect, it } from 'vitest';
import {
  addonCapabilities,
  addonSupportsResource,
  manifestUrlFromTransport,
  normalizeTransportUrl,
  parseStremioManifest,
} from './stremio-manifest.js';

describe('stremio-manifest', () => {
  it('normaliza URL com ou sem manifest.json', () => {
    expect(normalizeTransportUrl('https://example.com/addon/')).toBe(
      'https://example.com/addon',
    );
    expect(normalizeTransportUrl('https://example.com/addon/manifest.json')).toBe(
      'https://example.com/addon',
    );
    expect(manifestUrlFromTransport('https://example.com/addon')).toBe(
      'https://example.com/addon/manifest.json',
    );
  });

  it('rejeita URL inválida', () => {
    expect(() => normalizeTransportUrl('ftp://x')).toThrow('protocolo');
    expect(() => normalizeTransportUrl('não-é-url')).toThrow('url_invalida');
  });

  it('interpreta recursos e tipos do manifesto', () => {
    const manifest = parseStremioManifest({
      id: 'com.example.addon',
      name: 'Exemplo',
      version: '1.0.0',
      description: 'Teste',
      types: ['movie', 'series'],
      resources: [
        'catalog',
        { name: 'stream', types: ['movie', 'series'], idPrefixes: ['tt'] },
        'subtitles',
      ],
      idPrefixes: ['tt'],
    });
    const caps = addonCapabilities(manifest);
    expect(caps.hasCatalog).toBe(true);
    expect(caps.hasStream).toBe(true);
    expect(caps.hasSubtitles).toBe(true);
    expect(caps.hasMeta).toBe(false);
    expect(addonSupportsResource(manifest, 'stream', 'movie')).toBe(true);
    expect(addonSupportsResource(manifest, 'meta', 'movie')).toBe(false);
  });

  it('exige id, nome e recursos', () => {
    expect(() => parseStremioManifest({ name: 'X', resources: ['stream'] })).toThrow(
      'manifesto_incompleto',
    );
    expect(() =>
      parseStremioManifest({ id: 'x', name: 'X', resources: [] }),
    ).toThrow('sem_recursos');
  });
});
