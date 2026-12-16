import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

export type ParsedM3uEntry = {
  name: string;
  streamUrl: string;
  groupTitle: string | null;
  tvgId: string | null;
  logoUrl: string | null;
  duration: number | null;
  attrs: Record<string, string>;
};

export function parseM3uPlaylist(raw: string): ParsedM3uEntry[] {
  const entries: ParsedM3uEntry[] = [];
  const state = createParseState();
  for (const original of raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split('\n')) {
    const entry = pushM3uLine(state, original);
    if (entry) {
      entries.push(entry);
    }
  }
  return entries;
}

/** Lê o arquivo linha a linha — não carrega a lista inteira na memória. */
export async function* iterateM3uFile(filePath: string): AsyncGenerator<ParsedM3uEntry> {
  const stream = createReadStream(filePath, { encoding: 'utf8' });
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  const state = createParseState();
  let first = true;
  try {
    for await (const original of lines) {
      const line = first ? original.replace(/^\uFEFF/, '') : original;
      first = false;
      const entry = pushM3uLine(state, line);
      if (entry) {
        yield entry;
      }
    }
  } finally {
    lines.close();
    stream.destroy();
  }
}

type ParseState = {
  pending: { name: string; attrs: Record<string, string>; duration: number | null } | null;
  lastGroup: string | null;
};

function createParseState(): ParseState {
  return { pending: null, lastGroup: null };
}

function pushM3uLine(state: ParseState, original: string): ParsedM3uEntry | null {
  const line = original.trim();
  if (!line || line.startsWith('#EXTM3U') || line.startsWith('#EXTVLCOPT')) {
    return null;
  }
  if (line.startsWith('#EXTGRP:')) {
    state.lastGroup = line.slice('#EXTGRP:'.length).trim() || null;
    if (state.pending && state.lastGroup) {
      state.pending.attrs['group-title'] = state.lastGroup;
    }
    return null;
  }
  if (line.startsWith('#EXTINF:')) {
    state.pending = parseExtInf(line);
    if (state.lastGroup && !state.pending.attrs['group-title']) {
      state.pending.attrs['group-title'] = state.lastGroup;
    }
    return null;
  }
  if (line.startsWith('#')) {
    return null;
  }
  if (!state.pending) {
    return null;
  }
  const attrs = state.pending.attrs;
  const entry: ParsedM3uEntry = {
    name: state.pending.name || streamLeafName(line),
    streamUrl: line,
    groupTitle: attrs['group-title']?.trim() || null,
    tvgId: attrs['tvg-id']?.trim() || null,
    logoUrl: attrs['tvg-logo']?.trim() || null,
    duration: state.pending.duration,
    attrs,
  };
  state.pending = null;
  return entry;
}

function parseExtInf(line: string) {
  const body = line.slice('#EXTINF:'.length);
  const comma = body.indexOf(',');
  const meta = comma >= 0 ? body.slice(0, comma) : body;
  const name = comma >= 0 ? body.slice(comma + 1).trim() : '';
  const durationMatch = meta.match(/^(-?\d+(?:\.\d+)?)/);
  const duration = durationMatch ? Number(durationMatch[1]) : null;
  const attrs: Record<string, string> = {};
  const attrRegex = /([a-zA-Z0-9-]+)="([^"]*)"/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(meta))) {
    attrs[match[1].toLowerCase()] = match[2];
  }
  return {
    name: name || attrs['tvg-name']?.trim() || 'Sem título',
    attrs,
    duration: Number.isFinite(duration) ? duration : null,
  };
}

function streamLeafName(url: string) {
  try {
    const parsed = new URL(url);
    const leaf = decodeURIComponent(parsed.pathname.split('/').pop() ?? '');
    return leaf || 'Sem título';
  } catch {
    return 'Sem título';
  }
}
