import sharp from 'sharp';

/**
 * Các cỡ ảnh tạo ra (chiều rộng, px). Ảnh nhỏ hơn thì dừng ở cỡ gốc, không phóng to.
 * 320 cho ảnh hiện nhỏ (avatar 220 px, ảnh thu nhỏ trong admin): với ảnh động, đó là
 * khác biệt giữa vài MB và hơn 10 MB.
 */
export const WIDTHS = [320, 640, 1080, 2048] as const;
const MAX_WIDTH = WIDTHS[WIDTHS.length - 1];

export const PIXEL_LIMITS = {
  /** Chặn ảnh "bom giải nén" (kích thước khai báo khổng lồ trong file nhỏ): pixel của một khung. */
  frame: 60_000_000,
  /**
   * Tổng pixel của mọi khung (ảnh động), giới hạn thời gian và bộ nhớ khi xử lý. Một GIF
   * 614×820 với 180 khung là 90 triệu pixel: khoảng 10 giây và 200 MB RAM cho mỗi cỡ.
   */
  total: 250_000_000,
};

/** Lỗi do chính file ảnh (không phải do hệ thống); thông báo hiện cho admin. */
export class ImageRejectedError extends Error {}

export interface ProcessedVariant {
  width: number;
  height: number;
  body: Buffer;
}

export interface ProcessedImage {
  /** Kích thước sau khi xoay theo EXIF, của một khung hình nếu là ảnh động. */
  width: number;
  height: number;
  animated: boolean;
  /** Từ nhỏ tới lớn. */
  variants: ProcessedVariant[];
  /** Ảnh WebP rất nhỏ dạng data URL, hiện mờ trong lúc chờ ảnh thật. */
  blurDataUrl: string;
}

/** Những chiều rộng cần tạo cho ảnh rộng `width` px. */
export function variantWidths(width: number): number[] {
  const top = Math.min(width, MAX_WIDTH);
  return [...WIDTHS.filter((w) => w < top), top];
}

/**
 * Tạo các cỡ WebP của một ảnh. Xoay theo EXIF rồi bỏ toàn bộ metadata (EXIF, GPS, XMP):
 * sharp không chép metadata sang ảnh ra trừ khi được yêu cầu. Ảnh động (GIF, WebP) giữ
 * chuyển động. Chạy trên thread pool của libvips, không chặn event loop.
 */
export async function processImage(input: Buffer, limits = PIXEL_LIMITS): Promise<ProcessedImage> {
  // Đọc header trước (không giải nén) để kiểm tra kích thước theo từng khung, vì
  // `limitInputPixels` của sharp tính tổng mọi khung của ảnh động.
  const meta = await sharp(input, { animated: true, limitInputPixels: false }).metadata();
  const pages = meta.pages ?? 1;
  const animated = pages > 1;
  // Ảnh động: `height` là tổng các khung, `pageHeight` là một khung. EXIF xoay 90° thì đổi chiều.
  const frameHeight = animated ? (meta.pageHeight ?? meta.height) : meta.height;
  const framePixels = meta.width * frameHeight;
  if (framePixels > limits.frame) throw new ImageRejectedError('Ảnh quá lớn (tối đa 60 megapixel)');
  if (framePixels * pages > limits.total) {
    throw new ImageRejectedError('Ảnh động quá dài hoặc quá lớn: hãy giảm số khung hoặc kích thước');
  }
  const image = sharp(input, { animated: true, limitInputPixels: limits.total, failOn: 'error' });
  const swap = !animated && (meta.orientation ?? 1) >= 5;
  const width = swap ? frameHeight : meta.width;
  const height = swap ? meta.width : frameHeight;
  if (!width || !height) throw new Error('Không đọc được kích thước ảnh');

  const widths = variantWidths(width);
  const variants: ProcessedVariant[] = [];
  for (const w of widths) {
    // Cỡ lớn nhất của ảnh tĩnh nét hơn (xem toàn màn hình). Ảnh động thì không: quality 88
    // làm file to gần gấp đôi 75.
    const quality = animated ? 75 : w === widths[widths.length - 1] ? 88 : 80;
    const body = await image
      .clone()
      .rotate()
      .resize({ width: w, withoutEnlargement: true })
      .webp({ quality, effort: 4 })
      .toBuffer();
    variants.push({ width: w, height: Math.max(1, Math.round((height * w) / width)), body });
  }

  // Chỉ khung đầu, nhỏ tới mức nằm gọn trong JSON của trang (vài trăm byte).
  const blur = await sharp(input, { pages: 1, limitInputPixels: limits.frame })
    .rotate()
    .resize({ width: 16, height: 16, fit: 'inside' })
    .webp({ quality: 50 })
    .toBuffer();

  return { width, height, animated, variants, blurDataUrl: `data:image/webp;base64,${blur.toString('base64')}` };
}
