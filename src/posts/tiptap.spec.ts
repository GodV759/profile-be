import { imageIds, readingTime, tiptapDocSchema } from './tiptap.js';

const p = (text: string, marks?: object[]) => ({ type: 'paragraph', content: [{ type: 'text', text, ...(marks && { marks }) }] });

describe('tiptapDocSchema', () => {
  it('nhận các node của bài: tiêu đề, danh sách lồng nhau, trích dẫn, code, ảnh', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Mở đầu' }] },
        p('Xin chào', [{ type: 'bold' }, { type: 'link', attrs: { href: 'https://example.com', target: '_blank' } }]),
        {
          type: 'bulletList',
          content: [{ type: 'listItem', content: [p('một'), { type: 'orderedList', content: [{ type: 'listItem', content: [p('a')] }] }] }],
        },
        { type: 'blockquote', content: [p('Trích dẫn')] },
        { type: 'codeBlock', attrs: { language: 'ts' }, content: [{ type: 'text', text: 'const a = 1;' }] },
        { type: 'image', attrs: { mediaId: 'abc123', alt: 'Hồ', caption: 'Hồ Xuân Hương', src: 'https://x/y.webp' } },
        { type: 'horizontalRule' },
      ],
    };
    const parsed = tiptapDocSchema.parse(doc);
    // Thuộc tính không cần (src, target) bị bỏ.
    expect(parsed.content[5]).toEqual({ type: 'image', attrs: { mediaId: 'abc123', alt: 'Hồ', caption: 'Hồ Xuân Hương' } });
    expect(JSON.stringify(parsed)).not.toContain('_blank');
    expect(imageIds(parsed)).toEqual(['abc123']);
  });

  it.each([
    ['node lạ', { type: 'doc', content: [{ type: 'iframe', attrs: { src: 'https://evil' } }] }],
    ['h1 trong bài', { type: 'doc', content: [{ type: 'heading', attrs: { level: 1 }, content: [] }] }],
    ['link javascript:', { type: 'doc', content: [p('x', [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }])] }],
    ['link //host', { type: 'doc', content: [p('x', [{ type: 'link', attrs: { href: '//evil.com' } }])] }],
    ['mark lạ', { type: 'doc', content: [p('x', [{ type: 'textStyle', attrs: { color: 'red' } }])] }],
    ['ảnh bằng URL', { type: 'doc', content: [{ type: 'image', attrs: { src: 'https://x/y.png' } }] }],
    ['bài rỗng', { type: 'doc', content: [] }],
    ['không phải doc', { type: 'paragraph' }],
  ])('từ chối %s', (_, doc) => {
    expect(tiptapDocSchema.safeParse(doc).success).toBe(false);
  });
});

describe('readingTime', () => {
  it('khoảng 200 từ mỗi phút, ít nhất 1', () => {
    const doc = (words: number) => tiptapDocSchema.parse({ type: 'doc', content: [p(Array(words).fill('từ').join(' '))] });
    expect(readingTime(doc(10))).toBe(1);
    expect(readingTime(doc(1000))).toBe(5);
  });
});
