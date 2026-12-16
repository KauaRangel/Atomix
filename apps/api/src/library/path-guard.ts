import { accessSync, existsSync, realpathSync, statSync, constants } from 'node:fs';
import path from 'node:path';

const BLOCKED_NAMES = new Set([
  'windows',
  'system32',
  'syswow64',
  'program files',
  'program files (x86)',
  'programdata',
  'etc',
  'proc',
  'sys',
  'boot',
  'root',
]);

export function parseLibraryRootList(raw: string | undefined): string[] {
  return (raw ?? '')
    .replace(/^\uFEFF/, '')
    .split(/[\n;]+/)
    .flatMap((chunk) => chunk.split(','))
    .map((item) => expandLibraryPath(item))
    .filter(Boolean);
}

export function allowedLibraryRoots(raw: string | undefined): string[] {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const item of parseLibraryRootList(raw)) {
    const key = canonicalPath(item);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    unique.push(path.resolve(item));
  }
  return unique;
}

export function expandLibraryPath(input: string): string {
  let value = input.trim().replace(/^\uFEFF/, '');
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1).trim();
  }
  if (!value) {
    return '';
  }
  if (process.platform === 'win32' && /^[a-zA-Z]:$/.test(value)) {
    value = `${value}\\`;
  }
  return value;
}

export function readableLibraryRoots(raw: string | undefined): string[] {
  return allowedLibraryRoots(raw).filter((root) => isReadableDirectory(root));
}

export function assertLibraryPath(
  input: string,
  roots: string[],
): { ok: true; path: string } | { ok: false; message: string } {
  const prepared = prepareAbsolutePath(input);
  if (!prepared.ok) {
    return prepared;
  }

  if (roots.length === 0) {
    return {
      ok: false,
      message:
        'Nenhuma pasta autorizada. Em Configurações → Biblioteca, autorize uma pasta que o servidor consiga ler, ou defina ATOMIX_LIBRARY_ROOTS / MEDIA_LIBRARY_PATH no arquivo .env da API (apps/api/.env).',
    };
  }

  return finalizeLibraryPath(prepared.path, roots, true, 'dir');
}

export function assertRootCandidate(
  input: string,
): { ok: true; path: string } | { ok: false; message: string } {
  const prepared = prepareAbsolutePath(input);
  if (!prepared.ok) {
    return prepared;
  }
  return finalizeLibraryPath(prepared.path, [prepared.path], false, 'dir');
}

export function assertLibraryFile(
  input: string,
  roots: string[],
): { ok: true; path: string } | { ok: false; message: string } {
  const prepared = prepareAbsolutePath(input);
  if (!prepared.ok) {
    return prepared;
  }
  if (roots.length === 0) {
    return {
      ok: false,
      message: 'Nenhuma pasta autorizada para reprodução.',
    };
  }
  return finalizeLibraryPath(prepared.path, roots, true, 'file');
}

export function isInsideRoots(target: string, roots: string[]): boolean {
  const normalized = canonicalPath(target);
  return roots.some((root) => {
    const base = canonicalPath(root);
    const prefix = base.endsWith('/') ? base : `${base}/`;
    return normalized === base || normalized.startsWith(prefix);
  });
}

function prepareAbsolutePath(
  input: string,
): { ok: true; path: string } | { ok: false; message: string } {
  const trimmed = expandLibraryPath(input);
  if (!trimmed) {
    return { ok: false, message: 'Informe a pasta de origem no servidor.' };
  }
  if (trimmed.includes('\0')) {
    return { ok: false, message: 'Caminho inválido.' };
  }

  let resolved: string;
  try {
    resolved = path.resolve(trimmed);
  } catch {
    return { ok: false, message: 'Caminho inválido.' };
  }

  if (!path.isAbsolute(resolved)) {
    return { ok: false, message: 'Use um caminho absoluto no servidor.' };
  }

  if (isBlockedPath(resolved)) {
    return { ok: false, message: 'Esta pasta do sistema não pode ser usada.' };
  }

  return { ok: true, path: resolved };
}

function finalizeLibraryPath(
  resolved: string,
  roots: string[],
  requireInside: boolean,
  kind: 'dir' | 'file',
): { ok: true; path: string } | { ok: false; message: string } {
  let real = resolved;
  if (existsSync(resolved)) {
    try {
      real = realpathSync.native(resolved);
    } catch {
      return {
        ok: false,
        message: 'Não foi possível ler a pasta. Verifique as permissões do servidor.',
      };
    }
  }

  if (requireInside && !isInsideRoots(real, roots.map(realOrResolved))) {
    return {
      ok: false,
      message:
        'A pasta precisa estar dentro de um diretório autorizado no servidor.',
    };
  }

  if (!existsSync(real)) {
    return {
      ok: false,
      message: 'A pasta não existe ou o servidor não consegue acessá-la.',
    };
  }

  try {
    const stats = statSync(real);
    if (kind === 'dir' && !stats.isDirectory()) {
      return { ok: false, message: 'O caminho informado não é uma pasta.' };
    }
    if (kind === 'file' && !stats.isFile()) {
      return { ok: false, message: 'O arquivo de mídia não está disponível.' };
    }
    accessSync(real, constants.R_OK);
  } catch {
    return {
      ok: false,
      message: 'Não foi possível ler a pasta. Verifique as permissões do servidor.',
    };
  }

  return { ok: true, path: real };
}

function realOrResolved(root: string): string {
  try {
    return existsSync(root) ? realpathSync.native(root) : path.resolve(root);
  } catch {
    return path.resolve(root);
  }
}

export function discoverAccessibleDrives(authorized: string[]): string[] {
  if (process.platform !== 'win32') {
    return [];
  }
  const authorizedKeys = authorized.map((item) => canonicalPath(item));
  const found: string[] = [];
  for (const letter of 'DEFGHIJKLMNOPQRSTUVWXYZ') {
    const candidate = `${letter}:\\`;
    if (!isReadableDirectory(candidate)) {
      continue;
    }
    const resolved = path.resolve(candidate);
    if (isBlockedPath(resolved)) {
      continue;
    }
    found.push(resolved);
  }
  const cDrive = 'C:\\';
  if (
    isReadableDirectory(cDrive) &&
    authorizedKeys.some((item) => item.startsWith('c:'))
  ) {
    found.unshift(path.resolve(cDrive));
  }
  return found;
}

function isReadableDirectory(root: string): boolean {
  try {
    const real = existsSync(root) ? realpathSync.native(root) : root;
    return statSync(real).isDirectory();
  } catch {
    return false;
  }
}

function isBlockedPath(resolved: string): boolean {
  const segments = canonicalPath(resolved)
    .split('/')
    .filter(Boolean)
    .map((item) => item.toLowerCase());
  if (segments.length <= 1) {
    return false;
  }
  return segments.some((segment) => BLOCKED_NAMES.has(segment));
}

export function canonicalPath(value: string): string {
  const expanded = expandLibraryPath(value) || value;
  let resolved = path.resolve(expanded);
  if (process.platform === 'win32') {
    resolved = resolved.toLowerCase();
  }
  let normalized = resolved.replace(/[/\\]+/g, '/');
  if (/^[a-z]:$/i.test(normalized)) {
    normalized = `${normalized}/`;
  }
  if (normalized.length > 3 && normalized.endsWith('/')) {
    normalized = normalized.slice(0, -1);
  }
  return normalized;
}
