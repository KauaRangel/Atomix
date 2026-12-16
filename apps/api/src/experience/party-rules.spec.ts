import { describe, expect, it } from 'vitest';
import { expectedPosition, roomExpired } from './party-rules.js';

describe('watch party rules', () => {
  it('avança a posição pelo relógio do servidor enquanto está reproduzindo', () => {
    const position = expectedPosition(
      { status: 'playing', position: 10, updatedAt: 1_000, seq: 1 },
      6_000,
    );
    expect(position).toBe(15);
  });

  it('não avança uma sala pausada', () => {
    expect(
      expectedPosition({ status: 'paused', position: 10, updatedAt: 1_000, seq: 1 }, 9_000),
    ).toBe(10);
  });

  it('expira sala vazia e sala antiga', () => {
    expect(roomExpired({ closed: false, createdAt: 0, emptySince: 0, now: 61_000 })).toBe(true);
    expect(roomExpired({ closed: false, createdAt: 0, emptySince: null, now: 1_000 })).toBe(false);
    expect(
      roomExpired({
        closed: false,
        createdAt: 0,
        emptySince: null,
        now: 8 * 60 * 60 * 1000 + 1,
      }),
    ).toBe(true);
  });
});
