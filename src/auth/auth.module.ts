import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AdminsRepository } from './admins.repository.js';
import { AuthController } from './auth.controller.js';
import { CredentialsService } from './credentials.service.js';
import { PrismaSessionStore } from './prisma-session.store.js';
import { SessionAuth } from './session-auth.provider.js';

/**
 * Đăng nhập admin bằng session cookie. `AuthenticationModule` (guard toàn cục,
 * SignInService, PasswordHasher) được đăng ký trong AppModule.
 */
@Module({
  imports: [PrismaModule],
  controllers: [AuthController],
  providers: [AdminsRepository, CredentialsService, PrismaSessionStore, SessionAuth],
})
export class AuthModule {}
