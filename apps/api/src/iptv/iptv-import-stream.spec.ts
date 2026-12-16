import { createWriteStream } from 'node:fs';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { classifyM3uEntry } from './m3u-classify.js';
import { iterateM3uFile, parseM3uPlaylist } from './m3u-parser.js';

const temps: string[] = [];

afterEach(async () => {
  await Promise.all(
    temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true }).catch(() => undefined)),
  );
});

async function tempDir() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'atomix-m3u-'));
  temps.push(dir);
  return dir;
}

function entryLine(index: number, kind: 'movie' | 'series' | 'live' = 'movie') {
  if (kind === 'live') {
    return `#EXTINF:-1 tvg-id="ch${index}" group-title="Notícias",Canal ${index}\nhttp://cdn.example/live/${index}.m3u8\n`;
  }
  if (kind === 'series') {
    const season = (index % 5) + 1;
    const episode = (index % 12) + 1;
    return `#EXTINF:-1 group-title="Séries",Show ${index % 200} S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}\nhttp://cdn.example/series/${index}.mkv\n`;
  }
  const year = 1990 + (index % 30);
  return `#EXTINF:-1 tvg-logo="http://cdn.example/p/${index}.jpg" group-title="Filmes",Filme ${index} (${year})\nhttp://cdn.example/movie/${index}.mp4\n`;
}

async function writeSyntheticM3u(
  filePath: string,
  count: number,
  options: { targetBytes?: number } = {},
) {
  const header = '#EXTM3U\n';
  await pipeline(
    Readable.from(
      (async function* () {
        yield header;
        let written = Buffer.byteLength(header);
        for (let i = 0; i < count; i += 1) {
          const kind = i % 11 === 0 ? 'live' : i % 4 === 0 ? 'series' : 'movie';
          const chunk = entryLine(i, kind);
          written += Buffer.byteLength(chunk);
          yield chunk;
          if (options.targetBytes && written >= options.targetBytes) {
            break;
          }
        }
      })(),
    ),
    createWriteStream(filePath),
  );
}

describe('iterateM3uFile — streaming', () => {
  it('importa lista pequena sem carregar tudo de uma vez', async () => {
    const dir = await tempDir();
    const file = path.join(dir, 'small.m3u');
    await writeFile(
      file,
      `#EXTM3U
#EXTINF:-1 group-title="Filmes",Alpha (2001)
http://cdn.example/a.mp4
#EXTINF:-1 group-title="Séries",Beta S01E02
http://cdn.example/b.mkv
#EXTINF:-1 group-title="Notícias",Gamma
http://cdn.example/c.m3u8
`,
    );
    const rows = [];
    for await (const entry of iterateM3uFile(file)) {
      rows.push(classifyM3uEntry(entry));
    }
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.contentType)).toEqual(['movie', 'series', 'live']);
  });

  it('lida com milhares de registros e registros malformados', async () => {
    const dir = await tempDir();
    const file = path.join(dir, 'mid.m3u');
    const count = 5_000;
    let body = '#EXTM3U\n';
    for (let i = 0; i < count; i += 1) {
      body += entryLine(i);
    }
    body += '#EXTINF:-1,Sem URL\n';
    body += 'http://cdn.example/orphan-url-only\n';
    body += '#EXTINF:-1 group-title="X",\nhttp://cdn.example/empty-name.mp4\n';
    await writeFile(file, body);

    let found = 0;
    let malformedName = 0;
    for await (const entry of iterateM3uFile(file)) {
      found += 1;
      if (!entry.name?.trim()) malformedName += 1;
    }
    expect(found).toBeGreaterThanOrEqual(count);
    expect(malformedName).toBe(0);
    // "#EXTINF...,Sem URL" + URL órfã vira entrada; linha com nome vazio ainda gera entrada ("Sem título").
    expect(found).toBe(count + 2);
  });

  it('mantém EXTINF/URL quando o registro atravessa blocos de leitura', async () => {
    const dir = await tempDir();
    const file = path.join(dir, 'split.m3u');
    const longName = `Filme com título ${'muito '.repeat(400)}longo (2019)`;
    await writeFile(
      file,
      `#EXTM3U\n#EXTINF:-1 group-title="Filmes",${longName}\nhttp://cdn.example/vod/long.mp4\n`,
    );
    const entries = [];
    for await (const entry of iterateM3uFile(file)) {
      entries.push(entry);
    }
    expect(entries).toHaveLength(1);
    expect(entries[0]!.name).toContain('muito');
    expect(entries[0]!.streamUrl).toBe('http://cdn.example/vod/long.mp4');
  });

  it('preserva caracteres especiais e UTF-8', async () => {
    const dir = await tempDir();
    const file = path.join(dir, 'utf8.m3u');
    await writeFile(
      file,
      `\uFEFF#EXTM3U
#EXTINF:-1 group-title="Ação & Drama",O Senhor dos Anéis: A Sociedade do Anel (2001)
http://cdn.example/vod/lotr.mp4?token=abc%20def&q=ação
#EXTINF:-1 group-title="Séries",Cidade Invisível S02E03
http://cdn.example/series/ci.mkv
`,
      'utf8',
    );
    const entries = [];
    for await (const entry of iterateM3uFile(file)) {
      entries.push(entry);
    }
    expect(entries[0]!.name).toContain('Senhor dos Anéis');
    expect(entries[0]!.streamUrl).toContain('ação');
    expect(entries[1]!.name).toContain('Invisível');
  });

  it('não materializa array gigante: parseM3uPlaylist é só para amostras', () => {
    const sample = `#EXTM3U
#EXTINF:-1,A
http://a
#EXTINF:-1,B
http://b
`;
    expect(parseM3uPlaylist(sample)).toHaveLength(2);
  });
});

