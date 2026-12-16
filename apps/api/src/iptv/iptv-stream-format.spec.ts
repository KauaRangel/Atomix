import { describe, expect, it } from 'vitest';
import {
  looksLikeBrowserDirect,
  looksLikeHls,
  looksLikeMpegTs,
  needsRemoteRemux,
} from './iptv-stream-format.js';

describe('iptv-stream-format', () => {
  it('distingue HLS, MPEG-TS e progressive download', () => {
    expect(looksLikeHls('https://cdn.example/live/index.m3u8')).toBe(true);
    expect(looksLikeHls('https://cdn.example/hls/channel/stream')).toBe(true);
    expect(looksLikeMpegTs('http://servidor.exemplo.com:8080/movie/u/p/12345.ts')).toBe(
      true,
    );
    expect(looksLikeMpegTs('http://servidor.exemplo.com/series/u/p/67890.ts?token=abc')).toBe(
      true,
    );
    expect(looksLikeMpegTs('https://cdn.example/live/index.m3u8')).toBe(false);
    expect(looksLikeBrowserDirect('https://cdn.example/film.mp4')).toBe(true);
    expect(needsRemoteRemux('http://x/movie/1.ts')).toBe(true);
    expect(needsRemoteRemux('http://x/film.mp4')).toBe(false);
    expect(needsRemoteRemux('http://x/live.m3u8')).toBe(false);
  });
});
