import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { AuthStoreService } from './auth-store.service.js';
import { IS_PUBLIC_KEY } from './public.decorator.js';
import type { RequestUser } from './request-user.js';
import { notePresence } from './presence.js';
import { verifySession } from './session-token.js';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly config: ConfigService,
    private readonly accounts: AuthStoreService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      this.attachIfPresent(context);
      return true;
    }

    const user = this.attachIfPresent(context);
    if (!user) {
      throw new UnauthorizedException({
        status: 'error',
        message: 'Entre na sua conta para continuar.',
      });
    }
    await this.assertPin(context, user);
    return true;
  }

  private async assertPin(context: ExecutionContext, user: RequestUser) {
    if (!user.profileId) {
      return;
    }
    const request = context.switchToHttp().getRequest<{ originalUrl?: string; url?: string }>();
    const url = request.originalUrl || request.url || '';
    if (url.includes('/auth/')) {
      return;
    }
    const account = await this.accounts.findById(user.accountId);
    const profile = account?.profiles.find((item) => item.id === user.profileId);
    if (profile?.pinEnabled && user.pinStamp !== profile.pinStamp) {
      throw new UnauthorizedException({
        status: 'error',
        code: 'pin_required',
        message: 'Informe o PIN deste perfil.',
      });
    }
  }

  private attachIfPresent(context: ExecutionContext): RequestUser | null {
    const request = context.switchToHttp().getRequest<{
      headers: Record<string, string | string[] | undefined>;
      query: Record<string, string | string[] | undefined>;
      user?: RequestUser;
    }>();
    const raw = this.readToken(request.headers.authorization, request.query.token);
    if (!raw) {
      return null;
    }
    const payload = verifySession(raw, this.secret());
    if (!payload) {
      return null;
    }
    const user: RequestUser = {
      accountId: payload.sub,
      email: payload.email,
      profileId: payload.profileId,
      pinStamp: payload.pinStamp,
    };
    request.user = user;
    notePresence(user.accountId);
    return user;
  }

  private readToken(
    authorization: string | string[] | undefined,
    queryToken: string | string[] | undefined,
  ) {
    const header = Array.isArray(authorization) ? authorization[0] : authorization;
    if (header?.startsWith('Bearer ')) {
      return header.slice(7).trim();
    }
    const query = Array.isArray(queryToken) ? queryToken[0] : queryToken;
    return query?.trim() || '';
  }

  private secret() {
    return (
      this.config.get<string>('JWT_SECRET')?.trim() ||
      this.config.get<string>('ATOMIX_JWT_SECRET')?.trim() ||
      'atomix-dev-jwt-secret'
    );
  }
}
