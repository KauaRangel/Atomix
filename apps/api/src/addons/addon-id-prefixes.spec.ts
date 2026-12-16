import { describe, expect, it } from 'vitest';
import {
  addonAcceptsContentId,
  effectiveIdPrefixes,
} from './addon-stream.service.js';
import { parseStremioManifest } from './stremio-manifest.js';

describe('addon id prefixes', () => {
  it('aceita IMDb tt e tmdb: quando o manifesto declara ambos', () => {
    const manifest = parseStremioManifest({
      id: 'com.frost.example',
      name: 'FrostStream',
      types: ['movie', 'series'],
      resources: ['meta', 'stream'],
      idPrefixes: ['tt', 'cs:', 'tmdb:'],
    });
    const prefixes = effectiveIdPrefixes(manifest);
    expect(addonAcceptsContentId(prefixes, 'tt1375666')).toBe(true);
    expect(addonAcceptsContentId(prefixes, 'tmdb:27205')).toBe(true);
    expect(addonAcceptsContentId(prefixes, 'cs:movie:a-origem')).toBe(true);
  });

  it('une idPrefixes do resource tipado quando o topo está vazio', () => {
    const manifest = parseStremioManifest({
      id: 'com.example.streams',
      name: 'Streams',
      types: ['movie'],
      resources: [
        { name: 'stream', types: ['movie'], idPrefixes: ['tt'] },
      ],
    });
    const prefixes = effectiveIdPrefixes(manifest);
    expect(prefixes).toEqual(['tt']);
    expect(addonAcceptsContentId(prefixes, 'tt0111161')).toBe(true);
    expect(addonAcceptsContentId(prefixes, 'tmdb:278')).toBe(false);
  });
});
