import type { StreamPlaybackKind } from './addon-stream-rank.js';

export type StreamHealthStatus = 'available' | 'unavailable' | 'inconclusive';

export type StreamHealthResult = {
  status: StreamHealthStatus;
  reason: string;
};

const DEFAULT_TIMEOUT_MS = 8_000;
const SAMPLE_BYTES = 2_047;

/**
 * Verifica se um stream HTTP/HLS consegue entregar mídia inicializável.
 * Não baixa o conteúdo inteiro — só um pedaço curto (Range / playlist).
 * CORS não entra na análise (probe server-side).
 */
export async function probeStreamPlayability(
  url: string,
  kind: StreamPlaybackKind | 'progressive' | 'hls',
  proxyHeaders: Record<string, string> = {},
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<StreamHealthResult> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { status: 'unavailable', reason: 'url_invalid' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { status: 'unavailable', reason: 'protocol_unsupported' };
  }

  const headers: Record<string, string> = {
    Accept: '*/*',
    'User-Agent': proxyHeaders['User-Agent'] || 'Atomix/1.0 (+addon-health)',
    ...proxyHeaders,
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    if (kind === 'hls' || looksLikeHlsUrl(url)) {
      return await probeHls(parsed, headers, controller.signal);
    }
    return await probeProgressive(parsed, headers, controller.signal);
  } catch (error) {
    if (isAbortError(error)) {
      return { status: 'inconclusive', reason: 'timeout' };
    }
    return {
      status: 'inconclusive',
      reason: error instanceof Error ? 'network_error' : 'unknown_error',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function probeProgressive(
  url: URL,
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<StreamHealthResult> {
  const response = await fetch(url, {
    method: 'GET',
    redirect: 'follow',
    signal,
    headers: {
      ...headers,
      Range: `bytes=0-${SAMPLE_BYTES}`,
    },
  });
  await response.body?.cancel().catch(() => undefined);

  if (isConfirmedDead(response.status)) {
    return { status: 'unavailable', reason: `http_${response.status}` };
  }
  if (response.status === 429 || response.status >= 500) {
    return { status: 'inconclusive', reason: `http_${response.status}` };
  }
  if (response.status !== 200 && response.status !== 206) {
    return { status: 'inconclusive', reason: `http_${response.status}` };
  }

  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  if (contentType.includes('text/html') || contentType.includes('application/json')) {
    return { status: 'unavailable', reason: 'not_media' };
  }
  if (
    contentType.startsWith('video/') ||
    contentType.startsWith('audio/') ||
    contentType.includes('mpegurl') ||
    contentType.includes('octet-stream') ||
    contentType.includes('mp4') ||
    contentType.includes('matroska')
  ) {
    return { status: 'available', reason: 'range_ok' };
  }
  // CDN sem Content-Type útil mas com 206/200: trata como disponível.
  const length = Number(response.headers.get('content-length') ?? 0);
  if (response.status === 206 || length > 0) {
    return { status: 'available', reason: 'range_ok' };
  }
  return { status: 'inconclusive', reason: 'empty_headers' };
}

async function probeHls(
  url: URL,
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<StreamHealthResult> {
  const response = await fetch(url, {
    method: 'GET',
    redirect: 'follow',
    signal,
    headers,
  });
  if (isConfirmedDead(response.status)) {
    await response.body?.cancel().catch(() => undefined);
    return { status: 'unavailable', reason: `http_${response.status}` };
  }
  if (response.status === 429 || response.status >= 500) {
    await response.body?.cancel().catch(() => undefined);
    return { status: 'inconclusive', reason: `http_${response.status}` };
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    return { status: 'inconclusive', reason: `http_${response.status}` };
  }
  const text = (await response.text()).slice(0, 4_096);
  if (/#EXTM3U/i.test(text)) {
    return { status: 'available', reason: 'hls_playlist' };
  }
  if (/<!doctype html>|<html/i.test(text)) {
    return { status: 'unavailable', reason: 'html_instead_of_playlist' };
  }
  return { status: 'inconclusive', reason: 'not_playlist' };
}

function isConfirmedDead(status: number) {
  return status === 404 || status === 410 || status === 451 || status === 400;
}

function looksLikeHlsUrl(url: string) {
  const clean = url.split('?')[0]?.toLowerCase() ?? '';
  return /\.m3u8$/i.test(clean) || /\/hls\//i.test(url);
}

function isAbortError(error: unknown) {
  return (
    (error instanceof Error && error.name === 'AbortError') ||
    (typeof error === 'object' &&
      error !== null &&
      'name' in error &&
      (error as { name: string }).name === 'AbortError')
  );
}
