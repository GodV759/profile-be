import { CONTENT, type ContentKey, profileSchema, homeSchema } from './content.schemas.js';
import { SEED } from './content.seed-data.js';

describe('content schemas', () => {
  it('chấp nhận toàn bộ dữ liệu seed', () => {
    for (const [key, byLocale] of Object.entries(SEED)) {
      for (const value of Object.values(byLocale)) {
        expect(CONTENT[key as ContentKey].schema.safeParse(value).success).toBe(true);
      }
    }
  });

  it('báo lỗi tiếng Việt theo từng trường', () => {
    const result = homeSchema.safeParse({ ...SEED.home.vi, intro: '   ', song: { title: '', artist: 'A' } });
    expect(result.success).toBe(false);
    const byPath = Object.fromEntries(result.error!.issues.map((i) => [i.path.join('.'), i.message]));
    expect(byPath).toEqual({ intro: 'Không được để trống', 'song.title': 'Không được để trống' });
  });

  it('không nhận trường lạ', () => {
    expect(homeSchema.safeParse({ ...SEED.home.en, extra: 1 }).success).toBe(false);
  });

  it('profile: chỉ https, không trùng mạng xã hội', () => {
    const base = SEED.profile.shared;
    expect(profileSchema.safeParse({ ...base, githubUrl: 'http://github.com/x' }).success).toBe(false);
    expect(profileSchema.safeParse({ ...base, githubUrl: 'javascript:alert(1)' }).success).toBe(false);
    const twice = [base.socials[0], base.socials[0]];
    expect(profileSchema.safeParse({ ...base, socials: twice }).success).toBe(false);
  });
});
