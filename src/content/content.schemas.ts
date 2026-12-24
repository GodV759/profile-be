import { z } from 'zod';
import { LOCALES, type Locale } from '../common/locale.js';

const text = (max: number) => z.string().trim().min(1, 'Không được để trống').max(max, `Tối đa ${max} ký tự`);
/**
 * Một ảnh trong thư viện (id của Media), hoặc null để dùng ảnh mặc định của frontend.
 * Trường nào tên kết thúc bằng `MediaId` thì route công khai kèm dữ liệu ảnh trong `media`.
 */
const mediaId = z
  .string()
  .regex(/^[a-z0-9]{1,40}$/, 'Không phải id ảnh')
  .nullable()
  .default(null);

const url = z.url({ protocol: /^https$/, message: 'Cần một đường dẫn https://' }).max(500);

export const homeSchema = z.strictObject({
  name: text(80),
  role: text(120),
  intro: text(2000),
  snakeCaption: text(200),
  songHeading: text(120),
  song: z.strictObject({ title: text(120), artist: text(200), coverMediaId: mediaId }),
});

export const aboutSchema = z.strictObject({
  title: text(80),
  subtitle: text(200),
  quote: text(300),
  paragraphs: z.array(text(3000)).min(1, 'Cần ít nhất một đoạn').max(12, 'Tối đa 12 đoạn'),
  follow: text(200),
});

const card = z.strictObject({ title: text(80), body: text(600) });
export const garageSchema = z.strictObject({
  about: card.extend({ linkLabel: text(60) }),
  stack: card,
  projects: card.extend({ linkLabel: text(60) }),
});

/** Mạng xã hội có icon trong frontend; thêm id mới thì thêm icon ở `Profile` trước. */
export const SOCIAL_IDS = ['facebook', 'instagram', 'x', 'linkedin'] as const;

export const profileSchema = z.strictObject({
  socials: z
    .array(z.strictObject({ id: z.enum(SOCIAL_IDS), url }))
    .max(SOCIAL_IDS.length)
    .refine((list) => new Set(list.map((s) => s.id)).size === list.length, 'Mỗi mạng xã hội chỉ một lần'),
  githubUrl: url,
  stack: z.array(text(40)).min(1, 'Cần ít nhất một công nghệ').max(20, 'Tối đa 20 công nghệ'),
  /** Ảnh đại diện ở trang About. */
  avatarMediaId: mediaId,
});

// Định nghĩa ở common; re-export để code của content import từ một chỗ.
export { LOCALES, type Locale };
/** Locale của key không theo ngôn ngữ. */
export const SHARED = 'shared';

/**
 * Mọi key nội dung: schema và việc nó có theo ngôn ngữ không.
 * Một key mới cần: schema ở đây, route GET trong ContentController, seed, và form ở admin.
 */
export const CONTENT = {
  home: { schema: homeSchema, localized: true },
  about: { schema: aboutSchema, localized: true },
  garage: { schema: garageSchema, localized: true },
  profile: { schema: profileSchema, localized: false },
} as const;

export type ContentKey = keyof typeof CONTENT;
export const CONTENT_KEYS = Object.keys(CONTENT) as ContentKey[];
export type ContentOf<K extends ContentKey> = z.infer<(typeof CONTENT)[K]['schema']>;

export function isContentKey(value: string): value is ContentKey {
  return Object.hasOwn(CONTENT, value);
}

/** Các locale một key được lưu: `en`, `vi` hoặc chỉ `shared`. */
export function localesOf(key: ContentKey): readonly string[] {
  return CONTENT[key].localized ? LOCALES : [SHARED];
}

/** Tag cache của Next cho một key; trang dùng key đó được cập nhật khi đăng. */
export function contentTag(key: ContentKey): string {
  return `content:${key}`;
}

/** Id ảnh trong một nội dung: giá trị của các trường tên kết thúc bằng `MediaId`, kèm đường dẫn. */
export function mediaRefs(value: unknown, path: (string | number)[] = []): { path: string; id: string }[] {
  if (Array.isArray(value)) return value.flatMap((item, i) => mediaRefs(item, [...path, i]));
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]) =>
    key.endsWith('MediaId') && typeof child === 'string'
      ? [{ path: [...path, key].join('.'), id: child }]
      : mediaRefs(child, [...path, key]),
  );
}
