import { z } from 'zod';
import { validationErrors } from './validation.js';

describe('validationErrors', () => {
  const schema = z.object({
    title: z.string().min(1, 'Không được để trống'),
    paragraphs: z.array(z.string().min(1, 'Đoạn trống')),
  });

  it('ghép đường dẫn lồng nhau bằng dấu chấm và giữ lỗi đầu tiên của mỗi trường', () => {
    const result = schema.safeParse({ title: '', paragraphs: ['ok', ''] });
    expect(result.success).toBe(false);
    expect(validationErrors(result.error!.issues)).toEqual({
      title: 'Không được để trống',
      'paragraphs.1': 'Đoạn trống',
    });
  });

  it('dùng khoá "_" cho lỗi ở gốc', () => {
    const result = z.object({}).safeParse('not an object');
    expect(Object.keys(validationErrors(result.error!.issues))).toEqual(['_']);
  });
});
