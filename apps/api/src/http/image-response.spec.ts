import { describe, expect, it } from 'vitest';
import {
  artworkCachePolicy,
  imageCacheControl,
  imageEtag,
  imageNotModified,
} from './image-response.js';

describe('cache de imagens', () => {
  it('guarda a arte versionada por um ano e revalida a que não tem versão', () => {
    expect(imageCacheControl('versioned')).toBe('public, max-age=31536000, immutable');
    expect(imageCacheControl('shared')).toBe(
      'public, max-age=86400, stale-while-revalidate=604800',
    );
    expect(imageCacheControl('private')).toBe('private, max-age=3600, must-revalidate');
  });

  it('só trata como versionada quando o parâmetro v corresponde à data do arquivo', () => {
    expect(artworkCachePolicy('1000', 1000.4)).toBe('versioned');
    expect(artworkCachePolicy('999', 1000)).toBe('shared');
    expect(artworkCachePolicy(undefined, 1000)).toBe('shared');
  });

  it('responde 304 pelo ETag e nunca para um pedido com Range', () => {
    const etag = imageEtag(1000, 20);
    expect(imageNotModified(etag, etag, false)).toBe(true);
    expect(imageNotModified(`W/"outro", ${etag}`, etag, false)).toBe(true);
    expect(imageNotModified(etag, etag, true)).toBe(false);
    expect(imageNotModified(undefined, etag, false)).toBe(false);
  });
});
