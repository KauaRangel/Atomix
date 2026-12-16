import path from 'node:path';

export function mediaPathCandidates(
  stored: string,
  env: {
    host?: string;
    containerRoot?: string;
  },
): string[] {
  const host = (env.host ?? '').trim().replace(/\\/g, '/').replace(/\/$/, '');
  const container = (env.containerRoot ?? '/media/library-1')
    .split(';')[0]
    ?.trim()
    .replace(/\\/g, '/')
    .replace(/\/$/, '');
  const unix = stored.replace(/\\/g, '/');
  const unique: string[] = [];
  const push = (value: string) => {
    if (value && !unique.includes(value)) {
      unique.push(value);
    }
  };
  push(stored);
  push(unix);
  if (host && container) {
    if (unix.toLowerCase().startsWith(host.toLowerCase())) {
      push(`${container}${unix.slice(host.length)}`);
    }
    if (unix.startsWith(container)) {
      const rest = unix.slice(container.length).replace(/\//g, path.sep);
      push(`${host.replace(/\//g, path.sep)}${rest}`);
    }
  }
  return unique;
}

export function libraryFileCandidates(
  root: string,
  relativePath: string,
  absolutePath: string,
  env: {
    host?: string;
    containerRoot?: string;
  },
): string[] {
  const relative = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const unique: string[] = [];
  const push = (value: string) => {
    if (value && !unique.includes(value)) {
      unique.push(value);
    }
  };
  for (const mappedRoot of mediaPathCandidates(root, env)) {
    if (mappedRoot.startsWith('/')) {
      push(`${mappedRoot.replace(/\/$/, '')}/${relative}`);
    } else {
      push(path.resolve(mappedRoot, relativePath));
    }
  }
  for (const candidate of mediaPathCandidates(absolutePath, env)) {
    push(candidate);
  }
  return unique;
}
