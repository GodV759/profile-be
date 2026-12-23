import { Prisma } from '../generated/prisma/client.js';

/** Vi phạm ràng buộc unique (vd. slug, email trùng): trả 409. */
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/** `update`/`delete` không tìm thấy bản ghi: trả 404. */
export function isRecordNotFound(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025';
}
