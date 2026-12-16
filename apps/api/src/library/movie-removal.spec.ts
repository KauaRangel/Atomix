import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  exclusiveMovieEntries,
  isInsideDirectory,
  MovieRemovalError,
  removeMovieFiles,
} from './movie-removal.js';

describe('exclusão de um filme', () => {
  it('reconhece só os arquivos do próprio filme numa pasta compartilhada', () => {
    expect(
      exclusiveMovieEntries(
        ['Duna (2021).mkv', 'Duna (2021).srt', 'Duna (2021).nfo', 'Duna (2021)-poster.jpg', 'Outro.mkv', 'Outro.srt', 'poster.jpg'],
        'Duna (2021).mkv',
      ),
    ).toEqual(['Duna (2021).mkv', 'Duna (2021).srt', 'Duna (2021).nfo', 'Duna (2021)-poster.jpg']);
  });

  it('apaga a pasta exclusiva e conserva a raiz da biblioteca', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'atomix-movie-folder-'));
    try {
      const folder = path.join(root, 'Duna (2021)');
      await mkdir(folder, { recursive: true });
      await writeFile(path.join(folder, 'Duna.mkv'), 'video');
      await writeFile(path.join(folder, 'poster.jpg'), 'poster');
      await writeFile(path.join(folder, 'movie.nfo'), 'nfo');
      await writeFile(path.join(root, 'manter.txt'), 'raiz');
      const result = await removeMovieFiles({
        libraryRoot: root,
        movieFile: path.join(folder, 'Duna.mkv'),
        otherItemFiles: [],
      });
      expect(result.mode).toBe('folder');
      await expect(readFile(path.join(folder, 'Duna.mkv'), 'utf8')).rejects.toThrow();
      expect(await readFile(path.join(root, 'manter.txt'), 'utf8')).toBe('raiz');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('não apaga a pasta compartilhada nem o outro filme', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'atomix-movie-shared-'));
    try {
      await writeFile(path.join(root, 'Duna (2021).mkv'), 'video');
      await writeFile(path.join(root, 'Duna (2021).srt'), 'legenda');
      await writeFile(path.join(root, 'Outro.mkv'), 'outro');
      await writeFile(path.join(root, 'Outro.srt'), 'outra');
      const result = await removeMovieFiles({
        libraryRoot: root,
        movieFile: path.join(root, 'Duna (2021).mkv'),
        otherItemFiles: [path.join(root, 'Outro.mkv')],
      });
      expect(result.mode).toBe('files');
      await expect(readFile(path.join(root, 'Duna (2021).mkv'), 'utf8')).rejects.toThrow();
      await expect(readFile(path.join(root, 'Duna (2021).srt'), 'utf8')).rejects.toThrow();
      expect(await readFile(path.join(root, 'Outro.mkv'), 'utf8')).toBe('outro');
      expect(await readFile(path.join(root, 'Outro.srt'), 'utf8')).toBe('outra');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('recusa um arquivo fora da biblioteca', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'atomix-movie-outside-'));
    const outside = await mkdtemp(path.join(os.tmpdir(), 'atomix-movie-secret-'));
    try {
      const movie = path.join(outside, 'secreto.mkv');
      await writeFile(movie, 'video');
      await expect(
        removeMovieFiles({ libraryRoot: root, movieFile: movie, otherItemFiles: [] }),
      ).rejects.toBeInstanceOf(MovieRemovalError);
      expect(await readFile(movie, 'utf8')).toBe('video');
      expect(isInsideDirectory(root, path.join(root, '..', 'fora.mkv'))).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    }
  });

  it('não segue um atalho para fora da biblioteca', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'atomix-movie-link-'));
    const outside = await mkdtemp(path.join(os.tmpdir(), 'atomix-movie-link-out-'));
    try {
      await writeFile(path.join(outside, 'secreto.txt'), 'manter');
      const folder = path.join(root, 'Filme');
      await mkdir(folder, { recursive: true });
      await writeFile(path.join(folder, 'Filme.mkv'), 'video');
      try {
        await symlink(outside, path.join(folder, 'atalho'), 'dir');
      } catch {
        return;
      }
      await removeMovieFiles({
        libraryRoot: root,
        movieFile: path.join(folder, 'Filme.mkv'),
        otherItemFiles: [],
      });
      expect(await readFile(path.join(outside, 'secreto.txt'), 'utf8')).toBe('manter');
    } finally {
      await rm(root, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    }
  });
});
