import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { AuthService } from './auth.service.js';
import type { RequestUser } from './request-user.js';

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<{ user?: RequestUser }>();
    const accountId = request.user?.accountId;
    if (!accountId) {
      throw new ForbiddenException({
        status: 'error',
        message: 'É preciso estar autenticado.',
      });
    }
    await this.auth.requireAdmin(accountId);
    return true;
  }
}
