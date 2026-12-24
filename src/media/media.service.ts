import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { detectContentType, InjectDisk, StorageDisk, StorageFileNotFoundError } from '@nestjs/storage';
import type { Env } from '../config/env.js';
import type { Locale } from '../common/locale.js';
import type { Media } from '../generated/prisma/client.js';
import { afterCursor, encodeCursor } from '../common/cursor.js';
import { validationFailed } from '../common/validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RevalidateService } from '../revalidate/revalidate.service.js';
import { MediaProcessor } from './media.processor.js';
import {
  type AdminMedia,
  type CreateUpload,
  MEDIA_TAG,
  type PublicMedia,
  type UpdateMedia,
} from './media.schemas.js';
import { storedVariants, toAdminMedia, toPublicMedia } from './media.views.js';
import { ORIGINALS, PUBLIC } from './storage.js';

/** Thời gian trình duyệt có để gửi file lên URL upload. */
const UPLOAD_EXPIRES = '15m';

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);
  private readonly maxBytes: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly processor: MediaProcessor,
    private readonly revalidator: RevalidateService,
    @InjectDisk(ORIGINALS) private readonly originals: StorageDisk,
    @InjectDisk(PUBLIC) private readonly publicDisk: StorageDisk,
    config: ConfigService<Env, true>,
  ) {
    this.maxBytes = config.get('MEDIA_MAX_BYTES', { infer: true });
  }

  /**
   * Bước 1 của upload: tạo bản ghi và URL có chữ ký để trình duyệt PUT ảnh gốc thẳng lên
   * kho (R2, hay Nest khi chạy local). URL chỉ nhận đúng loại và đúng số byte đã khai.
   */
  async createUpload(input: CreateUpload) {
    if (input.contentLength > this.maxBytes) {
      throw validationFailed({ contentLength: `Tối đa ${Math.floor(this.maxBytes / 1024 / 1024)} MB` });
    }
    const originalKey = `uploads/${randomUUID()}`;
    const media = await this.prisma.media.create({
      data: { originalKey, filename: input.filename, mime: input.contentType, bytes: input.contentLength },
    });
    const upload = await this.originals.signedUpload(originalKey, {
      contentType: input.contentType,
      contentLength: input.contentLength,
      expiresIn: UPLOAD_EXPIRES,
    });
    return {
      media: this.toAdmin(media),
      upload: { ...upload, expiresAt: upload.expiresAt.toISOString() },
    };
  }

  /**
   * Bước 2: trình duyệt báo đã gửi xong. Kiểm tra file thật sự có, đúng cỡ, và các byte đầu
   * đúng là loại ảnh đã khai (không tin Content-Type), rồi xếp hàng xử lý.
   */
  async complete(id: string): Promise<AdminMedia> {
    const media = await this.find(id);
    if (media.status !== 'uploading' || !media.originalKey) {
      throw new ConflictException('Ảnh này không còn chờ upload');
    }
    const key = media.originalKey;
    let size: number;
    try {
      size = (await this.originals.stat(key)).size;
    } catch (error) {
      if (error instanceof StorageFileNotFoundError) throw new ConflictException('Chưa nhận được file');
      throw error;
    }

    const head = await this.originals.get(key, { range: { start: 0, end: 63 } });
    const chunks: Buffer[] = [];
    for await (const chunk of head.body) chunks.push(chunk as Buffer);
    const detected = detectContentType(Buffer.concat(chunks));
    if (size !== media.bytes || detected !== media.mime) {
      await this.prisma.media.delete({ where: { id } });
      await this.originals.delete(key);
      throw new BadRequestException(
        detected === media.mime ? 'Kích thước file không khớp' : 'Nội dung file không phải loại ảnh đã khai',
      );
    }

    const { count } = await this.prisma.media.updateMany({
      where: { id, status: 'uploading' },
      data: { status: 'processing', processingStartedAt: new Date() },
    });
    if (count === 0) throw new ConflictException('Ảnh này không còn chờ upload');
    this.processor.enqueue(id);
    return this.toAdmin(await this.find(id));
  }

  /** Mới nhất trước. Con trỏ vẫn đúng khi ảnh cuối trang trước đã bị xoá (xem `common/cursor.ts`). */
  async list(cursor: string | undefined, limit: number) {
    const rows = await this.prisma.media.findMany({
      where: afterCursor('createdAt', cursor),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((m) => this.toAdmin(m)),
      nextCursor: rows.length > limit && last ? encodeCursor(last.createdAt, last.id) : null,
    };
  }

  async get(id: string): Promise<AdminMedia> {
    return this.toAdmin(await this.find(id));
  }

  /** Sửa alt. Trang đang dùng ảnh được báo cập nhật qua tag `media`. */
  async update(id: string, input: UpdateMedia): Promise<AdminMedia> {
    const media = await this.find(id);
    const alt = { ...(media.alt as Record<string, string> | null), ...input.alt };
    const updated = await this.prisma.media.update({ where: { id }, data: { alt } });
    await this.revalidator.revalidate([MEDIA_TAG]);
    return this.toAdmin(updated);
  }

  /** Xử lý lại ảnh lỗi (ảnh gốc vẫn còn). */
  async retry(id: string): Promise<AdminMedia> {
    const media = await this.find(id);
    if (media.status !== 'failed' || !media.originalKey) throw new ConflictException('Chỉ xử lý lại được ảnh bị lỗi');
    await this.prisma.media.update({
      where: { id },
      data: { status: 'processing', error: null, processingStartedAt: new Date() },
    });
    this.processor.enqueue(id);
    return this.toAdmin(await this.find(id));
  }

  /** Không xoá ảnh mà nội dung (nháp hoặc đã đăng) còn dùng. */
  async remove(id: string): Promise<void> {
    const media = await this.find(id);
    const usedBy = await this.usedBy(id);
    if (usedBy.length) {
      throw new ConflictException(`Ảnh đang được dùng ở: ${usedBy.join(', ')}`);
    }
    await this.prisma.media.delete({ where: { id } });
    const keys = storedVariants(media).map((v) => v.key);
    try {
      if (keys.length) await this.publicDisk.delete(keys);
      if (media.originalKey) await this.originals.delete(media.originalKey);
    } catch (error) {
      // Bản ghi đã xoá: file sót lại không còn ai trỏ tới, chỉ tốn chỗ.
      this.logger.warn(`Không xoá hết file của ảnh ${id}: ${String(error)}`);
    }
    await this.revalidator.revalidate([MEDIA_TAG]);
  }

  /** Những ảnh `ids` đã sẵn sàng, dạng cho trang công khai. */
  async publicViews(ids: readonly string[], locale: Locale): Promise<Record<string, PublicMedia>> {
    if (!ids.length) return {};
    const rows = await this.prisma.media.findMany({ where: { id: { in: [...ids] }, status: 'ready' } });
    return Object.fromEntries(rows.map((m) => [m.id, this.toPublic(m, locale)]));
  }

  /** Những ảnh `ids` (mọi trạng thái), dạng cho trang admin, theo id. */
  async adminViews(ids: readonly string[]): Promise<Record<string, AdminMedia>> {
    if (!ids.length) return {};
    const rows = await this.prisma.media.findMany({ where: { id: { in: [...ids] } } });
    return Object.fromEntries(rows.map((m) => [m.id, this.toAdmin(m)]));
  }

  /** Trong `ids`, những id không phải ảnh đã sẵn sàng. */
  async missing(ids: readonly string[]): Promise<string[]> {
    if (!ids.length) return [];
    const rows = await this.prisma.media.findMany({
      where: { id: { in: [...ids] }, status: 'ready' },
      select: { id: true },
    });
    const found = new Set(rows.map((r) => r.id));
    return ids.filter((id) => !found.has(id));
  }

  /**
   * Nơi đang dùng ảnh: nội dung (`key/locale`, bảng nhỏ nên đọc hết rồi tìm), bài ảnh
   * (`photos/<id>`) và bài blog (`blog/<slug>`); với hai loại sau, khoá ngoại cũng chặn xoá.
   */
  private async usedBy(id: string): Promise<string[]> {
    const [rows, items, posts] = await Promise.all([
      this.prisma.siteContent.findMany({ select: { key: true, locale: true, draft: true, published: true } }),
      this.prisma.photoItem.findMany({ where: { mediaId: id }, select: { postId: true }, distinct: ['postId'] }),
      this.prisma.postMedia.findMany({ where: { mediaId: id }, select: { post: { select: { slug: true } } } }),
    ]);
    const needle = JSON.stringify(id);
    return [
      ...rows
        .filter((r) => JSON.stringify(r.draft).includes(needle) || JSON.stringify(r.published ?? null).includes(needle))
        .map((r) => `${r.key}/${r.locale}`),
      ...items.map((i) => `photos/${i.postId}`),
      ...posts.map((p) => `blog/${p.post.slug}`),
    ];
  }

  private async find(id: string): Promise<Media> {
    const media = await this.prisma.media.findUnique({ where: { id } });
    if (!media) throw new NotFoundException('Không có ảnh này');
    return media;
  }

  /**
   * Một ảnh dạng cho trang admin, từ bản ghi module khác đã đọc kèm (vd. `include: { media: true }`).
   * Không truy vấn gì; URL các cỡ ảnh do media dựng.
   */
  toAdmin(media: Media): AdminMedia {
    return toAdminMedia(this.publicDisk, media);
  }

  /** Như `toAdmin`, dạng cho trang công khai: alt ở `locale`, không có thì ngôn ngữ còn lại. */
  toPublic(media: Media, locale: Locale): PublicMedia {
    return toPublicMedia(this.publicDisk, media, locale);
  }
}
