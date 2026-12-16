/** Base vazia gera caminhos relativos (/media/...). Ausente continua em localhost. */
export function publicApiBase(
  configured: string | null | undefined,
  port?: string | null,
) {
  if (typeof configured === 'string' && configured.trim() === '') {
    return '';
  }
  const value = configured?.trim();
  if (value) {
    return value.replace(/\/$/, '');
  }
  return `http://localhost:${port?.trim() || '3001'}`;
}
