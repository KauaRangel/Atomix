import { describe, expect, it } from 'vitest';
import { publicApiBase } from './public-base.js';

describe('publicApiBase', () => {
  it('mantém localhost quando a variável não existe', () => {
    expect(publicApiBase(undefined, '3001')).toBe('http://localhost:3001');
    expect(publicApiBase(null, undefined)).toBe('http://localhost:3001');
  });

  it('devolve caminho relativo quando a base pública está vazia', () => {
    expect(publicApiBase('', '3001')).toBe('');
    expect(publicApiBase('   ', '3001')).toBe('');
  });

  it('remove a barra final de um endereço configurado', () => {
    expect(publicApiBase('https://kauazinlab.online/', '3001')).toBe(
      'https://kauazinlab.online',
    );
  });
});
