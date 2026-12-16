import { describe, expect, it } from 'vitest';
import {
  addonHlsProxyUri,
  absolutizePlaylistUri,
  isAllowedAddonHlsSrc,
  isHlsPlaylistBody,
  rewriteAddonHlsPlaylist,
} from './addon-hls-rewrite.js';

describe('rewriteAddonHlsPlaylist', () => {
  it('detecta corpo de playlist HLS', () => {
    expect(isHlsPlaylistBody('#EXTM3U\n#EXTINF:1,\nseg.ts\n')).toBe(true);
    expect(isHlsPlaylistBody('not a playlist')).toBe(false);
  });

  it('absolutiza path relativo a partir da URL base', () => {
    expect(absolutizePlaylistUri('/hls/abc', 'https://cdn.example/play/master.m3u8')).toBe(
      'https://cdn.example/hls/abc',
    );
    expect(absolutizePlaylistUri('media.m3u8', 'https://cdn.example/play/master.m3u8')).toBe(
      'https://cdn.example/play/media.m3u8',
    );
  });

  it('reescreve URIs relativas com aliases curtos no proxy', () => {
    const aliases = new Map<string, string>();
    let n = 0;
    const body = [
      '#EXTM3U',
      '#EXT-X-STREAM-INF:BANDWIDTH=1000',
      '/hls/variant',
      '#EXT-X-KEY:METHOD=AES-128,URI="/keys/1.key"',
      'seg0.ts',
    ].join('\n');
    const out = rewriteAddonHlsPlaylist(
      body,
      'https://cdn.example/play/master.m3u8',
      '/playback/addon/abc',
      'tok',
      (url) => {
        const existing = aliases.get(url);
        if (existing) {
          return existing;
        }
        const key = `k${++n}`;
        aliases.set(url, key);
        return key;
      },
    );
    expect(out).toContain(addonHlsProxyUri('/playback/addon/abc', 'k1', 'tok'));
    expect(out).toContain(addonHlsProxyUri('/playback/addon/abc', 'k2', 'tok'));
    expect(out).toContain(addonHlsProxyUri('/playback/addon/abc', 'k3', 'tok'));
    expect(out).not.toContain('src=');
    expect(out).not.toContain('\n/hls/variant');
    expect(aliases.get('https://cdn.example/hls/variant')).toBe('k1');
  });

  it('rejeita src de outro origin', () => {
    expect(
      isAllowedAddonHlsSrc('https://cdn.example/a.m3u8', 'https://cdn.example/hls/x'),
    ).toBe(true);
    expect(
      isAllowedAddonHlsSrc('https://cdn.example/a.m3u8', 'https://evil.example/hls/x'),
    ).toBe(false);
  });
});
