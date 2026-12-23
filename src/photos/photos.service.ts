import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDisk, StorageDisk } from '@nestjs/storage';
import type { Locale } from '../content/content.schemas.js';
import { Prisma, type Media, type PhotoPost } from '../generated/prisma/client.js';
import { MediaService } from '../media/media.service.js';
import { toAdminMedia, toPublicMedia } from '../media/media.views.js';
import { PUBLIC } from '../media/storage.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RevalidateService } from '../revalidate/revalidate.service.js';
import { type AdminPhoto, PHOTOS_TAG, photoTag, type PublicListQuery, type SavePhoto } from './photos.schemas.js';

type PostWithItems = PhotoPost & { items: { position: number; media: Media }[] };

const WITH_ITEMS = { items: { orderBy: { position: 'asc' }, include: { media: true } } } as const;

/** Con trỏ phân trang: thời điểm và id của bài cuối trang trước. */
function encodeCursor(at: Date, id: string): string {
  return Buffer.from(`${at.toISOString()}|${id}`).toString('base64url');
}

function decodeCursor(cursor: string): { at: Date; id: string } {
  const [iso, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  const at = new Date(iso ?? '');
  if (!id || Number.isNaN(at.getTime())) {
    throw new BadRequestException({ statusCode: 400, message: 'Validation failed', errors: { cursor: 'Không hợp lệ' } });
  }
  return { at, id };
}

/** Bài sau con trỏ, theo thứ tự (`field` giảm dần, `id` giảm dần). */
function after(field: 'publishedAt' | 'createdAt', cursor: string | undefined): Prisma.PhotoPostWhereInput {
  if (!cursor) return {};
  const { at, id } = decodeCursor(cursor);
  return { OR: [{ [field]: { lt: at } }, { [field]: at, id: { lt: id } }] };
}

function captionOf(post: PhotoPost): { en: string; vi: string } {
  const c = (post.caption ?? {}) as Record<string, unknown>;
  return { en: typeof c.en === 'string' ? c.en : '', vi: typeof c.vi === 'string' ? c.vi : '' };
}

const dateOnly = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

@Injectable()
export class PhotosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly revalidator: RevalidateService,
    @InjectDisk(PUBLIC) private readonly disk: StorageDisk,
  ) {}

  // ---- Trang công khai ----

  async publicPage({ locale, cursor, limit }: PublicListQuery) {
    const where: Prisma.PhotoPostWhereInput = { status: 'published', items: { some: {} } };
    const [rows, total] = await Promise.all([
      this.prisma.photoPost.findMany({
        where: { ...where, ...after('publishedAt', cursor) },
        orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        include: {
          items: { orderBy: { position: 'asc' }, take: 1, include: { media: true } },
          _count: { select: { items: true } },
        },
      }),
      this.prisma.photoPost.count({ where }),
    ]);
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((post) => ({
        ...this.publicFields(post, locale),
        count: post._count.items,
        cover: toPublicMedia(this.disk, post.items[0].media, locale),
      })),
      nextCursor: rows.length > limit && last ? encodeCursor(last.publishedAt!, last.id) : null,
      total,
    };
  }

  async publicPost(id: string, locale: Locale) {
    const post = await this.prisma.photoPost.findFirst({
      where: { id, status: 'published', items: { some: {} } },
      include: WITH_ITEMS,
    });
    if (!post) throw new NotFoundException('Không có bài này');
    return { ...this.publicFields(post, locale), items: post.items.map((i) => toPublicMedia(this.disk, i.media, locale)) };
  }

  private publicFields(post: PhotoPost, locale: Locale) {
    const caption = captionOf(post);
    return {
      id: post.id,
      caption: caption[locale] || caption[locale === 'en' ? 'vi' : 'en'],
      location: post.location ?? '',
      takenAt: dateOnly(post.takenAt),
      publishedAt: post.publishedAt!.toISOString(),
    };
  }

  // ---- Admin ----

  async adminPage(cursor: string | undefined, limit: number) {
    const rows = await this.prisma.photoPost.findMany({
      where: after('createdAt', cursor),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: WITH_ITEMS,
    });
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((p) => this.admin(p)),
      nextCursor: rows.length > limit && last ? encodeCursor(last.createdAt, last.id) : null,
    };
  }

  async get(id: string): Promise<AdminPhoto> {
    return this.admin(await this.find(id));
  }

  /** Bài nháp mới, chưa có ảnh nào bắt buộc. */
  async create(input: SavePhoto): Promise<AdminPhoto> {
    await this.checkMedia(input.mediaIds);
    const post = await this.write(undefined, input);
    return this.admin(post);
  }

  /** Ghi đè toàn bộ bài. Bài đã đăng thì trang công khai đổi ngay. */
  async update(id: string, input: SavePhoto): Promise<AdminPhoto> {
    const current = await this.find(id);
    if (current.status === 'published' && input.mediaIds.length === 0) {
      throw validation({ mediaIds: 'Bài đã đăng cần ít nhất một ảnh' });
    }
    await this.checkMedia(input.mediaIds);
    const post = await this.write(id, input);
    if (post.status === 'published') await this.revalidator.revalidate([PHOTOS_TAG, photoTag(id)]);
    return this.admin(post);
  }

  async publish(id: string): Promise<AdminPhoto & { revalidated: boolean }> {
    const current = await this.find(id);
    if (current.items.length === 0) throw validation({ mediaIds: 'Cần ít nhất một ảnh để đăng' });
    const post = await this.prisma.photoPost.update({
      where: { id },
      data: { status: 'published', publishedAt: current.publishedAt ?? new Date() },
      include: WITH_ITEMS,
    });
    const revalidated = await this.revalidator.revalidate([PHOTOS_TAG, photoTag(id)]);
    return { ...this.admin(post), revalidated };
  }

  /** Gỡ khỏi trang công khai, giữ lại làm bản nháp. */
  async unpublish(id: string): Promise<AdminPhoto & { revalidated: boolean }> {
    await this.find(id);
    const post = await this.prisma.photoPost.update({ where: { id }, data: { status: 'draft' }, include: WITH_ITEMS });
    const revalidated = await this.revalidator.revalidate([PHOTOS_TAG, photoTag(id)]);
    return { ...this.admin(post), revalidated };
  }

  /** Xoá bài; các ảnh vẫn nằm trong thư viện. */
  async remove(id: string): Promise<void> {
    const post = await this.find(id);
    await this.prisma.photoPost.delete({ where: { id } });
    if (post.status === 'published') await this.revalidator.revalidate([PHOTOS_TAG, photoTag(id)]);
  }

  private async write(id: string | undefined, input: SavePhoto): Promise<PostWithItems> {
    const data = {
      caption: input.caption,
      location: input.location || null,
      takenAt: input.takenAt ? new Date(`${input.takenAt}T00:00:00Z`) : null,
    };
    const items = input.mediaIds.map((mediaId, position) => ({ mediaId, position }));
    try {
      return await this.prisma.$transaction(async (tx) => {
        if (!id) {
          return tx.photoPost.create({ data: { ...data, items: { create: items } }, include: WITH_ITEMS });
        }
        await tx.photoItem.deleteMany({ where: { postId: id } });
        return tx.photoPost.update({ where: { id }, data: { ...data, items: { create: items } }, include: WITH_ITEMS });
      });
    } catch (error) {
      // Ảnh bị xoá giữa lúc kiểm tra và lúc ghi.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
        throw validation({ mediaIds: 'Có ảnh không còn trong thư viện' });
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new NotFoundException('Không có bài này');
      }
      throw error;
    }
  }

  private async checkMedia(ids: string[]) {
    const missing = new Set(await this.media.missing(ids));
    if (!missing.size) return;
    const errors = Object.fromEntries(
      ids.flatMap((id, i) => (missing.has(id) ? [[`mediaIds.${i}`, 'Ảnh không có hoặc chưa xử lý xong']] : [])),
    );
    throw validation(errors);
  }

  private async find(id: string): Promise<PostWithItems> {
    const post = await this.prisma.photoPost.findUnique({ where: { id }, include: WITH_ITEMS });
    if (!post) throw new NotFoundException('Không có bài này');
    return post;
  }

  private admin(post: PostWithItems): AdminPhoto {
    return {
      id: post.id,
      status: post.status,
      caption: captionOf(post),
      location: post.location ?? '',
      takenAt: dateOnly(post.takenAt),
      publishedAt: post.publishedAt?.toISOString() ?? null,
      createdAt: post.createdAt.toISOString(),
      updatedAt: post.updatedAt.toISOString(),
      items: post.items.map((i) => toAdminMedia(this.disk, i.media)),
    };
  }
}

function validation(errors: Record<string, string>) {
  return new BadRequestException({ statusCode: 400, message: 'Validation failed', errors });
}
