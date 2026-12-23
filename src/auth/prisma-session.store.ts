import { Injectable } from '@nestjs/common';
import { AuthenticationStorage, type SessionRecord, type SessionStore } from '@nestjs/authentication';
import type { AuthSession } from '../generated/prisma/client.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Lưu phiên đăng nhập trong Postgres. Quy tắc của từng hàm nằm ở interface
 * `SessionStore`; `test/prisma-session.store.e2e-spec.ts` chạy bộ test hợp đồng
 * của `@nestjs/authentication` trên store này.
 */
@Injectable()
export class PrismaSessionStore implements SessionStore {
  constructor(
    private readonly prisma: PrismaService,
    storage: AuthenticationStorage,
  ) {
    storage.registerSource({ sessions: this });
  }

  async getSession(id: string): Promise<SessionRecord | undefined> {
    const row = await this.prisma.authSession.findUnique({ where: { id } });
    return row ? toRecord(row) : undefined;
  }

  async createSession(record: SessionRecord): Promise<void> {
    // Dọn phiên hết hạn để bảng không phình ra. Mốc thời gian lấy từ đồng hồ của SessionService.
    await this.prisma.authSession.deleteMany({ where: { expiresAt: { lt: record.createdAt } } });
    await this.prisma.authSession.create({
      data: {
        id: record.id,
        userId: record.userId,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt,
        lastActiveAt: record.lastActiveAt,
        mfa: record.mfa ?? null,
        metadata: (record.metadata as Prisma.InputJsonValue | undefined) ?? Prisma.DbNull,
      },
    });
  }

  async touchSession(id: string, lastActiveAt: Date): Promise<void> {
    // Một câu lệnh có điều kiện: không hồi sinh phiên đã bị xoá, chỉ tiến về phía trước.
    await this.prisma.authSession.updateMany({
      where: { id, lastActiveAt: { lt: lastActiveAt } },
      data: { lastActiveAt },
    });
  }

  async deleteSession(id: string): Promise<boolean> {
    const { count } = await this.prisma.authSession.deleteMany({ where: { id } });
    return count > 0;
  }

  async listUserSessions(userId: string): Promise<SessionRecord[]> {
    const rows = await this.prisma.authSession.findMany({ where: { userId } });
    return rows.map(toRecord);
  }

  async deleteUserSessions(userId: string): Promise<void> {
    await this.prisma.authSession.deleteMany({ where: { userId } });
  }
}

/** Trường tuỳ chọn trả về `undefined`, không phải `null`, theo hợp đồng của SessionStore. */
function toRecord(row: AuthSession): SessionRecord {
  const record: SessionRecord = {
    id: row.id,
    userId: row.userId,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    lastActiveAt: row.lastActiveAt,
  };
  if (row.mfa === 'pending' || row.mfa === 'verified') record.mfa = row.mfa;
  if (row.metadata !== null && typeof row.metadata === 'object' && !Array.isArray(row.metadata)) {
    record.metadata = row.metadata as Record<string, unknown>;
  }
  return record;
}
