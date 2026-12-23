import { Injectable } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import type { AdminUser } from './admin-user.js';
import { AdminsRepository } from './admins.repository.js';

@Injectable()
export class CredentialsService {
  constructor(
    private readonly admins: AdminsRepository,
    private readonly passwordHasher: PasswordHasher,
  ) {}

  /**
   * Admin, hoặc `null` khi sai email hay sai mật khẩu.
   * Luôn chạy `verify()` kể cả khi không có email này (hàm sẽ kiểm tra một hash giả),
   * để thời gian trả lời không tiết lộ email nào có tài khoản.
   */
  async verify(email: string, password: string): Promise<AdminUser | null> {
    const found = await this.admins.findCredentials(email);
    const valid = await this.passwordHasher.verify(password, found?.passwordHash);
    if (!valid || !found) return null;
    if (this.passwordHasher.needsRehash(found.passwordHash)) {
      await this.admins.updatePasswordHash(found.admin.id, await this.passwordHasher.hash(password));
    }
    return found.admin;
  }
}
