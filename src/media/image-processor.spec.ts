import sharp from 'sharp';
import { processImage, variantWidths } from './image-processor.js';

/** JPEG 3000×2000 có EXIF xoay 90° (orientation 6), hãng máy và toạ độ GPS. */
async function phoneJpeg(): Promise<Buffer> {
  return sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#c33' } })
    .jpeg()
    .withMetadata({ orientation: 6 })
    .withExif({ IFD0: { Make: 'PhoneMaker' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '21/1 1/1 0/1' } })
    .toBuffer();
}

describe('variantWidths', () => {
  it('dừng ở cỡ gốc, không phóng to, tối đa 2048', () => {
    expect(variantWidths(300)).toEqual([300]);
    expect(variantWidths(320)).toEqual([320]);
    expect(variantWidths(1000)).toEqual([320, 640, 1000]);
    expect(variantWidths(2048)).toEqual([320, 640, 1080, 2048]);
    expect(variantWidths(5000)).toEqual([320, 640, 1080, 2048]);
  });
});

describe('processImage', () => {
  it('xoay theo EXIF, bỏ toàn bộ metadata và tạo các cỡ WebP', async () => {
    const input = await phoneJpeg();
    expect((await sharp(input).metadata()).exif).toBeDefined();

    const image = await processImage(input);

    // Đứng sau khi xoay: 2000×3000.
    expect([image.width, image.height]).toEqual([2000, 3000]);
    expect(image.animated).toBe(false);
    expect(image.variants.map((v) => v.width)).toEqual([320, 640, 1080, 2000]);
    for (const variant of image.variants) {
      const meta = await sharp(variant.body).metadata();
      expect(meta.format).toBe('webp');
      expect([meta.width, meta.height]).toEqual([variant.width, variant.height]);
      expect(meta.exif).toBeUndefined();
      expect(meta.xmp).toBeUndefined();
      expect(meta.orientation).toBeUndefined();
      expect(variant.body.includes('PhoneMaker')).toBe(false);
    }
    expect(image.blurDataUrl).toMatch(/^data:image\/webp;base64,/);
    expect(image.blurDataUrl.length).toBeLessThan(1000);
  });

  it('giữ chuyển động của GIF', async () => {
    const frames = await Promise.all(
      ['#f00', '#0f0', '#00f'].map((background) =>
        sharp({ create: { width: 800, height: 600, channels: 4, background } }).png().toBuffer(),
      ),
    );
    const gif = await sharp(frames, { join: { animated: true } }).gif({ delay: 100 }).toBuffer();

    const image = await processImage(gif);

    expect(image).toMatchObject({ width: 800, height: 600, animated: true });
    expect(image.variants.map((v) => [v.width, v.height])).toEqual([
      [320, 240],
      [640, 480],
      [800, 600],
    ]);
    const meta = await sharp(image.variants[1].body, { animated: true }).metadata();
    expect([meta.format, meta.pages, meta.pageHeight]).toEqual(['webp', 3, 480]);
  });

  it('giới hạn pixel theo từng khung, và tổng các khung của ảnh động', async () => {
    // Hai màu xen kẽ: bộ mã hoá GIF gộp các khung giống hệt nhau.
    const frames = await Promise.all(
      ['#000', '#fff'].map((background) =>
        sharp({ create: { width: 100, height: 100, channels: 3, background } }).png().toBuffer(),
      ),
    );
    const animation = await sharp(
      Array.from({ length: 10 }, (_, i) => frames[i % 2]),
      { join: { animated: true } },
    )
      .gif()
      .toBuffer();

    // 10 khung 100×100: mỗi khung 10 nghìn pixel, tổng 100 nghìn.
    await expect(processImage(animation, { frame: 20_000, total: 200_000 })).resolves.toMatchObject({
      animated: true,
      width: 100,
    });
    await expect(processImage(animation, { frame: 20_000, total: 50_000 })).rejects.toThrow('Ảnh động quá dài');
    await expect(processImage(animation, { frame: 5_000, total: 200_000 })).rejects.toThrow('Ảnh quá lớn');
  });

  it('báo lỗi với file không phải ảnh', async () => {
    await expect(processImage(Buffer.from('<html>not an image</html>'))).rejects.toThrow();
  });
});
