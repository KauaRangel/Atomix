import { describe, expect, it } from 'vitest';
import { isFourDigitPin } from './pin.js';

describe('isFourDigitPin', () => {
  it('aceita exatamente quatro números', () => {
    expect(isFourDigitPin('1234')).toBe(true);
  });

  it('recusa letras, tamanho diferente e valor ausente', () => {
    expect(isFourDigitPin('12a4')).toBe(false);
    expect(isFourDigitPin('12345')).toBe(false);
    expect(isFourDigitPin('123')).toBe(false);
    expect(isFourDigitPin(undefined)).toBe(false);
  });
});
