import { accountDeleteError, accountRole, roleChangeError } from './roles.js';

describe('cargos do servidor', () => {
  it('trata cargo ausente ou antigo como usuário', () => {
    expect(accountRole(undefined)).toBe('user');
    expect(accountRole('member')).toBe('user');
    expect(accountRole('admin')).toBe('admin');
  });

  it('impede o administrador de remover o próprio cargo e de deixar o servidor sem administrador', () => {
    expect(
      roleChangeError({
        actorId: 'admin-1',
        targetId: 'admin-1',
        nextRole: 'user',
        adminIds: ['admin-1', 'admin-2'],
      }),
    ).toMatch(/próprio cargo/);
    expect(
      roleChangeError({
        actorId: 'admin-1',
        targetId: 'admin-2',
        nextRole: 'user',
        adminIds: ['admin-2'],
      }),
    ).toMatch(/pelo menos um administrador/);
    expect(
      roleChangeError({
        actorId: 'admin-1',
        targetId: 'user-1',
        nextRole: 'admin',
        adminIds: ['admin-1'],
      }),
    ).toBeNull();
  });

  it('impede excluir a própria conta e o último administrador', () => {
    expect(
      accountDeleteError({
        actorId: 'admin-1',
        targetId: 'admin-1',
        adminIds: ['admin-1', 'admin-2'],
      }),
    ).toMatch(/própria conta/);
    expect(
      accountDeleteError({
        actorId: 'admin-1',
        targetId: 'admin-2',
        adminIds: ['admin-2'],
      }),
    ).toMatch(/pelo menos um administrador/);
    expect(
      accountDeleteError({
        actorId: 'admin-1',
        targetId: 'user-1',
        adminIds: ['admin-1'],
      }),
    ).toBeNull();
  });
});
