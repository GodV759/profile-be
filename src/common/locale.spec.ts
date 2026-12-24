import { fallbackOrder, inLocale } from './locale.js';

describe('locale', () => {
  it('fallbackOrder: ngôn ngữ được hỏi trước, rồi các ngôn ngữ còn lại', () => {
    expect(fallbackOrder('vi')).toEqual(['vi', 'en']);
    expect(fallbackOrder('en')).toEqual(['en', 'vi']);
  });

  it('inLocale: ngôn ngữ được hỏi, rỗng hay thiếu thì ngôn ngữ còn lại, không có thì chuỗi rỗng', () => {
    expect(inLocale({ en: 'Lake', vi: 'Hồ' }, 'vi')).toBe('Hồ');
    expect(inLocale({ en: 'Lake', vi: '' }, 'vi')).toBe('Lake');
    expect(inLocale({ en: 'Lake' }, 'vi')).toBe('Lake');
    expect(inLocale({}, 'en')).toBe('');
  });
});
