import { describe, expect, it } from 'vitest';
import { clampMenuPosition } from './menu-position';

describe('posição do menu', () => {
  it('entra na janela quando o cursor está perto da borda', () => {
    expect(
      clampMenuPosition({ x: 900, y: 700 }, { width: 220, height: 180 }, { width: 1000, height: 800 }),
    ).toEqual({ x: 772, y: 612 });
  });

  it('não deixa o menu sair pela esquerda ou pelo topo', () => {
    expect(
      clampMenuPosition({ x: -20, y: -10 }, { width: 100, height: 40 }, { width: 800, height: 600 }),
    ).toEqual({ x: 8, y: 8 });
  });
});
