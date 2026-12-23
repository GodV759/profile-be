import type { Request } from 'express';
import { hasInternalKey } from './rate-limit.module.js';

const req = (key?: string) => ({ headers: key === undefined ? {} : { 'x-internal-key': key } }) as unknown as Request;

describe('hasInternalKey', () => {
  const expected = 'k'.repeat(40);

  it('đúng key thì được bỏ qua giới hạn', () => {
    expect(hasInternalKey(req(expected), expected)).toBe(true);
  });

  it.each([
    ['thiếu header', undefined],
    ['sai key', 'x'.repeat(40)],
    ['khác độ dài', 'k'.repeat(39)],
  ])('%s thì không', (_name, given) => {
    expect(hasInternalKey(req(given), expected)).toBe(false);
  });

  it('server chưa cấu hình key thì không ai được bỏ qua', () => {
    expect(hasInternalKey(req(''), undefined)).toBe(false);
  });
});
