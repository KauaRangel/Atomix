import { describe, expect, it } from 'vitest';
import { parseRemoteContentLength } from './addon-stream-size.js';

function headers(map: Record<string, string>) {
  return {
    get(name: string) {
      const key = Object.keys(map).find((item) => item.toLowerCase() === name.toLowerCase());
      return key ? map[key]! : null;
    },
  };
}

describe('parseRemoteContentLength', () => {
  it('usa Content-Length quando válido', () => {
    expect(parseRemoteContentLength(headers({ 'Content-Length': '1048576' }))).toBe(1048576);
    expect(parseRemoteContentLength(headers({ 'Content-Length': '0' }))).toBe(null);
  });

  it('extrai o total de Content-Range', () => {
    expect(
      parseRemoteContentLength(headers({ 'Content-Range': 'bytes 0-0/987654321' })),
    ).toBe(987654321);
    expect(parseRemoteContentLength(headers({ 'Content-Range': 'bytes */500' }))).toBe(500);
  });
});
