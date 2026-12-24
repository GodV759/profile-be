import { z } from 'zod';
import { LOCALES } from '../common/locale.js';
import { adminMediaSchema, publicMediaSchema } from '../media/media.schemas.js';

/** Ảnh tối đa trong một bài. */
export const MAX_ITEMS = 10;

const captionText = z.string().trim().max(2200, 'Tối đa 2200 ký tự');

/** Bài ảnh như admin gửi lên. Bài đang ẩn được có 0 ảnh; hiện lên trang thì cần ít nhất một. */
export const savePhotoSchema = z.strictObject({
  caption: z.strictObject({ en: captionText.default(''), vi: captionText.default('') }),
  location: z.string().trim().max(120, 'Tối đa 120 ký tự').default(''),
  /** `YYYY-MM-DD`, hoặc null. */
  takenAt: z.iso.date({ error: 'Ngày không hợp lệ' }).nullable().default(null),
  mediaIds: z
    .array(z.string().regex(/^[a-z0-9]{1,40}$/, 'Không phải id ảnh'))
    .max(MAX_ITEMS, `Tối đa ${MAX_ITEMS} ảnh`)
    .refine((ids) => new Set(ids).size === ids.length, 'Mỗi ảnh chỉ một lần trong bài'),
});
export type SavePhoto = z.infer<typeof savePhotoSchema>;

export const publicListQuery = z.object({
  locale: z.enum(LOCALES).default('en'),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(30).default(12),
});
export type PublicListQuery = z.infer<typeof publicListQuery>;

export const adminListQuery = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

const publicPostFields = {
  id: z.string(),
  /** Ở ngôn ngữ được hỏi, không có thì ngôn ngữ còn lại; có thể rỗng. */
  caption: z.string(),
  location: z.string(),
  takenAt: z.string().nullable(),
  publishedAt: z.string(),
};

/** Một ô trên lưới: ảnh đầu tiên và số ảnh. */
export const publicPhotoSummarySchema = z.object({ ...publicPostFields, count: z.number(), cover: publicMediaSchema });
export const publicPhotoPageSchema = z.object({
  items: z.array(publicPhotoSummarySchema),
  nextCursor: z.string().nullable(),
  /** Số bài đã đăng. */
  total: z.number(),
});
export const publicPhotoSchema = z.object({ ...publicPostFields, items: z.array(publicMediaSchema) });

export const adminPhotoSchema = z.object({
  id: z.string(),
  /** `hidden`: chưa hiện hay đã gỡ khỏi trang công khai. */
  status: z.enum(['hidden', 'published']),
  caption: z.object({ en: z.string(), vi: z.string() }),
  location: z.string(),
  takenAt: z.string().nullable(),
  publishedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  items: z.array(adminMediaSchema),
});
export type AdminPhoto = z.infer<typeof adminPhotoSchema>;
export const adminPhotoPageSchema = z.object({ items: z.array(adminPhotoSchema), nextCursor: z.string().nullable() });

export const PHOTOS_TAG = 'photos';
export const photoTag = (id: string) => `photo:${id}`;
