/** Slug hợp lệ: chữ thường không dấu, số, nối bằng một dấu `-`. */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const SLUG_MAX = 80;

/**
 * Slug từ tiêu đề: bỏ dấu tiếng Việt (NFD rồi xoá dấu, `đ` thành `d`), chữ thường, ký tự
 * khác thành `-`. "Đà Lạt mùa sương" → "da-lat-mua-suong".
 */
export function slugify(title: string): string {
  const slug = title
    .replace(/[đĐ]/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/, '');
  return slug || 'bai-viet';
}

/** `base`, rồi `base-2`, `base-3`...: ứng viên khi slug đã có bài dùng. */
export function* slugCandidates(base: string): Generator<string> {
  yield base;
  for (let n = 2; ; n++) {
    const suffix = `-${n}`;
    yield `${base.slice(0, SLUG_MAX - suffix.length).replace(/-+$/, '')}${suffix}`;
  }
}
