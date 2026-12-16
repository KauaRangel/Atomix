import { describe, expect, it } from 'vitest';
import { encodeCatalogExtra } from './stremio-protocol.client.js';

function catalogSupportsSearch(catalog: {
  extra?: unknown[];
  extraSupported?: string[];
}) {
  if (Array.isArray(catalog.extraSupported)) {
    return catalog.extraSupported.includes('search');
  }
  if (!Array.isArray(catalog.extra) || catalog.extra.length === 0) {
    return true;
  }
  return catalog.extra.some((item) => {
    if (typeof item === 'string') {
      return item === 'search';
    }
    if (item && typeof item === 'object' && 'name' in item) {
      return String((item as { name?: string }).name) === 'search';
    }
    return false;
  });
}

describe('addon catalog search helpers', () => {
  it('reconhece catálogos com extra search', () => {
    expect(catalogSupportsSearch({ extra: [{ name: 'search' }] })).toBe(true);
    expect(catalogSupportsSearch({ extraSupported: ['search', 'skip'] })).toBe(true);
    expect(catalogSupportsSearch({ extra: [{ name: 'genre' }] })).toBe(false);
    expect(catalogSupportsSearch({})).toBe(true);
  });

  it('preserva = nos extras de catálogo Stremio', () => {
    expect(encodeCatalogExtra('search=Inception')).toBe('search=Inception');
    expect(encodeCatalogExtra('search=The Matrix')).toBe('search=The%20Matrix');
    expect(encodeCatalogExtra('search=foo&skip=10')).toBe('search=foo&skip=10');
  });
});
