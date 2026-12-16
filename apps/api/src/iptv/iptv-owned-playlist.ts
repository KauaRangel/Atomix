/**
 * Gera o texto M3U da lista própria Atomix a partir dos registros do banco.
 * A lista original do usuário nunca é reutilizada — só as URLs individuais aprovadas.
 */
export type OwnedPlaylistEntry = {
  name: string;
  streamUrl: string;
  groupTitle?: string | null;
  tvgId?: string | null;
  logoUrl?: string | null;
  duration?: number | null;
  season?: number | null;
  episode?: number | null;
};

export function buildOwnedM3uPlaylist(
  entries: OwnedPlaylistEntry[],
  options: { listName?: string } = {},
): string {
  const lines: string[] = ['#EXTM3U'];
  if (options.listName?.trim()) {
    lines.push(`#PLAYLIST:${options.listName.trim()}`);
  }
  for (const entry of entries) {
    if (!entry.streamUrl?.trim()) {
      continue;
    }
    const attrs: string[] = [];
    if (entry.tvgId?.trim()) {
      attrs.push(`tvg-id="${escapeAttr(entry.tvgId.trim())}"`);
    }
    if (entry.logoUrl?.trim()) {
      attrs.push(`tvg-logo="${escapeAttr(entry.logoUrl.trim())}"`);
    }
    if (entry.groupTitle?.trim()) {
      attrs.push(`group-title="${escapeAttr(entry.groupTitle.trim())}"`);
    }
    if (entry.season != null && entry.episode != null) {
      attrs.push(`tvg-name="${escapeAttr(entry.name)}"`);
    }
    const duration =
      typeof entry.duration === 'number' && Number.isFinite(entry.duration)
        ? entry.duration
        : -1;
    const meta = attrs.length > 0 ? `${duration} ${attrs.join(' ')}` : String(duration);
    lines.push(`#EXTINF:${meta},${entry.name.replace(/[\r\n]+/g, ' ').trim() || 'Sem título'}`);
    lines.push(entry.streamUrl.trim());
  }
  return `${lines.join('\n')}\n`;
}

function escapeAttr(value: string) {
  return value.replace(/"/g, "'");
}
