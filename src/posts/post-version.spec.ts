import type { Post } from '../generated/prisma/client.js';
import { draftOf, mediaOf, pick, type PostRow, publishedOf, sameVersion, type Snapshot } from './post-version.js';

const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const img = (mediaId: string) => ({ type: 'image', attrs: { mediaId } });
const doc = (...content: object[]) => ({ type: 'doc', content });

function row(translations: { locale: string; title: string; content: object }[], coverMediaId: string | null = null): PostRow {
  return {
    coverMediaId,
    tags: ['next'],
    translations: translations.map((t) => ({ postId: 'p1', excerpt: '', ...t })),
  } as unknown as PostRow;
}

describe('post-version', () => {
  it('draftOf đọc mọi ngôn ngữ có trong bảng và tính thời gian đọc', () => {
    const draft = draftOf(row([{ locale: 'vi', title: 'Chào', content: doc(p('một hai ba')) }], 'cover'));
    expect(draft).toEqual({
      coverMediaId: 'cover',
      tags: ['next'],
      translations: { vi: { title: 'Chào', excerpt: '', content: doc(p('một hai ba')), readingTime: 1 } },
    });
  });

  it('pick trả ngôn ngữ được hỏi, không có thì ngôn ngữ còn lại', () => {
    const snapshot = draftOf(row([{ locale: 'vi', title: 'Chào', content: doc(p('x')) }]));
    expect(pick(snapshot, 'vi')).toMatchObject({ shown: 'vi', locales: ['vi'] });
    expect(pick(snapshot, 'en')).toMatchObject({ shown: 'vi', version: { title: 'Chào' } });

    const both = draftOf(
      row([
        { locale: 'vi', title: 'Chào', content: doc(p('x')) },
        { locale: 'en', title: 'Hello', content: doc(p('x')) },
      ]),
    );
    expect(pick(both, 'en')).toMatchObject({ shown: 'en', version: { title: 'Hello' }, locales: ['en', 'vi'] });
  });

  it('sameVersion bỏ qua thứ tự key, như khi đọc lại từ jsonb', () => {
    const draft = draftOf(row([{ locale: 'vi', title: 'Chào', content: doc(p('x'), img('a')) }], 'cover'));
    // Postgres trả object với key theo thứ tự khác.
    const fromJsonb = JSON.parse(
      '{"tags":["next"],"translations":{"vi":{"content":{"content":[{"content":[{"text":"x","type":"text"}],"type":"paragraph"},{"attrs":{"mediaId":"a"},"type":"image"}],"type":"doc"},"excerpt":"","readingTime":1,"title":"Chào"}},"coverMediaId":"cover"}',
    ) as Snapshot;
    expect(sameVersion(draft, fromJsonb)).toBe(true);
    expect(sameVersion(draft, { ...fromJsonb, tags: ['khac'] })).toBe(false);
    expect(sameVersion(draft, null)).toBe(false);
  });

  it('mediaOf gom ảnh bìa và ảnh trong bài, bỏ trùng; có locale thì chỉ ngôn ngữ đó', () => {
    const snapshot = draftOf(
      row(
        [
          { locale: 'vi', title: 'Chào', content: doc(img('a'), img('cover'), img('a')) },
          { locale: 'en', title: 'Hello', content: doc(img('b')) },
        ],
        'cover',
      ),
    );
    expect(mediaOf(snapshot).sort()).toEqual(['a', 'b', 'cover']);
    expect(mediaOf(snapshot, 'vi').sort()).toEqual(['a', 'cover']);
    expect(mediaOf(null)).toEqual([]);
  });

  it('publishedOf trả null cho bài chưa đăng lần nào', () => {
    expect(publishedOf({ published: null } as Post)).toBeNull();
  });
});
