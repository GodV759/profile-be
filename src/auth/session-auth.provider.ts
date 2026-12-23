import { Injectable } from '@nestjs/common';
import { AuthenticationRegistry, SessionCookieProvider, type SessionRecord } from '@nestjs/authentication';
import type { AdminUser } from './admin-user.js';
import { AdminsRepository } from './admins.repository.js';

/** Đọc cookie phiên và nạp admin trên mỗi request; admin đã bị xoá thì phiên kết thúc. */
@Injectable()
export class SessionAuth extends SessionCookieProvider<AdminUser> {
  constructor(
    private readonly admins: AdminsRepository,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerProvider(this);
  }

  protected validate(session: SessionRecord) {
    return this.admins.findById(session.userId);
  }
}
