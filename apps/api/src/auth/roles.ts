export type ServerRole = 'admin' | 'user';

export function accountRole(role: string | null | undefined): ServerRole {
  return role === 'admin' ? 'admin' : 'user';
}

export function roleChangeError(input: {
  actorId: string;
  targetId: string;
  nextRole: ServerRole;
  adminIds: string[];
}) {
  if (input.nextRole === 'user' && input.actorId === input.targetId) {
    return 'Você não pode remover o seu próprio cargo de administrador.';
  }
  const remaining = input.adminIds.filter((id) => id !== input.targetId);
  if (input.nextRole === 'user' && input.adminIds.includes(input.targetId) && remaining.length === 0) {
    return 'O servidor precisa manter pelo menos um administrador.';
  }
  return null;
}

export function accountDeleteError(input: {
  actorId: string;
  targetId: string;
  adminIds: string[];
}) {
  if (input.actorId === input.targetId) {
    return 'Você não pode excluir a sua própria conta.';
  }
  if (input.adminIds.includes(input.targetId) && input.adminIds.length === 1) {
    return 'O servidor precisa manter pelo menos um administrador.';
  }
  return null;
}
