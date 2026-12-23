import { SLUG_PATTERN, slugCandidates, slugify } from './slug.js';

describe('slugify', () => {
  it.each([
    ['Đà Lạt mùa sương', 'da-lat-mua-suong'],
    ['Hello, World!', 'hello-world'],
    ['  Những ngày   ở Huế — 2026 ', 'nhung-ngay-o-hue-2026'],
    ['ĐƯỜNG LÊN ĐỈNH FANSIPAN', 'duong-len-dinh-fansipan'],
    ['Tiếng Việt có dấu: ắ ằ ẳ ẵ ặ ơ ư', 'tieng-viet-co-dau-a-a-a-a-a-o-u'],
    ['日本語', 'bai-viet'],
    ['', 'bai-viet'],
  ])('%j → %j', (title, slug) => {
    expect(slugify(title)).toBe(slug);
    expect(slug).toMatch(SLUG_PATTERN);
  });

  it('cắt ở 80 ký tự, không để `-` ở cuối', () => {
    const slug = slugify(`${'a'.repeat(79)} b`);
    expect(slug).toBe('a'.repeat(79));
    expect(slugify('word '.repeat(40)).length).toBeLessThanOrEqual(80);
    expect(slugify('word '.repeat(40))).toMatch(SLUG_PATTERN);
  });
});

describe('slugCandidates', () => {
  it('thêm -2, -3 và vẫn trong 80 ký tự', () => {
    const it = slugCandidates('da-lat');
    expect([it.next().value, it.next().value, it.next().value]).toEqual(['da-lat', 'da-lat-2', 'da-lat-3']);
    const long = slugCandidates('a'.repeat(80));
    long.next();
    expect(long.next().value).toBe(`${'a'.repeat(78)}-2`);
  });
});
