import { describe, expect, it } from 'vitest';
import { countM3uUrlLines, removeM3uEntriesByUrls } from './m3u-entry-edit.js';

const SAMPLE = `#EXTM3U
#EXTINF:-1 tvg-id="a" group-title="Filmes",Filme Bom
http://cdn.example/ok.mp4
#EXTINF:-1 tvg-id="b",Filme Quebrado
http://cdn.example/gone.mp4
#EXTGRP:Series
#EXTINF:-1,Série Ok
http://cdn.example/series.m3u8
`;

describe('m3u-entry-edit', () => {
  it('remove somente o bloco EXTINF+URL alvo', () => {
    const result = removeM3uEntriesByUrls(SAMPLE, ['http://cdn.example/gone.mp4']);
    expect(result.removed).toBe(1);
    expect(result.kept).toBe(2);
    expect(result.content).toContain('Filme Bom');
    expect(result.content).toContain('http://cdn.example/ok.mp4');
    expect(result.content).toContain('Série Ok');
    expect(result.content).not.toContain('Filme Quebrado');
    expect(result.content).not.toContain('http://cdn.example/gone.mp4');
    expect(result.content.startsWith('#EXTM3U')).toBe(true);
  });

  it('preserva BOM e quebras CRLF', () => {
    const raw = `\uFEFF#EXTM3U\r\n#EXTINF:-1,A\r\nhttp://a/1\r\n#EXTINF:-1,B\r\nhttp://b/2\r\n`;
    const result = removeM3uEntriesByUrls(raw, ['http://b/2']);
    expect(result.hadBom).toBe(true);
    expect(result.newline).toBe('\r\n');
    expect(result.content.charCodeAt(0)).toBe(0xfeff);
    expect(result.content).toContain('http://a/1');
    expect(result.content).not.toContain('http://b/2');
  });

  it('conta URLs corretamente', () => {
    expect(countM3uUrlLines(SAMPLE)).toBe(3);
  });
});
