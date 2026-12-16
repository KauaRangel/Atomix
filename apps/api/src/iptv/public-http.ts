import { isIP } from 'node:net';
import { lookup } from 'node:dns/promises';

/** Bloqueia hosts privados/metadados (mesmo padrão dos avatares). */
export async function assertPublicHttp(url: URL) {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('protocolo');
  }
  if (url.username || url.password) {
    throw new Error('credencial');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host === 'metadata.google.internal') {
    throw new Error('host');
  }
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((item) => item.address);
  if (addresses.length === 0) {
    throw new Error('rede');
  }
  // Só bloqueia se TODOS os endereços forem privados (dual-stack público+IPv6 ok).
  if (addresses.every(isBlockedAddress)) {
    throw new Error('rede');
  }
}

function isBlockedAddress(address: string) {
  const normalized = address.toLowerCase().replace(/^\[|\]$/g, '');

  if (normalized.includes(':')) {
    if (normalized === '::1') {
      return true;
    }
    if (normalized.startsWith('fe80:')) {
      return true;
    }
    // Unique local addresses fc00::/7
    if (/^f[cd][0-9a-f]{0,2}:/i.test(normalized)) {
      return true;
    }
    if (normalized.startsWith('::ffff:')) {
      return isBlockedAddress(normalized.slice('::ffff:'.length));
    }
    // IPv6 público (GitHub, CDNs, etc.) é permitido.
    return false;
  }

  const parts = normalized.split('.').map((item) => Number(item));
  if (parts.length !== 4 || parts.some((item) => !Number.isInteger(item))) {
    return true;
  }
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

export function redactUrlForLog(value: string) {
  try {
    const url = new URL(value);
    url.password = '';
    url.username = '';
    if (url.search) {
      url.search = '?[redacted]';
    }
    return url.toString();
  } catch {
    return '[invalid-url]';
  }
}
