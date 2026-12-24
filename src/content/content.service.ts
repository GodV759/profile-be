import { Injectable, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { fallbackOrder } from '../common/locale.js';
import { validationErrors, validationFailed } from '../common/validation.js';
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
  type Locale,
  localesOf,
  mediaRefs,
  SHARED,
} from './content.schemas.js';

export type PublishedContent<K extends ContentKey> = {
  locale: string;
  /** true khi chưa có bản ở ngôn ngữ được hỏi và đây là bản ở ngôn ngữ còn lại. */
  fallback: boolean;
  /** Lần lưu gần nhất. */
  updatedAt: string;
  content: ContentOf<K>;
  /** Các ảnh mà `content` trỏ tới (trường `...MediaId`), theo id. Ảnh đã bị xoá thì không có. */
  media: Record<string, PublicMedia>;
};

export type ContentEntry = { content: unknown; updatedAt: string };

type Row = { locale: string; content: Prisma.JsonValue; updatedAt: Date };

@Injectable()
export class ContentService {
  private readonly logger = new Logger(ContentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly revalidator: RevalidateService,
    private readonly media: MediaService,
  ) {}

  /** Nội dung của key ở `locale` nếu có, không thì ở ngôn ngữ còn lại. */
  async published<K extends ContentKey>(key: K, locale: Locale): Promise<PublishedContent<K>> {
    const order = CONTENT[key].localized ? fallbackOrder(locale) : [SHARED];
    const rows = await this.prisma.siteContent.findMany({ where: { key } });
    for (const wanted of order) {
      const row = rows.find((r) => r.locale === wanted);
      if (!row) continue;
      // Cột JSON không có kiểu: luôn kiểm tra lại, phòng khi schema đã đổi sau lần lưu.
      const parsed = CONTENT[key].schema.safeParse(row.content);
      if (!parsed.success) {
        this.logger.error(`Nội dung "${key}/${wanted}" không khớp schema: ${parsed.error.message}`);
        throw new InternalServerErrorException();
      }
      const ids = [...new Set(mediaRefs(parsed.data).map((r) => r.id))];
      return {
        locale: wanted,
        fallback: CONTENT[key].localized && wanted !== locale,
        updatedAt: row.updatedAt.toISOString(),
        content: parsed.data as ContentOf<K>,
        media: await this.media.publicViews(ids, locale),
      };
    }
    throw new NotFoundException(`"${key}" chưa có nội dung`);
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

  /**
   * Lưu nội dung sau khi kiểm tra bằng schema của key, rồi (sau khi đã ghi xong) báo Next
   * cập nhật trang. Không có bản nháp: lưu là lên trang.
   */
  async save(key: string, locale: string, body: unknown): Promise<ContentEntry & { revalidated: boolean }> {
    const k = this.keyOrNotFound(key);
    if (!localesOf(k).includes(locale)) throw new NotFoundException(`"${k}" không có locale "${locale}"`);
    const parsed = CONTENT[k].schema.safeParse(body);
    if (!parsed.success) {
      throw validationFailed(validationErrors(parsed.error.issues));
    }
    const missing = new Set(await this.media.missing(mediaRefs(parsed.data).map((r) => r.id)));
    if (missing.size) {
      const errors = Object.fromEntries(
        mediaRefs(parsed.data)
          .filter((r) => missing.has(r.id))
          .map((r) => [r.path, 'Ảnh không có hoặc chưa xử lý xong']),
      );
      throw validationFailed(errors);
    }
    const content = parsed.data as Prisma.InputJsonValue;
    const row = await this.prisma.siteContent.upsert({
      where: { key_locale: { key: k, locale } },
      create: { key: k, locale, content },
      update: { content },
    });
    const revalidated = await this.revalidator.revalidate([contentTag(k)]);
    return { ...toEntry(row), revalidated };
  }

  /** Báo Next cập nhật lại trang, khi lần lưu trước chưa báo được. */
  async revalidate(key: string): Promise<{ revalidated: boolean }> {
    const k = this.keyOrNotFound(key);
    return { revalidated: await this.revalidator.revalidate([contentTag(k)]) };
  }

  private keyOrNotFound(key: string): ContentKey {
    if (!isContentKey(key)) throw new NotFoundException(`Không có nội dung "${key}"`);
    return key;
  }
}

function toEntry(row: Row): ContentEntry {
  return { content: row.content, updatedAt: row.updatedAt.toISOString() };
}
