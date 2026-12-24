import { fallbackOrder, LOCALES, type Locale } from '../common/locale.js';
import type { Post, PostTranslation } from '../generated/prisma/client.js';
import { imageIds, readingTime, type TiptapDoc } from './tiptap.js';

/**
 * Nội dung của một bài ở mọi ngôn ngữ, đọc từ các bảng. Không có bản nháp riêng: đây là
 * bản trang công khai hiển thị khi bài đang hiện. Các hàm ở đây không đọc ghi gì.
 */
export type Version = { title: string; excerpt: string; content: TiptapDoc; readingTime: number };
export type PostVersion = { coverMediaId: string | null; tags: string[]; translations: Partial<Record<Locale, Version>> };
export type PostRow = Post & { translations: PostTranslation[] };

export function versionOf(post: PostRow): PostVersion {
  const translations: PostVersion['translations'] = {};
  for (const locale of LOCALES) {
    const t = post.translations.find((x) => x.locale === locale);
    if (!t) continue;
    const content = t.content as TiptapDoc;
    translations[locale] = { title: t.title, excerpt: t.excerpt, content, readingTime: readingTime(content) };
  }
  return { coverMediaId: post.coverMediaId, tags: post.tags, translations };
}

/** Ảnh bài dùng: ảnh bìa và ảnh trong nội dung, của mọi ngôn ngữ hoặc chỉ `locale`. */
export function mediaOf(post: PostVersion, locale?: Locale): string[] {
  const versions = locale ? [post.translations[locale]] : Object.values(post.translations);
  const inline = versions.flatMap((v) => (v ? imageIds(v.content) : []));
  return [...new Set([...(post.coverMediaId ? [post.coverMediaId] : []), ...inline])];
}

/** Bản ở `locale`, không có thì ở ngôn ngữ còn lại. Bài phải có ít nhất một ngôn ngữ. */
export function pick(post: PostVersion, locale: Locale) {
  const shown = fallbackOrder(locale).find((l) => post.translations[l])!;
  return { shown, version: post.translations[shown]!, locales: LOCALES.filter((l) => post.translations[l]) };
}
