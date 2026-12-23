import { z } from 'zod';

/** Loại ảnh nhận upload. HEIC không có: bản sharp dựng sẵn không đọc được HEVC. */
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif'] as const;

export const createUploadSchema = z.object({
  filename: z.string().trim().min(1).max(200),
  contentType: z.enum(IMAGE_TYPES, { error: 'Chỉ nhận JPEG, PNG, WebP, AVIF hoặc GIF' }),
  contentLength: z.number().int().positive(),
});
export type CreateUpload = z.infer<typeof createUploadSchema>;

const altText = z.string().trim().max(300, 'Tối đa 300 ký tự');
export const altSchema = z.object({ en: altText.optional(), vi: altText.optional() });
export const updateMediaSchema = z.object({ alt: altSchema });
export type UpdateMedia = z.infer<typeof updateMediaSchema>;

export const listQuerySchema = z.object({
  cursor: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(40),
});

export const variantSchema = z.object({ width: z.number(), height: z.number(), url: z.string() });

/** Ảnh cho trang công khai, kèm trong nội dung đã đăng. */
export const publicMediaSchema = z.object({
  id: z.string(),
  width: z.number(),
  height: z.number(),
  animated: z.boolean(),
  blurDataUrl: z.string().nullable(),
  alt: z.string(),
  /** Từ nhỏ tới lớn. */
  variants: z.array(variantSchema),
});
export type PublicMedia = z.infer<typeof publicMediaSchema>;

export const adminMediaSchema = z.object({
  id: z.string(),
  status: z.enum(['uploading', 'processing', 'ready', 'failed']),
  filename: z.string(),
  mime: z.string(),
  bytes: z.number(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  animated: z.boolean(),
  blurDataUrl: z.string().nullable(),
  alt: z.object({ en: z.string(), vi: z.string() }),
  variants: z.array(variantSchema),
  error: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AdminMedia = z.infer<typeof adminMediaSchema>;

export const mediaPageSchema = z.object({ items: z.array(adminMediaSchema), nextCursor: z.string().nullable() });

export const createUploadResultSchema = z.object({
  media: adminMediaSchema,
  upload: z.object({
    url: z.string(),
    method: z.literal('PUT'),
    /** Gửi đúng các header này (Content-Length do trình duyệt tự đặt). */
    headers: z.record(z.string(), z.string()),
    expiresAt: z.string(),
  }),
});

/** Cỡ ảnh lưu trong cột `variants`. */
export const storedVariantsSchema = z.array(
  z.object({ width: z.number(), height: z.number(), key: z.string(), bytes: z.number() }),
);
export type StoredVariant = z.infer<typeof storedVariantsSchema>[number];

export const MEDIA_TAG = 'media';
