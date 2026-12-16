import { describe, expect, it, vi, afterEach } from 'vitest';

vi.mock('./public-http.js', () => ({
  assertPublicHttp: vi.fn(async () => undefined),
  redactUrlForLog: (value: string) => {
    try {
      const url = new URL(value);
      if (url.search) {
        url.search = '?[redacted]';
      }
      url.username = '';
      url.password = '';
      return url.toString();
    } catch {
      return '[invalid-url]';
    }
  },
}));

import {
  classifyHttpStatus,
  classifyResponse,
  detectErrorPayload,
  extractHlsMediaRefs,
  matchErrorPhrase,
  probeStreamUrl,
} from './iptv-stream-probe.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('iptv-stream-probe classification', () => {
  it('classifica 404/410 como inválido permanente', () => {
    expect(classifyHttpStatus(404)).toBe('invalid');
    expect(classifyHttpStatus(410)).toBe('invalid');
  });

  it('classifica timeouts e 503 como temporário', () => {
    expect(classifyHttpStatus(503)).toBe('temporary');
    expect(classifyHttpStatus(429)).toBe('temporary');
    const transport = classifyResponse(0, null, null, 'TimeoutError: aborted');
    expect(transport.status).toBe('temporary');
  });

  it('classifica 401/403 como autenticação', () => {
    expect(classifyHttpStatus(401)).toBe('auth');
    expect(classifyHttpStatus(403)).toBe('auth');
  });

  it('não trata HTML 200 como stream válido', () => {
    const result = classifyResponse(200, 'text/html; charset=utf-8', '<!DOCTYPE html><html>');
    expect(result.status).toBe('incompatible');
  });

  it('não inventa disponibilidade sem evidência', () => {
    const result = classifyResponse(200, 'application/octet-stream', '????');
    expect(result.status).toBe('unchecked');
  });

  it('corpo vazio com Content-Type de vídeo não é sucesso', () => {
    const result = classifyResponse(200, 'video/mp4', '');
    expect(result.status).toBe('unchecked');
  });
});

describe('erros disfarçados de HTTP 200', () => {
  it('detecta JSON Stream not found', () => {
    const body = JSON.stringify({
      error: 'Stream not found',
      message: 'Content ID 123 movie does not exist on server',
    });
    const detected = detectErrorPayload(body, 'application/json');
    expect(detected?.message).toMatch(/stream not found/i);

    const classified = classifyResponse(200, 'application/json', body);
    expect(classified.status).toBe('invalid');
    expect(classified.responseKind).toBe('json');
    expect(classified.serverMessage).toMatch(/stream not found/i);
  });

  it('detecta frases de erro em texto', () => {
    expect(matchErrorPhrase('Movie does not exist')).toBeTruthy();
    expect(matchErrorPhrase('Episode not found')).toBeTruthy();
    expect(matchErrorPhrase('Channel unavailable')).toBeTruthy();
    expect(matchErrorPhrase('Invalid stream')).toBeTruthy();
    expect(matchErrorPhrase('File not found')).toBeTruthy();
    expect(matchErrorPhrase('Access denied')).toBeTruthy();
  });

  it('não marca JSON de erro como mídia mesmo com content-type enganoso', () => {
    const body = '{"error":"Stream not found","message":"gone"}';
    const classified = classifyResponse(200, 'application/octet-stream', body);
    expect(classified.status).toBe('invalid');
  });
});

