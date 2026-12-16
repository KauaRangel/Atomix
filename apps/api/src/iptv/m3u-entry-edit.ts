/**
 * Edição segura de playlists M3U: remove blocos EXTINF+URL sem deixar metadados órfãos.
 */

export type M3uEditResult = {
  content: string;
  removed: number;
  kept: number;
  hadBom: boolean;
  newline: '\n' | '\r\n';
};

/** Remove entradas cujo streamUrl esteja no conjunto (comparação exata da linha de URL). */
export function removeM3uEntriesByUrls(raw: string, urlsToRemove: Iterable<string>): M3uEditResult {
  const remove = new Set([...urlsToRemove].map((item) => item.trim()).filter(Boolean));
  const hadBom = raw.charCodeAt(0) === 0xfeff;
  const text = hadBom ? raw.slice(1) : raw;
  const newline: '\n' | '\r\n' = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);

  const out: string[] = [];
  let removed = 0;
  let kept = 0;
  let pending: string[] = [];
  let pendingHasExtInf = false;

  const flushPending = (keep: boolean) => {
    if (pending.length === 0) {
      return;
    }
    if (keep) {
      out.push(...pending);
    }
    pending = [];
    pendingHasExtInf = false;
  };

  for (const original of lines) {
    const trimmed = original.trim();

    if (!trimmed) {
      if (pendingHasExtInf) {
        pending.push(original);
      } else {
        out.push(original);
      }
      continue;
    }

    if (trimmed.startsWith('#EXTM3U')) {
      flushPending(true);
      out.push(original);
      continue;
    }

    if (trimmed.startsWith('#EXTINF:')) {
      flushPending(true);
      pending = [original];
      pendingHasExtInf = true;
      continue;
    }

    if (trimmed.startsWith('#')) {
      // Metadados auxiliares (#EXTGRP, #EXTVLCOPT, etc.) ligados ao próximo EXTINF/URL.
      if (pendingHasExtInf) {
        pending.push(original);
      } else {
        // Comentários soltos antes de um EXTINF — manter no arquivo.
        out.push(original);
      }
      continue;
    }

    // Linha de URL
    if (pendingHasExtInf) {
      pending.push(original);
      const drop = remove.has(trimmed);
      if (drop) {
        removed += 1;
        flushPending(false);
      } else {
        kept += 1;
        flushPending(true);
      }
      continue;
    }

    // URL sem EXTINF precedente — tratar como entrada simples.
    if (remove.has(trimmed)) {
      removed += 1;
    } else {
      kept += 1;
      out.push(original);
    }
  }

  flushPending(true);

  // Evita arquivo só com BOM / linhas vazias sem cabeçalho.
  const joined = out.join(newline);
  const normalized =
    joined.trim().length === 0
      ? `#EXTM3U${newline}`
      : joined.startsWith('#EXTM3U')
        ? joined
        : `#EXTM3U${newline}${joined}`;

  return {
    content: hadBom ? `\uFEFF${normalized}` : normalized,
    removed,
    kept,
    hadBom,
    newline,
  };
}

export function countM3uUrlLines(raw: string) {
  const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  let count = 0;
  let sawExtInf = false;
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith('#EXTINF:')) {
      sawExtInf = true;
      continue;
    }
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    if (sawExtInf) {
      count += 1;
      sawExtInf = false;
    } else {
      count += 1;
    }
  }
  return count;
}
