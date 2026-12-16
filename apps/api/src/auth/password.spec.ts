import { hashPassword, verifyPassword } from './password.js';

describe('password hashing', () => {
  it('armazena hash e valida a senha original', async () => {
    const hash = await hashPassword('segredo-atomix');
    expect(hash.startsWith('scrypt:')).toBe(true);
    expect(hash.includes('segredo-atomix')).toBe(false);
    await expect(verifyPassword('segredo-atomix', hash)).resolves.toBe(true);
    await expect(verifyPassword('outra', hash)).resolves.toBe(false);
  });
});
