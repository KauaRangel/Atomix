import { Module, forwardRef } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ExperienceModule } from '../experience/experience.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AdminGuard } from './admin.guard.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { AuthStoreService } from './auth-store.service.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { RequestContextInterceptor } from './request-context.interceptor.js';

@Module({
  imports: [PrismaModule, forwardRef(() => ExperienceModule)],
  controllers: [AuthController],
  providers: [
    AuthStoreService,
    AuthService,
    AdminGuard,
    JwtAuthGuard,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_INTERCEPTOR, useClass: RequestContextInterceptor },
  ],
  exports: [AuthService, AuthStoreService, AdminGuard],
})
export class AuthModule {}
