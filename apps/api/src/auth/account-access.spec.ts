import { describe, expect, it } from 'vitest';
import { SIGNUP_REVIEW_MS, accountAccess, reviewExpiresAt } from './account-access.js';

describe('acesso de conta', () => {
  it('trata conta antiga sem status como ativa', () => {
    expect(accountAccess({})).toBe('active');
  });

  it('expira uma solicitação pendente depois de 7 dias', () => {
    const requestedAt = '2026-01-01T00:00:00.000Z';
    expect(accountAccess({ status: 'pending', requestedAt, now: Date.parse(requestedAt) + 1000 })).toBe('pending');
    expect(
      accountAccess({
        status: 'pending',
        requestedAt,
        now: Date.parse(requestedAt) + SIGNUP_REVIEW_MS + 1,
      }),
    ).toBe('expired');
    expect(reviewExpiresAt(requestedAt)).toBe(new Date(Date.parse(requestedAt) + SIGNUP_REVIEW_MS).toISOString());
  });
});
