import { z } from 'zod';

/**
 * Nội dung bài blog: JSON của Tiptap, chỉ với các node và mark mà trang công khai biết
 * render. Thuộc tính lạ bị bỏ đi (zod `object` không giữ key thừa); node hay mark lạ thì
 * bị từ chối. Ảnh không lưu URL để hiển thị: chỉ `mediaId`, trang lấy URL từ thư viện.
 */

const MAX_TEXT = 20_000;

/** http(s), mailto, đường dẫn trong trang hoặc neo. Không `javascript:` hay `data:`. */
const href = z
  .string()
  .max(2000)
  .refine((v) => /^(https?:\/\/|mailto:|\/(?!\/)|#)/i.test(v.trim()), 'Liên kết không hợp lệ');

const mark = z.discriminatedUnion('type', [
  z.object({ type: z.literal('bold') }),
  z.object({ type: z.literal('italic') }),
  z.object({ type: z.literal('strike') }),
  z.object({ type: z.literal('underline') }),
  z.object({ type: z.literal('code') }),
  z.object({ type: z.literal('link'), attrs: z.object({ href }) }),
]);

const text = z.object({
  type: z.literal('text'),
  text: z.string().min(1).max(MAX_TEXT),
  marks: z.array(mark).max(6).optional(),
});
const hardBreak = z.object({ type: z.literal('hardBreak') });
const inline = z.discriminatedUnion('type', [text, hardBreak]);

const paragraph = z.object({ type: z.literal('paragraph'), content: z.array(inline).max(500).optional() });
const heading = z.object({
  type: z.literal('heading'),
  /** `<h1>` là tiêu đề bài: trong bài chỉ có `<h2>`, `<h3>`. */
  attrs: z.object({ level: z.union([z.literal(2), z.literal(3)]) }),
  content: z.array(inline).max(200).optional(),
});
const codeBlock = z.object({
  type: z.literal('codeBlock'),
  attrs: z.object({ language: z.string().max(30).regex(/^[a-z0-9+#-]*$/i).nullable().optional() }).optional(),
  content: z.array(z.object({ type: z.literal('text'), text: z.string().min(1).max(MAX_TEXT) })).max(1).optional(),
});
const horizontalRule = z.object({ type: z.literal('horizontalRule') });
const image = z.object({
  type: z.literal('image'),
  attrs: z.object({
    mediaId: z.string().regex(/^[a-z0-9]{1,40}$/, 'Ảnh không hợp lệ'),
    alt: z.string().max(300).nullable().optional(),
    /** Chú thích dưới ảnh (`<figcaption>`). */
    caption: z.string().max(500).nullable().optional(),
  }),
});

export type TiptapBlock =
  | z.infer<typeof paragraph>
  | z.infer<typeof heading>
  | z.infer<typeof codeBlock>
  | z.infer<typeof horizontalRule>
  | z.infer<typeof image>
  | { type: 'blockquote'; content: TiptapBlock[] }
  | { type: 'bulletList'; content: { type: 'listItem'; content: TiptapBlock[] }[] }
  | { type: 'orderedList'; attrs?: { start?: number }; content: { type: 'listItem'; content: TiptapBlock[] }[] };

const block: z.ZodType<TiptapBlock> = z.lazy(() =>
  z.discriminatedUnion('type', [paragraph, heading, codeBlock, horizontalRule, image, blockquote, bulletList, orderedList]),
);
const listItem = z.object({ type: z.literal('listItem'), content: z.array(block).min(1).max(50) });
const blockquote = z.object({ type: z.literal('blockquote'), content: z.array(block).min(1).max(100) });
const bulletList = z.object({ type: z.literal('bulletList'), content: z.array(listItem).min(1).max(200) });
const orderedList = z.object({
  type: z.literal('orderedList'),
  attrs: z.object({ start: z.number().int().min(0).max(100_000).optional() }).optional(),
  content: z.array(listItem).min(1).max(200),
});

export const tiptapDocSchema = z.object({
  type: z.literal('doc'),
  content: z.array(block).min(1, 'Bài chưa có nội dung').max(2000),
});
export type TiptapDoc = z.infer<typeof tiptapDocSchema>;

type AnyNode = { type: string; text?: string; content?: AnyNode[]; attrs?: Record<string, unknown> };

function walk(node: AnyNode, visit: (node: AnyNode) => void) {
  visit(node);
  for (const child of node.content ?? []) walk(child, visit);
}

/** Id các ảnh trong bài, theo thứ tự xuất hiện, không trùng. */
export function imageIds(doc: TiptapDoc): string[] {
  const ids: string[] = [];
  walk(doc as AnyNode, (n) => {
    if (n.type === 'image' && typeof n.attrs?.mediaId === 'string' && !ids.includes(n.attrs.mediaId)) {
      ids.push(n.attrs.mediaId);
    }
  });
  return ids;
}

/** Số phút đọc, khoảng 200 từ mỗi phút, ít nhất 1. */
export function readingTime(doc: TiptapDoc): number {
  let words = 0;
  walk(doc as AnyNode, (n) => {
    if (n.text) words += n.text.split(/\s+/).filter(Boolean).length;
  });
  return Math.max(1, Math.round(words / 200));
}
