import { AsyncLocalStorage } from 'node:async_hooks';
import type { RequestUser } from './request-user.js';

const storage = new AsyncLocalStorage<{ user: RequestUser | null }>();

export function runWithRequestUser<T>(
  user: RequestUser | null,
  next: () => T,
): T {
  return storage.run({ user }, next);
}

export function currentRequestUser(): RequestUser | null {
  return storage.getStore()?.user ?? null;
}

export function currentAccountId(): string | null {
  return currentRequestUser()?.accountId ?? null;
}

export function currentProfileId(): string | null {
  return currentRequestUser()?.profileId ?? null;
}