describe('HLS refs', () => {
  it('extrai playlists e segmentos', () => {
    const body = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=800000
https://cdn.example/hq.m3u8
#EXTINF:4,
seg0.ts
#EXTINF:4,
seg1.ts
`;
    const refs = extractHlsMediaRefs(body, 'https://cdn.example/master.m3u8');
    expect(refs.some((item) => item.kind === 'playlist')).toBe(true);
    expect(refs.filter((item) => item.kind === 'segment')).toHaveLength(2);
  });
});

describe('probeStreamUrl integração', () => {
  it('1) mídia válida HTTP 200/206 com ftyp', async () => {
    stubFetch([
      jsonResponse(206, 'video/mp4', 'xxxxftypisomxxxxmdatxxxx'),
    ]);
    const result = await probeStreamUrl('https://cdn.example/movie.mp4');
    expect(result.status).toBe('ok');
    expect(result.stage).toBe('media');
  });

  it('2) HTTP 200 com JSON Stream not found', async () => {
    stubFetch([
      jsonResponse(
        200,
        'application/json',
        JSON.stringify({
          error: 'Stream not found',
          message: 'Content ID abc movie does not exist on server',
        }),
      ),
    ]);
    const result = await probeStreamUrl('https://provider.example/movie/abc');
    expect(result.status).toBe('invalid');
    expect(result.responseKind).toBe('json');
    expect(result.serverMessage).toMatch(/stream not found/i);
  });

  it('3) HTTP 404', async () => {
    stubFetch([jsonResponse(404, 'text/plain', 'missing')]);
    const result = await probeStreamUrl('https://cdn.example/gone.mp4');
    expect(result.status).toBe('invalid');
  });

  it('4) HTTP 403', async () => {
    stubFetch([jsonResponse(403, 'text/plain', 'forbidden')]);
    const result = await probeStreamUrl('https://cdn.example/secret.mp4');
    expect(result.status).toBe('auth');
  });

  it('5) HTTP 500', async () => {
    stubFetch([jsonResponse(500, 'text/plain', 'boom')]);
    const result = await probeStreamUrl('https://cdn.example/fail.mp4');
    expect(result.status).toBe('temporary');
  });

  it('6) corpo vazio', async () => {
    stubFetch([jsonResponse(200, 'video/mp4', '')]);
    const result = await probeStreamUrl('https://cdn.example/empty.mp4');
    expect(result.status).toBe('unchecked');
  });

  it('7) timeout', async () => {
    stubFetch([
      () => Promise.reject(new DOMException('The operation was aborted.', 'AbortError')),
      () => Promise.reject(new DOMException('The operation was aborted.', 'AbortError')),
    ]);
    const result = await probeStreamUrl('https://cdn.example/slow.mp4', { timeoutMs: 50 });
    expect(result.status).toBe('temporary');
  });

  it('8) redirecionamento para destino final', async () => {
    stubFetch([
      redirectResponse(302, 'https://cdn.example/final.mp4'),
      jsonResponse(206, 'video/mp4', 'xxxxftypisomxxxx'),
    ]);
    const result = await probeStreamUrl('https://cdn.example/start.mp4');
    expect(result.status).toBe('ok');
    expect(result.finalUrl).toContain('cdn.example/final.mp4');
  });

  it('9) M3U8 válido com segmentos acessíveis', async () => {
    stubFetch([
      jsonResponse(
        200,
        'application/vnd.apple.mpegurl',
        '#EXTM3U\n#EXTINF:4,\nhttps://cdn.example/seg0.ts\n#EXTINF:4,\nhttps://cdn.example/seg1.ts\n',
      ),
      // segmentos (MPEG-TS sync bytes)
      binaryResponse(206, 'video/mp2t', mpegTsSample()),
      binaryResponse(206, 'video/mp2t', mpegTsSample()),
    ]);
    const result = await probeStreamUrl('https://cdn.example/index.m3u8');
    expect(result.status).toBe('ok');
    expect(result.stage).toBe('segment');
  });

  it('10) M3U8 com segmentos inexistentes', async () => {
    stubFetch([
      jsonResponse(
        200,
        'application/vnd.apple.mpegurl',
        '#EXTM3U\n#EXTINF:4,\nhttps://cdn.example/missing.ts\n',
      ),
      jsonResponse(404, 'text/plain', 'nope'),
    ]);
    const result = await probeStreamUrl('https://cdn.example/broken.m3u8');
    expect(result.status).toBe('invalid');
    expect(result.stage).toBe('segment');
  });

  it('11) M3U8 com manifesto inválido', async () => {
    stubFetch([
      jsonResponse(200, 'application/vnd.apple.mpegurl', 'isto nao e um manifesto'),
    ]);
    const result = await probeStreamUrl('https://cdn.example/bad.m3u8');
    expect(result.status).toBe('invalid');
  });

  it('12) autenticação', async () => {
    stubFetch([jsonResponse(401, 'application/json', '{"error":"Unauthorized"}')]);
    const result = await probeStreamUrl('https://cdn.example/paid.mp4');
    expect(result.status).toBe('auth');
  });

  it('13) falha temporária e sucesso na nova tentativa', async () => {
    stubFetch([
      jsonResponse(503, 'text/plain', 'busy'),
      jsonResponse(206, 'video/mp4', 'xxxxftypisomxxxx'),
    ]);
    const result = await probeStreamUrl('https://cdn.example/flaky.mp4');
    expect(result.status).toBe('ok');
  });
});

type Stub =
  | Response
  | (() => Promise<Response>);

function stubFetch(queue: Stub[]) {
  const pending = [...queue];
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      const next = pending.shift();
      if (!next) {
        throw new Error('fila de fetch vazia no teste');
      }
      return typeof next === 'function' ? next() : next;
    }),
  );
}

function jsonResponse(status: number, contentType: string, body: string) {
  return new Response(body, {
    status,
    headers: { 'content-type': contentType },
  });
}

function binaryResponse(status: number, contentType: string, body: string) {
  return new Response(Buffer.from(body, 'binary'), {
    status,
    headers: { 'content-type': contentType },
  });
}

function redirectResponse(status: number, location: string) {
  return new Response(null, {
    status,
    headers: { location },
  });
}

function mpegTsSample() {
  const packet = Buffer.alloc(188, 0);
  packet[0] = 0x47;
  return Buffer.concat(Array.from({ length: 8 }, () => packet)).toString('binary');
}
