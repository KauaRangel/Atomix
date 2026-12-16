import { describe, expect, it } from 'vitest';
import {
  classifyStreamUrl,
  isTorrentStream,
  rankAddonStreams,
  rankAddonStreamsWithStats,
} from './addon-stream-rank.js';

describe('addon-stream-rank', () => {
  it('descarta torrents e magnets', () => {
    expect(isTorrentStream({ infoHash: 'abc' })).toBe(true);
    expect(isTorrentStream({ url: 'magnet:?xt=urn:btih:abc' })).toBe(true);
    expect(isTorrentStream({ url: 'https://cdn.example/video.mp4' })).toBe(false);
  });

  it('classifica URLs HTTP sem inventar qualidade', () => {
    expect(classifyStreamUrl('https://cdn.example/a.m3u8')).toBe('hls');
    expect(classifyStreamUrl('https://cdn.example/a.mp4')).toBe('progressive');
    expect(classifyStreamUrl('https://cdn.example/a.mkv')).toBe('incompatible');
    expect(classifyStreamUrl('https://cdn.example/a.mpd')).toBe('dash');
  });

  it('prioriza fonte reprodutível e usa qualidade só quando anunciada', () => {
    const ranked = rankAddonStreams(
      [
        { url: 'https://cdn.example/low.mp4', title: 'SD' },
        { url: 'https://cdn.example/film.m3u8', title: '1080p HLS' },
        { url: 'https://cdn.example/film.mp4', title: '1080p' },
        { url: 'magnet:?xt=urn:btih:x', title: '4K torrent' },
        { url: 'https://cdn.example/x.mkv', title: '4K MKV' },
      ],
      { preferProgressive: true },
    );
    expect(ranked[0]?.url).toBe('https://cdn.example/film.mp4');
    expect(ranked[0]?.qualityLabel).toBe('1080p');
    expect(ranked.some((item) => item.url.includes('magnet'))).toBe(false);
    expect(ranked.some((item) => item.url.endsWith('.mkv'))).toBe(false);
    expect(ranked.map((item) => item.url)).toContain('https://cdn.example/film.m3u8');
    expect(ranked.map((item) => item.url)).toContain('https://cdn.example/low.mp4');
  });

  it('aceita HTTP notWebReady (proxy do Atomix) e lê qualidade do name', () => {
    const ranked = rankAddonStreams([
      {
        url: 'https://frost.example/movie/v1.token',
        name: 'FrostStream 4K HDR',
        title: 'Filme em Português',
        behaviorHints: { notWebReady: true },
      },
    ]);
    expect(ranked).toHaveLength(1);
    expect(ranked[0]?.qualityLabel).toBe('4K');
    expect(ranked[0]?.kind).toBe('progressive');
  });

  it('conta descartes por motivo sem limitar fontes HTTP válidas', () => {
    const { ranked, stats } = rankAddonStreamsWithStats([
      { infoHash: 'abc', title: 'torrent' },
      { url: 'magnet:?xt=urn:btih:x', title: 'magnet' },
      { url: 'https://cdn.example/a.mpd', title: 'dash' },
      { url: 'https://cdn.example/a.mkv', title: 'mkv' },
      { url: 'ftp://cdn.example/a.mp4', title: 'ftp' },
      { url: 'https://cdn.example/a.mp4', title: '1080p' },
      { url: 'https://cdn.example/b.mp4', title: '720p' },
      { url: 'https://cdn.example/c.m3u8', title: 'HLS' },
    ]);
    expect(ranked).toHaveLength(3);
    expect(stats.raw).toBe(8);
    expect(stats.kept).toBe(3);
    expect(stats.torrent).toBe(2);
    expect(stats.dash).toBe(1);
    expect(stats.incompatible).toBe(1);
    expect(stats.noHttpUrl).toBe(1);
  });
});

