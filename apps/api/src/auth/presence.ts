const seen = new Map<string, number>();
const WINDOW_MS = 90_000;

export function notePresence(accountId: string | null | undefined) {
  if (!accountId) {
    return;
  }
  seen.set(accountId, Date.now());
}

export function connectedAccounts(now = Date.now()) {
  for (const [id, at] of seen) {
    if (now - at > WINDOW_MS) {
      seen.delete(id);
    }
  }
  return seen.size;
}
