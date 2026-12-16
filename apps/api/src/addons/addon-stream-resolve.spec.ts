import { describe, expect, it } from 'vitest';
import { rankAddonStreams } from './addon-stream-rank.js';
import type { StremioStream } from './stremio-protocol.client.js';

describe('addon stream resolve for playback', () => {
  it('escolhe automaticamente a melhor fonte HTTP e ignora torrent', () => {
    const streams: StremioStream[] = [
      { infoHash: 'abc', title: '1080p torrent' },
      { url: 'magnet:?xt=urn:btih:x', title: 'magnet' },
      {
        url: 'https://cdn.example/movie.m3u8',
        title: '720p HLS',
        name: '720p',
      },
      {
        url: 'https://cdn.example/movie.mp4',
        title: '1080p MP4',
        name: '1080p',
      },
    ];
    const ranked = rankAddonStreams(streams, { preferProgressive: true });
    expect(ranked.length).toBeGreaterThan(0);
    expect(ranked[0]?.url).toContain('.mp4');
    expect(ranked.every((item) => item.url.startsWith('http'))).toBe(true);
  });
});
