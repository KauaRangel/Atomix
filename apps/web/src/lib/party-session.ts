export type PartyRole = "host" | "guest" | null;

let role: PartyRole = null;
const listeners = new Set<() => void>();

export function getPartyRole() {
  return role;
}

export function setPartyRole(next: PartyRole) {
  role = next;
  for (const listener of listeners) {
    listener();
  }
}

export function subscribePartyRole(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
