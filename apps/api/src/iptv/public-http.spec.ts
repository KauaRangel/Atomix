import { describe, expect, it } from 'vitest';
import { assertPublicHttp, redactUrlForLog } from './public-http.js';

describe('assertPublicHttp', () => {
  it('bloqueia localhost e redes privadas IPv4', async () => {
    await expect(assertPublicHttp(new URL('http://127.0.0.1/lista.m3u'))).rejects.toThrow();
    await expect(assertPublicHttp(new URL('http://192.168.0.10/lista.m3u'))).rejects.toThrow();
    await expect(assertPublicHttp(new URL('http://10.0.0.5/lista.m3u'))).rejects.toThrow();
  });

  it('aceita host público por IP', async () => {
    await expect(assertPublicHttp(new URL('https://8.8.8.8/lista.m3u8'))).resolves.toBeUndefined();
  });

  it('aceita IPv6 público (não trata todo IPv6 como privado)', async () => {
    await expect(
      assertPublicHttp(new URL('https://[2606:4700:4700::1111]/lista.m3u8')),
    ).resolves.toBeUndefined();
  });
});

describe('redactUrlForLog', () => {
  it('omite query string', () => {
    expect(redactUrlForLog('https://cdn.example/x.m3u8?token=segredo')).toContain('[redacted]');
    expect(redactUrlForLog('https://cdn.example/x.m3u8?token=segredo')).not.toContain('segredo');
  });
});
