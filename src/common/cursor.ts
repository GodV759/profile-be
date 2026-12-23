import { BadRequestException } from '@nestjs/common';

/** Con trỏ phân trang: thời điểm và id của dòng cuối trang trước, mã hoá base64url. */
export function encodeCursor(at: Date, id: string): string {
  return Buffer.from(`${at.toISOString()}|${id}`).toString('base64url');
}

export function decodeCursor(cursor: string): { at: Date; id: string } {
  const [iso, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  const at = new Date(iso ?? '');
  if (!id || Number.isNaN(at.getTime())) {
    throw new BadRequestException({ statusCode: 400, message: 'Validation failed', errors: { cursor: 'Không hợp lệ' } });
  }
  return { at, id };
}

/**
 * Điều kiện "sau con trỏ" cho thứ tự (`field` giảm dần, `id` giảm dần). Không dùng `cursor`
 * của Prisma: dòng ở con trỏ có thể đã bị gỡ hay xoá.
 */
export function afterCursor<F extends string>(field: F, cursor: string | undefined) {
  if (!cursor) return {};
  const { at, id } = decodeCursor(cursor);
  return { OR: [{ [field]: { lt: at } }, { [field]: at, id: { lt: id } }] };
}
