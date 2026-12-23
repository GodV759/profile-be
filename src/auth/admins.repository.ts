import { ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { isUniqueViolation } from '../prisma/prisma-errors.js';
import type { AdminUser } from './admin-user.js';

const publicFields = { id: true, email: true } as const;

/** Truy vấn bảng `admins`. Password hash chỉ đi ra khỏi đây qua `findCredentials()`. */
@Injectable()
export class AdminsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string): Promise<AdminUser | null> {
    return this.prisma.admin.findUnique({ where: { id }, select: publicFields });
  }

  async findCredentials(email: string): Promise<{ admin: AdminUser; passwordHash: string } | null> {
    const row = await this.prisma.admin.findUnique({
      where: { email: email.toLowerCase() },
      select: { ...publicFields, passwordHash: true },
    });
    if (!row) return null;
    const { passwordHash, ...admin } = row;
    return { admin, passwordHash };
  }

  async create(email: string, passwordHash: string): Promise<AdminUser> {
    try {
      return await this.prisma.admin.create({
        data: { email: email.toLowerCase(), passwordHash },
        select: publicFields,
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException('Email đã tồn tại');
      throw error;
    }
  }

  /** `null` khi không có admin với email này. */
  async updatePasswordHashByEmail(email: string, passwordHash: string): Promise<AdminUser | null> {
    const { count } = await this.prisma.admin.updateMany({
      where: { email: email.toLowerCase() },
      data: { passwordHash },
    });
    return count === 0 ? null : this.prisma.admin.findUnique({ where: { email: email.toLowerCase() }, select: publicFields });
  }

  async updatePasswordHash(id: string, passwordHash: string): Promise<void> {
    await this.prisma.admin.updateMany({ where: { id }, data: { passwordHash } });
  }
}
