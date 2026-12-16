const PROBE_TIMEOUT_MS = 8_000;

/** Lê tamanho total a partir de Content-Length ou Content-Range. */
export function parseRemoteContentLength(
  headers: Headers | { get(name: string): string | null },
) {
  const lengthHeader = headers.get('content-length');
  if (lengthHeader) {
    const value = Number(lengthHeader);
    if (Number.isFinite(value) && value > 0) {
      return value;
    }
  }
  const rangeHeader = headers.get('content-range');
  if (!rangeHeader) {
    return null;
  }
  // bytes 0-0/12345678  ou  bytes */12345678
  const match = /\/(\d+)\s*$/.exec(rangeHeader);
  if (!match) {
    return null;
  }
  const total = Number(match[1]);
  return Number.isFinite(total) && total > 0 ? total : null;
}

export async function probeHttpContentLength(
  url: string,
  proxyHeaders: Record<string, string> = {},
  timeoutMs = PROBE_TIMEOUT_MS,
): Promise<number | null> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  const headers: Record<string, string> = {
    Accept: '*/*',
    'User-Agent': proxyHeaders['User-Agent'] || 'Atomix/1.0 (+addon-size-probe)',
    ...proxyHeaders,
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const head = await fetch(parsed, {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
      headers,
    });
    const fromHead = parseRemoteContentLength(head.headers);
    if (fromHead != null) {
      return fromHead;
    }

    // Muitos CDNs ignoram HEAD — tenta Range curto.
    const ranged = await fetch(parsed, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        ...headers,
        Range: 'bytes=0-0',
      },
    });
    const fromRange = parseRemoteContentLength(ranged.headers);
    await ranged.body?.cancel().catch(() => undefined);
    return fromRange;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
