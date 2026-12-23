import { BadRequestException, Injectable, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { validationErrors } from '../common/validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { MediaService } from '../media/media.service.js';
import type { PublicMedia } from '../media/media.schemas.js';
import { RevalidateService } from '../revalidate/revalidate.service.js';
import {
  CONTENT,
  type ContentKey,
  type ContentOf,
  contentTag,
  isContentKey,
  LOCALES,
  type Locale,
  localesOf,
  mediaRefs,
  SHARED,
} from './content.schemas.js';

export type PublishedContent<K extends ContentKey> = {
  locale: string;
  /** true khi chưa có bản ở ngôn ngữ được hỏi và đây là bản ở ngôn ngữ còn lại. */
  fallback: boolean;
  publishedAt: string;
  content: ContentOf<K>;
  /** Các ảnh mà `content` trỏ tới (trường `...MediaId`), theo id. Ảnh đã bị xoá thì không có. */
  media: Record<string, PublicMedia>;
};

export type ContentEntry = {
  draft: unknown;
  published: unknown;
  updatedAt: string;
  publishedAt: string | null;
};

type Row = { locale: string; draft: Prisma.JsonValue; published: Prisma.JsonValue; updatedAt: Date; publishedAt: Date | null };

@Injectable()
export class ContentService {
  private readonly logger = new Logger(ContentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly revalidator: RevalidateService,
    private readonly media: MediaService,
  ) {}

  /** Bản đã đăng, ở `locale` nếu có, không thì ở ngôn ngữ còn lại. */
  async published<K extends ContentKey>(key: K, locale: Locale): Promise<PublishedContent<K>> {
    return this.read(key, locale, 'published');
  }

  /** Bản nháp, cho chế độ xem trước của Next. */
  async preview(key: string, locale: Locale): Promise<PublishedContent<ContentKey>> {
    return this.read(this.keyOrNotFound(key), locale, 'draft');
  }

  /** Mọi locale của một key, cho form admin. Locale chưa có dòng nào là null. */
  async forAdmin(key: string) {
    const k = this.keyOrNotFound(key);
    const rows = await this.prisma.siteContent.findMany({ where: { key: k } });
    const entries: Record<string, ContentEntry | null> = {};
    for (const locale of localesOf(k)) {
      const row = rows.find((r) => r.locale === locale);
      entries[locale] = row ? toEntry(row) : null;
    }
    return { key: k, localized: CONTENT[k].localized, locales: [...localesOf(k)], entries };
  }

  /** Lưu bản nháp sau khi kiểm tra bằng schema của key. Trang công khai chưa đổi. */
  async saveDraft(key: string, locale: string, body: unknown): Promise<ContentEntry> {
    const k = this.keyOrNotFound(key);
    if (!localesOf(k).includes(locale)) throw new NotFoundException(`"${k}" không có locale "${locale}"`);
    const parsed = CONTENT[k].schema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        statusCode: 400,
        message: 'Validation failed',
        errors: validationErrors(parsed.error.issues),
      });
    }
    const missing = new Set(await this.media.missing(mediaRefs(parsed.data).map((r) => r.id)));
    if (missing.size) {
      const errors = Object.fromEntries(
        mediaRefs(parsed.data)
          .filter((r) => missing.has(r.id))
          .map((r) => [r.path, 'Ảnh không có hoặc chưa xử lý xong']),
      );
      throw new BadRequestException({ statusCode: 400, message: 'Validation failed', errors });
    }
    const draft = parsed.data as Prisma.InputJsonValue;
    const row = await this.prisma.siteContent.upsert({
      where: { key_locale: { key: k, locale } },
      create: { key: k, locale, draft },
      update: { draft },
    });
    return toEntry(row);
  }

  /**
   * Đăng mọi locale của key: chép bản nháp sang bản công khai trong một
   * transaction, rồi (sau khi đã ghi xong) báo Next cập nhật trang.
   */
  async publish(key: string): Promise<{ publishedAt: string; revalidated: boolean }> {
    const k = this.keyOrNotFound(key);
    const publishedAt = new Date();
    const count = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.siteContent.findMany({ where: { key: k }, select: { locale: true, draft: true } });
      for (const row of rows) {
        await tx.siteContent.update({
          where: { key_locale: { key: k, locale: row.locale } },
          data: { published: row.draft as Prisma.InputJsonValue, publishedAt },
        });
      }
      return rows.length;
    });
    if (count === 0) throw new NotFoundException(`"${k}" chưa có bản nháp nào`);
    const revalidated = await this.revalidator.revalidate([contentTag(k)]);
    return { publishedAt: publishedAt.toISOString(), revalidated };
  }

  async revalidate(key: string): Promise<{ revalidated: boolean }> {
    const k = this.keyOrNotFound(key);
    return { revalidated: await this.revalidator.revalidate([contentTag(k)]) };
  }

  private async read<K extends ContentKey>(key: K, locale: Locale, column: 'draft' | 'published') {
    const order = CONTENT[key].localized ? [locale, ...LOCALES.filter((l) => l !== locale)] : [SHARED];
    const rows = await this.prisma.siteContent.findMany({ where: { key } });
    for (const wanted of order) {
      const row = rows.find((r) => r.locale === wanted);
      const value = row?.[column];
      if (!row || value === null || value === undefined) continue;
      // Cột JSON không có kiểu: luôn kiểm tra lại, phòng khi schema đã đổi sau lần lưu.
      const parsed = CONTENT[key].schema.safeParse(value);
      if (!parsed.success) {
        this.logger.error(`Nội dung "${key}/${wanted}" (${column}) không khớp schema: ${parsed.error.message}`);
        throw new InternalServerErrorException();
      }
      const ids = [...new Set(mediaRefs(parsed.data).map((r) => r.id))];
      return {
        locale: wanted,
        fallback: CONTENT[key].localized && wanted !== locale,
        publishedAt: (row.publishedAt ?? row.updatedAt).toISOString(),
        content: parsed.data as ContentOf<K>,
        media: await this.media.publicViews(ids, locale),
      };
    }
    throw new NotFoundException(`"${key}" chưa được đăng`);
  }

  private keyOrNotFound(key: string): ContentKey {
    if (!isContentKey(key)) throw new NotFoundException(`Không có nội dung "${key}"`);
    return key;
  }
}

function toEntry(row: Row): ContentEntry {
  return {
    draft: row.draft,
    published: row.published,
    updatedAt: row.updatedAt.toISOString(),
    publishedAt: row.publishedAt?.toISOString() ?? null,
  };
}
