import { describe, expect, it, vi, afterEach } from 'vitest';
import { probeStreamPlayability } from './addon-stream-health.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('probeStreamPlayability', () => {
  it('marca progressive disponível com 206 e content-type de vídeo', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        status: 206,
        ok: true,
        headers: new Headers({
          'content-type': 'video/mp4',
          'content-length': '2048',
        }),
        body: { cancel: async () => undefined },
      })),
    );
    const result = await probeStreamPlayability(
      'https://cdn.example/movie.mp4',
      'progressive',
    );
    expect(result.status).toBe('available');
  });

  it('marca 404 como indisponível', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        status: 404,
        ok: false,
        headers: new Headers(),
        body: { cancel: async () => undefined },
      })),
    );
    const result = await probeStreamPlayability(
      'https://cdn.example/missing.mp4',
      'progressive',
    );
    expect(result.status).toBe('unavailable');
  });

  it('reconhece playlist HLS', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        status: 200,
        ok: true,
        headers: new Headers({ 'content-type': 'application/vnd.apple.mpegurl' }),
        text: async () => '#EXTM3U\n#EXTINF:4,\nseg0.ts\n',
        body: { cancel: async () => undefined },
      })),
    );
    const result = await probeStreamPlayability(
      'https://cdn.example/index.m3u8',
      'hls',
    );
    expect(result.status).toBe('available');
  });

  it('trata timeout como inconclusivo', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: { signal?: AbortSignal }) => {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
          });
        });
      }),
    );
    const result = await probeStreamPlayability(
      'https://cdn.example/slow.mp4',
      'progressive',
      {},
      20,
    );
    expect(result.status).toBe('inconclusive');
  });
});
