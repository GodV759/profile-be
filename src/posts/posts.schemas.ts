import { z } from 'zod';
import { LOCALES } from '../content/content.schemas.js';
import { adminMediaSchema, publicMediaSchema } from '../media/media.schemas.js';
import { SLUG_MAX, SLUG_PATTERN } from './slug.js';
import { tiptapDocSchema } from './tiptap.js';

const mediaId = z.string().regex(/^[a-z0-9]{1,40}$/, 'Không phải id ảnh');

export const translationInput = z.object({
  title: z.string().trim().min(1, 'Không được để trống').max(200, 'Tối đa 200 ký tự'),
  excerpt: z.string().trim().max(300, 'Tối đa 300 ký tự').default(''),
  content: tiptapDocSchema,
});

export const savePostSchema = z
  .object({
    /** Bỏ trống khi tạo: tạo từ tiêu đề `en`, không có thì `vi`. */
    slug: z.string().trim().max(SLUG_MAX, `Tối đa ${SLUG_MAX} ký tự`).regex(SLUG_PATTERN, 'Chỉ chữ thường không dấu, số và dấu -').optional(),
    coverMediaId: mediaId.nullable().default(null),
    tags: z
      .array(z.string().trim().toLowerCase().min(1).max(30, 'Tối đa 30 ký tự'))
      .max(10, 'Tối đa 10 tag')
      .default([])
      .transform((tags) => [...new Set(tags)]),
    /** null: bài chưa viết ở ngôn ngữ đó. */
    translations: z.object({ en: translationInput.nullable().default(null), vi: translationInput.nullable().default(null) }),
  })
  .refine((p) => p.translations.en || p.translations.vi, {
    path: ['translations'],
    message: 'Cần ít nhất một ngôn ngữ',
  });
export type SavePost = z.infer<typeof savePostSchema>;
export type TranslationInput = z.infer<typeof translationInput>;

export const publicListQuery = z.object({
  locale: z.enum(LOCALES).default('en'),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(30).default(10),
});
export type PublicListQuery = z.infer<typeof publicListQuery>;

const shown = {
  slug: z.string(),
  /** Ngôn ngữ của bài trả về; khác `locale` được hỏi khi bài chưa có bản dịch đó. */
  locale: z.enum(LOCALES),
  fallback: z.boolean(),
  /** Các ngôn ngữ bài có. */
  locales: z.array(z.enum(LOCALES)),
  title: z.string(),
  excerpt: z.string(),
  readingTime: z.number(),
  tags: z.array(z.string()),
  publishedAt: z.string(),
  /** Lần đăng gần nhất. */
  updatedAt: z.string(),
  cover: publicMediaSchema.nullable(),
};

export const publicPostSummarySchema = z.object(shown);
export const publicPostPageSchema = z.object({ items: z.array(publicPostSummarySchema), nextCursor: z.string().nullable() });
export const publicPostSchema = z.object({
  ...shown,
  /** JSON Tiptap (xem `tiptap.ts`). */
  content: z.unknown(),
  /** Ảnh trong bài, theo id. */
  media: z.record(z.string(), publicMediaSchema),
});
/** Slug cũ: trang chuyển hướng 308 sang slug này. */
export const redirectSchema = z.object({ redirectTo: z.string() });
export const slugListSchema = z.array(
  z.object({ slug: z.string(), locales: z.array(z.enum(LOCALES)), updatedAt: z.string() }),
);

const adminTranslation = z.object({ title: z.string(), excerpt: z.string(), content: z.unknown() }).nullable();
export const adminPostSchema = z.object({
  id: z.string(),
  slug: z.string(),
  status: z.enum(['draft', 'published']),
  coverMediaId: z.string().nullable(),
  cover: adminMediaSchema.nullable(),
  tags: z.array(z.string()),
  translations: z.object({ en: adminTranslation, vi: adminTranslation }),
  /** Bản nháp khác bản trên trang (luôn false với bài chưa đăng). */
  hasUnpublishedChanges: z.boolean(),
  publishedAt: z.string().nullable(),
  republishedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AdminPost = z.infer<typeof adminPostSchema>;
export const adminPostPageSchema = z.object({ items: z.array(adminPostSchema), nextCursor: z.string().nullable() });

export const POSTS_TAG = 'posts';
export const postTag = (slug: string) => `post:${slug}`;
