import { mediaOf, pick, type PostRow, versionOf } from './post-version.js';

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
  it('versionOf đọc mọi ngôn ngữ có trong bảng và tính thời gian đọc', () => {
    const version = versionOf(row([{ locale: 'vi', title: 'Chào', content: doc(p('một hai ba')) }], 'cover'));
    expect(version).toEqual({
      coverMediaId: 'cover',
      tags: ['next'],
      translations: { vi: { title: 'Chào', excerpt: '', content: doc(p('một hai ba')), readingTime: 1 } },
    });
  });

  it('pick trả ngôn ngữ được hỏi, không có thì ngôn ngữ còn lại', () => {
    const version = versionOf(row([{ locale: 'vi', title: 'Chào', content: doc(p('x')) }]));
    expect(pick(version, 'vi')).toMatchObject({ shown: 'vi', locales: ['vi'] });
    expect(pick(version, 'en')).toMatchObject({ shown: 'vi', version: { title: 'Chào' } });

    const both = versionOf(
      row([
        { locale: 'vi', title: 'Chào', content: doc(p('x')) },
        { locale: 'en', title: 'Hello', content: doc(p('x')) },
      ]),
    );
    expect(pick(both, 'en')).toMatchObject({ shown: 'en', version: { title: 'Hello' }, locales: ['en', 'vi'] });
  });

  it('mediaOf gom ảnh bìa và ảnh trong bài, bỏ trùng; có locale thì chỉ ngôn ngữ đó', () => {
    const version = versionOf(
      row(
        [
          { locale: 'vi', title: 'Chào', content: doc(img('a'), img('cover'), img('a')) },
          { locale: 'en', title: 'Hello', content: doc(img('b')) },
        ],
        'cover',
      ),
    );
    expect(mediaOf(version).sort()).toEqual(['a', 'b', 'cover']);
    expect(mediaOf(version, 'vi').sort()).toEqual(['a', 'cover']);
  });
});
