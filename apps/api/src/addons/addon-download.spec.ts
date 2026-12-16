import { describe, expect, it } from 'vitest';
import { isAddonPlayItemId, parseAddonPlayItem } from './addon-ids.js';
import { classifyStreamUrl } from './addon-stream-rank.js';
import { isDownloadableStreamKind } from '../library/download-sources.js';

describe('addon download eligibility', () => {
  it('identifica item addon rico e legado', () => {
    expect(isAddonPlayItemId('addon:movie:1726:-:-:abc')).toBe(true);
    expect(parseAddonPlayItem('addon:movie:1726:-:-:abc')).toMatchObject({
      type: 'movie',
      tmdbId: 1726,
      cacheId: 'abc',
    });
    expect(isAddonPlayItemId('addon:legacy-uuid')).toBe(true);
  });

  it('marca HLS e torrent como não baixáveis (arquivo único)', () => {
    expect(classifyStreamUrl('https://cdn.example/a.m3u8')).toBe('hls');
    expect(isDownloadableStreamKind('addon', 'hls')).toBe(false);
    expect(isDownloadableStreamKind('addon', 'progressive')).toBe(true);
    expect(isDownloadableStreamKind('iptv', 'progressive')).toBe(false);
  });
});
