/**
 * Tạo admin, hoặc đặt lại mật khẩu nếu email đã có.
 *
 *   pnpm admin:create you@example.com            (hỏi mật khẩu)
 *   ADMIN_PASSWORD=... pnpm admin:create you@example.com
 *   trên VPS: docker compose run --rm -e ADMIN_PASSWORD api node dist/auth/create-admin.js you@example.com
 *
 * Đặt lại mật khẩu cũng đăng xuất admin khỏi mọi phiên.
 */
import { createInterface } from 'node:readline/promises';
import { NestFactory } from '@nestjs/core';
import { PasswordHasher, SessionService } from '@nestjs/authentication';
import { z } from 'zod';
import { AppModule } from '../app.module.js';
import { AdminsRepository } from './admins.repository.js';
import { newPasswordSchema } from './auth.schemas.js';

const email = z.email().safeParse(process.argv[2]?.trim().toLowerCase());
if (!email.success) {
  console.error('Cách dùng: admin:create <email>');
  process.exit(1);
}

let password = process.env.ADMIN_PASSWORD;
if (!password) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  password = await rl.question('Mật khẩu (ít nhất 12 ký tự): ');
  rl.close();
}
const parsed = newPasswordSchema.safeParse(password);
if (!parsed.success) {
  console.error(parsed.error.issues[0]?.message);
  process.exit(1);
}

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
try {
  const admins = app.get(AdminsRepository);
  const hash = await app.get(PasswordHasher).hash(parsed.data);
  const updated = await admins.updatePasswordHashByEmail(email.data, hash);
  if (updated) {
    await app.get(SessionService).revokeAll(updated.id);
    console.log(`Đã đặt lại mật khẩu cho ${updated.email} và đăng xuất mọi phiên.`);
  } else {
    const created = await admins.create(email.data, hash);
    console.log(`Đã tạo admin ${created.email}.`);
  }
} finally {
  await app.close();
}
