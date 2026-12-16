import path from 'node:path';
import { isVideoFile, shouldSkipMediaName } from './filename-parse.js';

/**
 * Sufixos de arquivo incompleto usados por clientes torrent / downloaders.
 * Mantido alinhado a library-watch-plan TEMP_SUFFIX, com extras universais.
 */
export const INCOMPLETE_TEMP_SUFFIX =
  /\.(part|tmp|temp|crdownload|download|partial|filepart|!qb|!ut|opdownload|incomplete)$/i;

export const INCOMPLETE_MEDIA_FLAG = 'ATOMIX_LIBRARY_INCOMPLETE_MEDIA';

export function incompleteMediaEnabled(
  raw: string | undefined | null = process.env[INCOMPLETE_MEDIA_FLAG],
): boolean {
  const flag = raw?.trim().toLowerCase();
  return flag === 'true' || flag === '1' || flag === 'on';
}

export function hasIncompleteTempSuffix(fileName: string): boolean {
  return INCOMPLETE_TEMP_SUFFIX.test(path.basename(fileName));
}

/** Remove um ou mais sufixos temporários: `Filme.mkv.part` → `Filme.mkv`. */
export function stripIncompleteSuffix(fileName: string): string {
  let name = path.basename(fileName);
  for (let i = 0; i < 4; i += 1) {
    if (!INCOMPLETE_TEMP_SUFFIX.test(name)) {
      break;
    }
    name = name.replace(INCOMPLETE_TEMP_SUFFIX, '');
  }
  return name;
}

/**
 * Caminho canônico na biblioteca (identidade estável).
 * `Dark/S01/Dark.S01E02.mkv.!qB` → `Dark/S01/Dark.S01E02.mkv`
 */
export function canonicalRelativePath(relativePath: string): string {
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized) {
    return '';
  }
  const parts = normalized.split('/');
  const last = parts[parts.length - 1] ?? '';
  parts[parts.length - 1] = stripIncompleteSuffix(last);
  return parts.filter(Boolean).join('/');
}

export function isIncompleteVideoCandidate(fileName: string): boolean {
  const base = path.basename(fileName);
  if (!base || base.startsWith('.')) {
    return false;
  }
  const canonical = stripIncompleteSuffix(base);
  if (!isVideoFile(canonical) || shouldSkipMediaName(canonical)) {
    return false;
  }
  return hasIncompleteTempSuffix(base) || isVideoFile(base);
}

export function stableLibraryFileId(libraryId: string, relativePath: string): string {
  return `${libraryId}:${canonicalRelativePath(relativePath)}`;
}
