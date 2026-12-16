import { describe, expect, it } from 'vitest';
import {
  canonicalRelativePath,
  hasIncompleteTempSuffix,
  incompleteMediaEnabled,
  isIncompleteVideoCandidate,
  stableLibraryFileId,
  stripIncompleteSuffix,
} from './incomplete-media.js';

describe('incomplete-media', () => {
  it('respeita a feature flag', () => {
    expect(incompleteMediaEnabled(undefined)).toBe(false);
    expect(incompleteMediaEnabled('false')).toBe(false);
    expect(incompleteMediaEnabled('true')).toBe(true);
    expect(incompleteMediaEnabled('1')).toBe(true);
    expect(incompleteMediaEnabled('on')).toBe(true);
  });

  it('canonicaliza .part e .!qB', () => {
    expect(stripIncompleteSuffix('Filme (2024).mkv.part')).toBe('Filme (2024).mkv');
    expect(stripIncompleteSuffix('Filme (2024).mkv.!qB')).toBe('Filme (2024).mkv');
    expect(hasIncompleteTempSuffix('Filme.mkv.part')).toBe(true);
    expect(hasIncompleteTempSuffix('Filme.mkv.!qB')).toBe(true);
    expect(canonicalRelativePath('Movies/Filme (2024).mkv.part')).toBe(
      'Movies/Filme (2024).mkv',
    );
    expect(canonicalRelativePath('Dark/Season 01/Dark.S01E02.mkv.!qB')).toBe(
      'Dark/Season 01/Dark.S01E02.mkv',
    );
  });

  it('mantém identidade estável entre temp e definitivo', () => {
    expect(stableLibraryFileId('filmes', 'A.mkv.part')).toBe('filmes:A.mkv');
    expect(stableLibraryFileId('filmes', 'A.mkv.!qB')).toBe('filmes:A.mkv');
    expect(stableLibraryFileId('filmes', 'A.mkv')).toBe('filmes:A.mkv');
  });

  it('aceita candidatos de vídeo incompletos e rejeita sample', () => {
    expect(isIncompleteVideoCandidate('Movie.mkv.part')).toBe(true);
    expect(isIncompleteVideoCandidate('Movie.mkv.!qB')).toBe(true);
    expect(isIncompleteVideoCandidate('Movie.mkv')).toBe(true);
    expect(isIncompleteVideoCandidate('Movie.sample.mkv.part')).toBe(false);
    expect(isIncompleteVideoCandidate('nota.txt')).toBe(false);
  });
});