describe('importação sintética grande + memória', () => {
  it('processa dezenas de milhares de registros com heap controlado', async () => {
    const dir = await tempDir();
    const file = path.join(dir, 'tens-of-thousands.m3u');
    const count = 25_000;
    await writeSyntheticM3u(file, count);
    const size = (await stat(file)).size;
    expect(size).toBeGreaterThan(1_000_000);

    if (typeof global.gc === 'function') {
      global.gc();
    }
    const before = process.memoryUsage().heapUsed;
    let found = 0;
    let movies = 0;
    let series = 0;
    let live = 0;
    const batchSize = 250;
    let batch = 0;
    let flushes = 0;
    for await (const entry of iterateM3uFile(file)) {
      found += 1;
      const classified = classifyM3uEntry(entry);
      if (classified.contentType === 'movie') movies += 1;
      else if (classified.contentType === 'series') series += 1;
      else live += 1;
      batch += 1;
      if (batch >= batchSize) {
        batch = 0;
        flushes += 1;
      }
    }
    if (typeof global.gc === 'function') {
      global.gc();
    }
    const after = process.memoryUsage().heapUsed;
    const delta = after - before;

    expect(found).toBe(count);
    expect(movies + series + live).toBe(count);
    expect(flushes).toBeGreaterThan(50);
    // Streaming: crescimento de heap deve ficar bem abaixo do tamanho do arquivo.
    expect(delta).toBeLessThan(size * 0.5);
    expect(delta).toBeLessThan(120 * 1024 * 1024);
  }, 120_000);

  it('arquivo grande sintético (~500 MB quando possível) com memória limitada', async () => {
    const dir = await tempDir();
    const file = path.join(dir, 'large.m3u');
    const targetBytes = Number(process.env.ATOMIX_TEST_LARGE_M3U_BYTES || 512 * 1024 * 1024);
    // Garante entradas suficientes para atingir o alvo (linha ~120 bytes).
    const maxEntries = Math.ceil(targetBytes / 80) + 1_000;
    await writeSyntheticM3u(file, maxEntries, { targetBytes });
    const size = (await stat(file)).size;
    expect(size).toBeGreaterThan(targetBytes * 0.95);

    if (typeof global.gc === 'function') {
      global.gc();
    }
    const before = process.memoryUsage().heapUsed;
    let found = 0;
    let peakDelta = 0;
    for await (const entry of iterateM3uFile(file)) {
      found += 1;
      if (!entry.streamUrl) continue;
      if (found % 50_000 === 0) {
        const delta = process.memoryUsage().heapUsed - before;
        if (delta > peakDelta) peakDelta = delta;
      }
    }
    if (typeof global.gc === 'function') {
      global.gc();
    }
    const endDelta = process.memoryUsage().heapUsed - before;
    peakDelta = Math.max(peakDelta, endDelta);

    expect(found).toBeGreaterThan(100_000);
    // Critério principal: heap não escala com o tamanho do arquivo (~512 MB).
    // Em prática o pico observado fica na ordem de dezenas de MB, não centenas.
    expect(peakDelta).toBeLessThan(150 * 1024 * 1024);
    expect(peakDelta / size).toBeLessThan(0.15);
  }, 600_000);
});
