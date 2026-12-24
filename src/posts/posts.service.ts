import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { afterCursor, encodeCursor } from '../common/cursor.js';
import { validationFailed } from '../common/validation.js';
import { LOCALES, type Locale } from '../common/locale.js';
import { Prisma, type Post } from '../generated/prisma/client.js';
import { MediaService } from '../media/media.service.js';
import { isForeignKeyViolation, isUniqueViolation } from '../prisma/prisma-errors.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RevalidateService } from '../revalidate/revalidate.service.js';
import { mediaOf, pick, type PostRow, type PostVersion, versionOf } from './post-version.js';
import { type AdminPost, POSTS_TAG, postTag, type PublicListQuery, type SavePost } from './posts.schemas.js';
import { slugCandidates, slugify } from './slug.js';
import { imageIds } from './tiptap.js';

const WITH_TRANSLATIONS = { translations: true } as const;
const MEDIA_MISSING = 'Ảnh không có hoặc chưa xử lý xong';

/** Ảnh mà bài gửi lên trỏ tới, kèm trường để báo lỗi. */
function mediaRefs(input: SavePost): { path: string; id: string }[] {
  const refs: { path: string; id: string }[] = [];
  if (input.coverMediaId) refs.push({ path: 'coverMediaId', id: input.coverMediaId });
  for (const locale of LOCALES) {
    const t = input.translations[locale];
    for (const id of t ? imageIds(t.content) : []) refs.push({ path: `translations.${locale}.content`, id });
  }
  return refs;
}

const slugTaken = (slug: string) => new ConflictException(`Slug "${slug}" đã có bài khác dùng`);

