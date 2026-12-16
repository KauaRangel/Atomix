import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { RequestUser } from './request-user.js';

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): RequestUser => {
    const request = context.switchToHttp().getRequest<{ user?: RequestUser }>();
    if (!request.user) {
      throw new Error('Usuário autenticado ausente.');
    }
    return request.user;
  },
);
