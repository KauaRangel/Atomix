import os from 'node:os';
import path from 'node:path';
import { mkdtemp } from 'node:fs/promises';
import {
  allowedLibraryRoots,
  assertLibraryPath,
  assertRootCandidate,
  canonicalPath,
  expandLibraryPath,
  isInsideRoots,
} from './path-guard.js';

describe('path-guard', () => {
  it('rejeita caminho fora das raízes autorizadas', () => {
    const result = assertLibraryPath(path.resolve('/tmp/outra'), [
      path.resolve('/media'),
    ]);
    expect(result.ok).toBe(false);
  });

  it('rejeita pastas de sistema mesmo se autorizadas', () => {
    const result = assertLibraryPath('C:\\Windows\\System32', [
      'C:\\Windows\\System32',
    ]);
    expect(result.ok).toBe(false);
  });

  it('aceita pasta existente dentro da raiz', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'atomix-lib-'));
    const result = assertLibraryPath(root, [root]);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(canonicalPath(result.path)).toBe(canonicalPath(root));
    }
    expect(isInsideRoots(root, [root])).toBe(true);
  });

  it('interpreta aspas, pontuação e várias pastas no .env', () => {
    const roots = allowedLibraryRoots(' "D:\\\\Midia" ; E:/Series , F:\\Animes ');
    expect(roots.length).toBeGreaterThanOrEqual(1);
    expect(expandLibraryPath('"D:\\Midia"')).toBe('D:\\Midia');
  });

  it('bloqueia traversal para fora da raiz', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'atomix-lib-'));
    const result = assertLibraryPath(path.join(root, '..', '..'), [root]);
    expect(result.ok).toBe(false);
  });

  it('rejeita candidato inexistente ao autorizar raiz', () => {
    const result = assertRootCandidate(
      path.join(os.tmpdir(), `atomix-missing-${Date.now()}`),
    );
    expect(result.ok).toBe(false);
  });
});

if (process.platform === 'win32') {
  describe('path-guard windows', () => {
    it('trata letra de unidade como raiz e contém subpastas', () => {
      expect(isInsideRoots('D:\\Midia\\Filmes', ['D:\\'])).toBe(true);
      expect(isInsideRoots('C:\\Outro', ['D:\\'])).toBe(false);
      expect(expandLibraryPath('D:')).toBe('D:\\');
    });
  });
}
