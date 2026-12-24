import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { afterCursor, encodeCursor } from '../common/cursor.js';
import { validationFailed } from '../common/validation.js';
import { LOCALES, type Locale } from '../common/locale.js';
import { Prisma, type Post } from '../generated/prisma/client.js';
import { MediaService } from '../media/media.service.js';
import { isForeignKeyViolation, isUniqueViolation } from '../prisma/prisma-errors.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RevalidateService } from '../revalidate/revalidate.service.js';
import { draftOf, mediaOf, pick, type PostRow, publishedOf, sameVersion, type Snapshot } from './post-version.js';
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
    });
    const page = rows.slice(0, limit);
    const covers = await this.media.publicViews(
      page.flatMap((p) => publishedOf(p)?.coverMediaId ?? []),
      locale,
    );
    const last = page[page.length - 1];
    return {
      items: page.map((post) => this.summary(post, publishedOf(post)!, locale, covers)),
      nextCursor: rows.length > limit && last ? encodeCursor(last.publishedAt!, last.id) : null,
    };
  }

  /** Bài đã đăng; slug cũ thì `{ redirectTo }` là slug hiện tại. */
  async publicPost(slug: string, locale: Locale) {
    const post = await this.prisma.post.findUnique({ where: { slug } });
    if (post?.status === 'published') return this.detail(post, publishedOf(post)!, locale);
    if (!post) {
      const old = await this.prisma.postSlugHistory.findUnique({ where: { oldSlug: slug }, include: { post: true } });
      if (old?.post.status === 'published') return { redirectTo: old.post.slug };
    }
    throw new NotFoundException('Không có bài này');
  }

  /** Bản nháp, cho chế độ xem trước của Next (cả bài chưa đăng). */
  async preview(slug: string, locale: Locale) {
    const post = await this.prisma.post.findUnique({ where: { slug }, include: WITH_TRANSLATIONS });
    if (!post) throw new NotFoundException('Không có bài này');
    return this.detail(post, draftOf(post), locale);
  }

  /** Cho sitemap: mọi bài đã đăng. */
  async slugs() {
    const rows = await this.prisma.post.findMany({ where: { status: 'published' }, orderBy: { publishedAt: 'desc' } });
    return rows.map((p) => ({
      slug: p.slug,
      locales: LOCALES.filter((l) => publishedOf(p)?.translations[l]),
      updatedAt: (p.republishedAt ?? p.publishedAt!).toISOString(),
    }));
  }

  private summary(post: Post, snapshot: Snapshot, locale: Locale, media: Record<string, unknown>) {
    const { shown, version, locales } = pick(snapshot, locale);
    return {
      slug: post.slug,
      locale: shown,
      fallback: shown !== locale,
      locales,
      title: version.title,
      excerpt: version.excerpt,
      readingTime: version.readingTime,
      tags: snapshot.tags,
      publishedAt: (post.publishedAt ?? new Date()).toISOString(),
      updatedAt: (post.republishedAt ?? post.publishedAt ?? new Date()).toISOString(),
      cover: (snapshot.coverMediaId && (media[snapshot.coverMediaId] as never)) || null,
    };
  }

  private async detail(post: Post, snapshot: Snapshot, locale: Locale) {
    const { version, shown } = pick(snapshot, locale);
    const media = await this.media.publicViews(mediaOf(snapshot, shown), shown);
    return { ...this.summary(post, snapshot, locale, media), content: version.content, media };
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

  /** Bài nháp mới. Slug tạo từ tiêu đề nếu không gửi kèm. */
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
   * Lưu bản nháp. Slug đổi ngay (bài đã từng đăng thì slug cũ chuyển hướng sang slug mới);
   * nội dung, ảnh bìa và tag chỉ lên trang khi bấm Đăng.
   */
  async update(id: string, input: SavePost): Promise<AdminPost> {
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
    if (slugChanged && post.status === 'published') {
      await this.revalidator.revalidate([POSTS_TAG, postTag(post.slug), postTag(slug)]);
    }
    return this.get(id);
  }

  /** Đưa bản nháp (mọi ngôn ngữ, ảnh bìa, tag) lên trang. */
  async publish(id: string): Promise<AdminPost & { revalidated: boolean }> {
    const post = await this.find(id);
    const snapshot = draftOf(post);
    const now = new Date();
    // Bản nháp chỉ trỏ tới ảnh có trong post_media, nên đăng không thêm ảnh mới;
    // đồng bộ cùng lúc để bản đã đăng cũ không còn giữ ảnh.
    await this.prisma.$transaction(async (tx) => {
      await tx.post.update({
        where: { id },
        data: {
          status: 'published',
          published: snapshot as unknown as Prisma.InputJsonValue,
          publishedAt: post.publishedAt ?? now,
          republishedAt: now,
        },
      });
      await this.syncMedia(tx, id);
    });
    const revalidated = await this.revalidator.revalidate([POSTS_TAG, postTag(post.slug)]);
    return { ...(await this.get(id)), revalidated };
  }

  /** Gỡ khỏi trang; giữ lại bài (và slug) để đăng lại sau. */
  async unpublish(id: string): Promise<AdminPost & { revalidated: boolean }> {
    const post = await this.find(id);
    await this.prisma.post.update({ where: { id }, data: { status: 'draft' } });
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
   * `post_media` = ảnh của bản nháp và của bản đã đăng: ảnh nào còn dùng thì không xoá được.
   * Chạy trong transaction ghi bài, để hai thứ không bao giờ lệch nhau.
   */
  private async syncMedia(tx: Prisma.TransactionClient, postId: string) {
    const post = await tx.post.findUniqueOrThrow({ where: { id: postId }, include: WITH_TRANSLATIONS });
    const ids = [...new Set([...mediaOf(draftOf(post)), ...mediaOf(publishedOf(post))])];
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
      const draft = draftOf(post);
      const published = publishedOf(post);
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
        hasUnpublishedChanges: post.status === 'published' && !sameVersion(draft, published),
        publishedAt: post.publishedAt?.toISOString() ?? null,
        republishedAt: post.republishedAt?.toISOString() ?? null,
        createdAt: post.createdAt.toISOString(),
        updatedAt: post.updatedAt.toISOString(),
      };
    });
  }
}
