import { describe, expect, it } from 'vitest';
import { withDeadline } from './with-deadline.js';

describe('withDeadline', () => {
  it('encerra uma consulta que não responde', async () => {
    const pending = new Promise<string>(() => undefined);
    await expect(withDeadline(pending, 30)).rejects.toThrow('database_timeout');
  });

  it('entrega o valor quando a consulta termina a tempo', async () => {
    await expect(withDeadline(Promise.resolve('pronto'), 200)).resolves.toBe(
      'pronto',
    );
  });
});
