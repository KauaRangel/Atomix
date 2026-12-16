const PREFIX = 'iptv:';

export function iptvPlayItemId(entryId: string) {
  return `${PREFIX}${entryId}`;
}

export function parseIptvPlayItemId(itemId: string | null | undefined) {
  if (!itemId?.startsWith(PREFIX)) {
    return null;
  }
  const id = itemId.slice(PREFIX.length).trim();
  return id || null;
}

export function isIptvPlayItemId(itemId: string | null | undefined) {
  return Boolean(parseIptvPlayItemId(itemId));
}
