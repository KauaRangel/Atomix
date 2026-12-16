export const PARTY_MAX_MEMBERS = 8;
export const PARTY_EMPTY_MS = 60_000;
export const PARTY_DISCONNECT_MS = 20_000;
export const PARTY_MAX_AGE_MS = 8 * 60 * 60 * 1000;
export const PARTY_DRIFT_SEEK_SECONDS = 2.5;
export const PARTY_DRIFT_NUDGE_SECONDS = 0.8;

export type PartyStatus = 'idle' | 'playing' | 'paused';

export type PartyPlayback = {
  status: PartyStatus;
  position: number;
  updatedAt: number;
  seq: number;
};

export function expectedPosition(playback: PartyPlayback, now = Date.now()) {
  if (playback.status !== 'playing') {
    return Math.max(0, playback.position);
  }
  const elapsed = Math.max(0, now - playback.updatedAt) / 1000;
  return Math.max(0, playback.position + elapsed);
}

export function roomExpired(input: {
  closed: boolean;
  createdAt: number;
  emptySince: number | null;
  now?: number;
}) {
  const now = input.now ?? Date.now();
  if (input.closed) {
    return true;
  }
  if (now - input.createdAt > PARTY_MAX_AGE_MS) {
    return true;
  }
  return input.emptySince != null && now - input.emptySince > PARTY_EMPTY_MS;
}
