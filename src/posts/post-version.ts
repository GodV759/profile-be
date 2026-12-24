import { fallbackOrder, LOCALES, type Locale } from '../common/locale.js';
import type { Post, PostTranslation } from '../generated/prisma/client.js';
import { imageIds, readingTime, type TiptapDoc } from './tiptap.js';

/**
 * Phiên bản của một bài: bản nháp (đọc từ các bảng) hay bản đã đăng (chụp vào
 * `posts.published` lúc đăng). Các hàm ở đây không đọc ghi gì: `PostsService` lo việc đó.
 */
export type Version = { title: string; excerpt: string; content: TiptapDoc; readingTime: number };
export type Snapshot = { coverMediaId: string | null; tags: string[]; translations: Partial<Record<Locale, Version>> };
export type PostRow = Post & { translations: PostTranslation[] };

/** Bản nháp hiện tại của bài. */
export function draftOf(post: PostRow): Snapshot {
  const translations: Snapshot['translations'] = {};
  for (const locale of LOCALES) {
    const t = post.translations.find((x) => x.locale === locale);
    if (!t) continue;
    const content = t.content as TiptapDoc;
    translations[locale] = { title: t.title, excerpt: t.excerpt, content, readingTime: readingTime(content) };
  }
  return { coverMediaId: post.coverMediaId, tags: post.tags, translations };
}

/** Bản đã đăng gần nhất; null nếu bài chưa đăng lần nào. */
export const publishedOf = (post: Post) => post.published as Snapshot | null;

/** Hai phiên bản giống nhau, bất kể thứ tự key (`jsonb` của Postgres không giữ thứ tự key). */
export function sameVersion(a: Snapshot | null, b: Snapshot | null): boolean {
  return stableJson(a) === stableJson(b);
}

function stableJson(value: unknown): string {
  return JSON.stringify(value, (_, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );
}

/** Ảnh một phiên bản dùng: ảnh bìa và ảnh trong nội dung, của mọi ngôn ngữ hoặc chỉ `locale`. */
export function mediaOf(snapshot: Snapshot | null, locale?: Locale): string[] {
  if (!snapshot) return [];
  const versions = locale ? [snapshot.translations[locale]] : Object.values(snapshot.translations);
  const inline = versions.flatMap((v) => (v ? imageIds(v.content) : []));
  return [...new Set([...(snapshot.coverMediaId ? [snapshot.coverMediaId] : []), ...inline])];
}

/** Bản ở `locale`, không có thì ở ngôn ngữ còn lại. Phiên bản phải có ít nhất một ngôn ngữ. */
export function pick(snapshot: Snapshot, locale: Locale) {
  const shown = fallbackOrder(locale).find((l) => snapshot.translations[l])!;
  return { shown, version: snapshot.translations[shown]!, locales: LOCALES.filter((l) => snapshot.translations[l]) };
}
