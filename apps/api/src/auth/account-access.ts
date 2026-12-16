export const SIGNUP_REVIEW_MS = 7 * 24 * 60 * 60 * 1000;

export type AccountAccess = 'active' | 'pending' | 'rejected' | 'expired';

export function reviewExpiresAt(requestedAt: string | null | undefined) {
  const start = requestedAt ? Date.parse(requestedAt) : Number.NaN;
  if (!Number.isFinite(start)) {
    return null;
  }
  return new Date(start + SIGNUP_REVIEW_MS).toISOString();
}

export function accountAccess(input: {
  status?: string | null;
  requestedAt?: string | null;
  now?: number;
}): AccountAccess {
  const now = input.now ?? Date.now();
  if (input.status === 'rejected') {
    return 'rejected';
  }
  if (input.status === 'expired') {
    return 'expired';
  }
  if (input.status !== 'pending') {
    return 'active';
  }
  const start = input.requestedAt ? Date.parse(input.requestedAt) : Number.NaN;
  if (!Number.isFinite(start) || now > start + SIGNUP_REVIEW_MS) {
    return 'expired';
  }
  return 'pending';
}

export function accessMessage(access: AccountAccess) {
  if (access === 'pending') {
    return 'Sua solicitação ainda aguarda a decisão de um administrador.';
  }
  if (access === 'rejected') {
    return 'Sua solicitação de conta foi recusada.';
  }
  if (access === 'expired') {
    return 'O prazo de 7 dias terminou sem uma decisão. Envie uma nova solicitação.';
  }
  return '';
}
