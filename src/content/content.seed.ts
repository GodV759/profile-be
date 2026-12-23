import type { PrismaClient } from '../generated/prisma/client.js';
import { CONTENT, type ContentKey } from './content.schemas.js';
import { SEED } from './content.seed-data.js';

/**
 * Tạo nội dung ban đầu (đã đăng) cho key và locale chưa có. Không ghi đè gì:
 * chạy lại bao nhiêu lần cũng được, kể cả sau khi admin đã sửa.
 * Trả về số dòng vừa tạo.
 */
export async function seedContent(prisma: Pick<PrismaClient, 'siteContent'>): Promise<number> {
  const now = new Date();
  const data = Object.entries(SEED).flatMap(([key, byLocale]) =>
    Object.entries(byLocale).map(([locale, value]) => {
      // Dữ liệu seed cũng phải qua schema, như mọi lần ghi khác.
      const content = CONTENT[key as ContentKey].schema.parse(value);
      return { key, locale, draft: content, published: content, publishedAt: now };
    }),
  );
  const { count } = await prisma.siteContent.createMany({ data, skipDuplicates: true });
  return count;
}