@Injectable()
export class PostsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly revalidator: RevalidateService,
  ) {}

  // ---- Trang công khai ----

  async publicPage({ locale, cursor, limit }: PublicListQuery) {
    const rows = await this.prisma.post.findMany({
      where: { status: 'published', ...afterCursor('publishedAt', cursor) },
      orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: WITH_TRANSLATIONS,
    });
    const page = rows.slice(0, limit);
    const covers = await this.media.publicViews(
      page.flatMap((p) => p.coverMediaId ?? []),
      locale,
    );
    const last = page[page.length - 1];
    return {
      items: page.map((post) => this.summary(post, versionOf(post), locale, covers)),
      nextCursor: rows.length > limit && last ? encodeCursor(last.publishedAt!, last.id) : null,
    };
  }

  /** Bài đang hiện; slug cũ thì `{ redirectTo }` là slug hiện tại. */
  async publicPost(slug: string, locale: Locale) {
    const post = await this.prisma.post.findUnique({ where: { slug }, include: WITH_TRANSLATIONS });
    if (post?.status === 'published') return this.detail(post, versionOf(post), locale);
    if (!post) {
      const old = await this.prisma.postSlugHistory.findUnique({ where: { oldSlug: slug }, include: { post: true } });
      if (old?.post.status === 'published') return { redirectTo: old.post.slug };
    }
    throw new NotFoundException('Không có bài này');
  }

  /** Cho sitemap: mọi bài đang hiện. */
  async slugs() {
    const rows = await this.prisma.post.findMany({
      where: { status: 'published' },
      orderBy: { publishedAt: 'desc' },
      include: { translations: { select: { locale: true } } },
    });
    return rows.map((p) => ({
      slug: p.slug,
      locales: LOCALES.filter((l) => p.translations.some((t) => t.locale === l)),
      updatedAt: p.updatedAt.toISOString(),
    }));
  }

  private summary(post: Post, version: PostVersion, locale: Locale, media: Record<string, unknown>) {
    const { shown, version: shownVersion, locales } = pick(version, locale);
    return {
      slug: post.slug,
      locale: shown,
      fallback: shown !== locale,
      locales,
      title: shownVersion.title,
      excerpt: shownVersion.excerpt,
      readingTime: shownVersion.readingTime,
      tags: version.tags,
      publishedAt: (post.publishedAt ?? post.createdAt).toISOString(),
      updatedAt: post.updatedAt.toISOString(),
      cover: (version.coverMediaId && (media[version.coverMediaId] as never)) || null,
    };
  }

  private async detail(post: Post, version: PostVersion, locale: Locale) {
    const { version: shownVersion, shown } = pick(version, locale);
    const media = await this.media.publicViews(mediaOf(version, shown), shown);
    return { ...this.summary(post, version, locale, media), content: shownVersion.content, media };
  }

  // ---- Admin ----

  async adminPage(cursor: string | undefined, limit: number) {
    const rows = await this.prisma.post.findMany({
      where: afterCursor('createdAt', cursor),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: WITH_TRANSLATIONS,
    });
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: await this.admin(page),
      nextCursor: rows.length > limit && last ? encodeCursor(last.createdAt, last.id) : null,
    };
  }

  async get(id: string): Promise<AdminPost> {
    return (await this.admin([await this.find(id)]))[0];
  }

  /** Bài mới, đang ẩn. Slug tạo từ tiêu đề nếu không gửi kèm. */
  async create(input: SavePost): Promise<AdminPost> {
    const refs = await this.checkMedia(input);
    const title = (input.translations.en ?? input.translations.vi)!.title;
    const candidates = input.slug ? [input.slug] : slugCandidates(slugify(title));
    for (const slug of candidates) {
      if (!(await this.slugFree(slug, null))) {
        if (input.slug) throw slugTaken(slug);
        continue;
      }
      try {
        const id = await this.prisma.$transaction(async (tx) => {
          const created = await tx.post.create({
            data: { slug, coverMediaId: input.coverMediaId, tags: input.tags },
          });
          await this.writeDrafts(tx, created.id, input);
          await this.syncMedia(tx, created.id);
          return created.id;
        });
        return this.get(id);
      } catch (error) {
        // Một bài khác vừa lấy slug này: thử slug kế tiếp (hoặc báo trùng nếu admin tự đặt).
        if (isUniqueViolation(error)) {
          if (input.slug) throw slugTaken(slug);
          continue;
        }
        throw await this.writeError(error, refs);
      }
    }
    throw new ConflictException('Không tìm được slug trống');
  }

  /**
   * Lưu bài. Bài đang hiện thì trang công khai đổi ngay. Đổi slug của bài đã từng hiện thì
   * slug cũ chuyển hướng sang slug mới.
   */
  async update(id: string, input: SavePost): Promise<AdminPost & { revalidated: boolean }> {
    const post = await this.find(id);
    const refs = await this.checkMedia(input);
    const slug = input.slug ?? post.slug;
    const slugChanged = slug !== post.slug;
    if (slugChanged && !(await this.slugFree(slug, id))) throw slugTaken(slug);
    try {
      await this.prisma.$transaction(async (tx) => {
        if (slugChanged) {
          // Quay lại một slug cũ của chính bài này: bỏ nó khỏi lịch sử.
          await tx.postSlugHistory.deleteMany({ where: { oldSlug: slug } });
          if (post.publishedAt) {
            await tx.postSlugHistory.upsert({
              where: { oldSlug: post.slug },
              create: { oldSlug: post.slug, postId: id },
              update: { postId: id, changedAt: new Date() },
            });
          }
        }
        await tx.post.update({ where: { id }, data: { slug, coverMediaId: input.coverMediaId, tags: input.tags } });
        await this.writeDrafts(tx, id, input);
        await this.syncMedia(tx, id);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw slugTaken(slug);
      throw await this.writeError(error, refs);
    }
    // Bài đang ẩn không có trang nào để cập nhật.
    const revalidated =
      post.status === 'published'
        ? await this.revalidator.revalidate([POSTS_TAG, postTag(post.slug), ...(slugChanged ? [postTag(slug)] : [])])
        : true;
    return { ...(await this.get(id)), revalidated };
  }

  /** Hiện bài trên trang công khai. `publishedAt` là lần hiện đầu, giữ nguyên khi gỡ rồi hiện lại. */
  async publish(id: string): Promise<AdminPost & { revalidated: boolean }> {
    const post = await this.find(id);
    await this.prisma.post.update({
      where: { id },
      data: { status: 'published', publishedAt: post.publishedAt ?? new Date() },
    });
    const revalidated = await this.revalidator.revalidate([POSTS_TAG, postTag(post.slug)]);
    return { ...(await this.get(id)), revalidated };
  }

  /** Gỡ khỏi trang; giữ lại bài (và slug) ở trạng thái ẩn để hiện lại sau. */
  async unpublish(id: string): Promise<AdminPost & { revalidated: boolean }> {
    const post = await this.find(id);
    await this.prisma.post.update({ where: { id }, data: { status: 'hidden' } });
    const revalidated = await this.revalidator.revalidate([POSTS_TAG, postTag(post.slug)]);
    return { ...(await this.get(id)), revalidated };
  }

  async remove(id: string): Promise<void> {
    const post = await this.find(id);
    await this.prisma.post.delete({ where: { id } });
    if (post.status === 'published') await this.revalidator.revalidate([POSTS_TAG, postTag(post.slug)]);
  }

  /** Slug trống: không bài nào khác dùng, kể cả làm slug cũ (đang chuyển hướng). */
  private async slugFree(slug: string, ownId: string | null): Promise<boolean> {
    const [post, old] = await Promise.all([
      this.prisma.post.findUnique({ where: { slug }, select: { id: true } }),
      this.prisma.postSlugHistory.findUnique({ where: { oldSlug: slug }, select: { postId: true } }),
    ]);
    return (!post || post.id === ownId) && (!old || old.postId === ownId);
  }

  private async writeDrafts(tx: Prisma.TransactionClient, postId: string, input: SavePost) {
    for (const locale of LOCALES) {
      const t = input.translations[locale];
      if (!t) {
        await tx.postTranslation.deleteMany({ where: { postId, locale } });
        continue;
      }
      const data = { title: t.title, excerpt: t.excerpt, content: t.content as unknown as Prisma.InputJsonValue };
      await tx.postTranslation.upsert({
        where: { postId_locale: { postId, locale } },
        create: { postId, locale, ...data },
        update: data,
      });
    }
  }

  /**
   * `post_media` = ảnh bài đang dùng (ảnh bìa và ảnh trong bài): ảnh nào còn dùng thì không
   * xoá được. Chạy trong transaction ghi bài, để hai thứ không bao giờ lệch nhau.
   */
  private async syncMedia(tx: Prisma.TransactionClient, postId: string) {
    const post = await tx.post.findUniqueOrThrow({ where: { id: postId }, include: WITH_TRANSLATIONS });
    const ids = mediaOf(versionOf(post));
    await tx.postMedia.deleteMany({ where: { postId } });
    if (ids.length) await tx.postMedia.createMany({ data: ids.map((mediaId) => ({ postId, mediaId })) });
  }

  /** Mọi ảnh bài trỏ tới phải là ảnh đã sẵn sàng; lỗi gắn vào trường dùng ảnh đó. */
  private async checkMedia(input: SavePost) {
    const refs = mediaRefs(input);
    const missing = await this.media.missing(refs.map((r) => r.id));
    if (missing.length) throw this.mediaMissing(refs, missing);
    return refs;
  }

  private mediaMissing(refs: { path: string; id: string }[], missing: readonly string[]) {
    const errors: Record<string, string> = {};
    for (const r of refs) if (missing.includes(r.id)) errors[r.path] ??= MEDIA_MISSING;
    return validationFailed(errors);
  }

  /**
   * Lỗi khi ghi bài. Khoá ngoại của `post_media` hỏng nghĩa là có ảnh bị xoá sau khi
   * `checkMedia` đã kiểm tra: kiểm tra lại để báo đúng trường (không tìm ra thì báo mọi ảnh).
   */
  private async writeError(error: unknown, refs: { path: string; id: string }[]) {
    if (!isForeignKeyViolation(error)) return error;
    const missing = await this.media.missing(refs.map((r) => r.id));
    return this.mediaMissing(refs, missing.length ? missing : refs.map((r) => r.id));
  }

  private async find(id: string): Promise<PostRow> {
    const post = await this.prisma.post.findUnique({ where: { id }, include: WITH_TRANSLATIONS });
    if (!post) throw new NotFoundException('Không có bài này');
    return post;
  }

  private async admin(posts: PostRow[]): Promise<AdminPost[]> {
    const coverIds = posts.flatMap((p) => p.coverMediaId ?? []);
    const covers = await this.media.adminViews(coverIds);
    return posts.map((post) => {
      const translation = (l: Locale) => {
        const t = post.translations.find((x) => x.locale === l);
        return t ? { title: t.title, excerpt: t.excerpt, content: t.content } : null;
      };
      return {
        id: post.id,
        slug: post.slug,
        status: post.status,
        coverMediaId: post.coverMediaId,
        cover: (post.coverMediaId && covers[post.coverMediaId]) || null,
        tags: post.tags,
        translations: { en: translation('en'), vi: translation('vi') },
        publishedAt: post.publishedAt?.toISOString() ?? null,
        createdAt: post.createdAt.toISOString(),
        updatedAt: post.updatedAt.toISOString(),
      };
    });
  }
}
