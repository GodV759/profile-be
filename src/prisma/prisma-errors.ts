import { Prisma } from '../generated/prisma/client.js';

/** Vi phạm ràng buộc unique (vd. slug, email trùng): trả 409. */
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/** Khoá ngoại trỏ tới bản ghi không còn (vd. ảnh vừa bị xoá): trả 400. */
export function isForeignKeyViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003';
}

/** `update`/`delete` không tìm thấy bản ghi: trả 404. */
export function isRecordNotFound(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025';
}
