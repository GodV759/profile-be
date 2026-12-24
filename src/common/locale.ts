/** Ngôn ngữ của site. Dùng chung cho mọi module (content, media, photos, posts). */
export const LOCALES = ['en', 'vi'] as const;
export type Locale = (typeof LOCALES)[number];

/** Thứ tự thử khi đọc nội dung: ngôn ngữ được hỏi, rồi các ngôn ngữ còn lại. */
export function fallbackOrder(locale: Locale): Locale[] {
  return [locale, ...LOCALES.filter((l) => l !== locale)];
}

/** Chuỗi ở ngôn ngữ được hỏi, rỗng thì ở ngôn ngữ còn lại theo `fallbackOrder`; không có thì `''`. */
export function inLocale(values: Partial<Record<Locale, string>>, locale: Locale): string {
  for (const l of fallbackOrder(locale)) if (values[l]) return values[l];
  return '';
}
