import { z } from 'zod';

const booleanString = z.stringbool();

/**
 * Biến môi trường, kiểm tra một lần lúc khởi động: thiếu hoặc sai là app dừng ngay,
 * không đợi tới request đầu tiên cần đến.
 */
export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),

    /** Kết nối cho ứng dụng (production: chuỗi Neon có pooler). */
    DATABASE_URL: z.string().url(),

    /** Origin của frontend Next: trustedOrigins, CORS, CSRF. */
    SITE_URL: z.string().url().default('http://localhost:3000'),

    /**
     * `false` chỉ dành cho stack chạy HTTP trên host khác localhost (local-full ở :8080).
     * Trình duyệt chấp nhận cookie Secure từ http://localhost.
     */
    SESSION_COOKIE_SECURE: booleanString.default(true),

    /** Giá trị cho `trust proxy` của Express. Mặc định tin các IP nội bộ (mạng Docker). */
    TRUST_PROXY: z.string().default('loopback, uniquelocal'),

    /** Next gọi từ server gửi kèm header `X-Internal-Key` để không bị giới hạn request. */
    API_INTERNAL_KEY: z.string().min(32).optional(),

    /** Số request mỗi phút mỗi IP cho route công khai. */
    PUBLIC_RATE_LIMIT: z.coerce.number().int().positive().default(300),
    /** Số lần đăng nhập mỗi 15 phút mỗi IP. */
    SIGN_IN_RATE_LIMIT: z.coerce.number().int().positive().default(5),

    /**
     * Route của Next xoá cache theo tag khi nội dung được đăng
     * (production: http://web:3000/api/revalidate). Bỏ trống thì không gọi.
     */
    REVALIDATE_URL: z.string().url().optional(),
    /** Gửi trong header `X-Revalidate-Secret`; Next có cùng giá trị. */
    REVALIDATE_SECRET: z.string().min(32).optional(),

    /**
     * Nơi lưu ảnh: `local` (thư mục trên máy, khi viết code và ở local-full) hoặc
     * `s3` (Cloudflare R2 ở production).
     */
    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    /** Thư mục của `local`: `originals/` và `public/` nằm trong đó. */
    STORAGE_LOCAL_ROOT: z.string().default('storage'),
    /**
     * Ký URL upload và đọc file của `local` (Nest tự phục vụ thay cho R2).
     * Ít nhất 32 ký tự; bắt buộc ở production khi STORAGE_DRIVER=local (khi dev có khoá mặc định).
     */
    STORAGE_SIGNING_KEY: z.string().min(32).optional(),
    /**
     * URL mà trình duyệt thấy, của route nhận upload (`local`). Mặc định đi qua Next:
     * `${SITE_URL}/api/storage/originals`.
     */
    UPLOAD_URL: z.string().url().optional(),
    /**
     * Gốc URL công khai của các cỡ ảnh. `local`: route /files của Nest, mặc định
     * `http://localhost:4000/files` (local-full: `http://localhost:8080/api/files`).
     * `s3`: domain của bucket public, ví dụ `https://media.example.com`.
     */
    MEDIA_PUBLIC_URL: z.string().url().optional(),

    /** R2: `https://<account id>.r2.cloudflarestorage.com`. Khoá lấy từ AWS_ACCESS_KEY_ID và AWS_SECRET_ACCESS_KEY. */
    R2_ENDPOINT: z.string().url().optional(),
    R2_BUCKET_ORIGINALS: z.string().optional(),
    R2_BUCKET_PUBLIC: z.string().optional(),

    /** Kích thước tối đa của ảnh gốc, byte. Mặc định 25 MB. */
    MEDIA_MAX_BYTES: z.coerce.number().int().positive().default(25 * 1024 * 1024),
    /** Số ảnh xử lý cùng lúc. 1 trên VPS 2 vCPU, để xử lý ảnh không làm chậm Next. */
    IMAGE_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(1),

    OBSERVE_APP_KEY: z.string().optional(),
    OBSERVE_APP_SECRET: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && !env.API_INTERNAL_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['API_INTERNAL_KEY'],
        message: 'Bắt buộc khi NODE_ENV=production',
      });
    }
    if (env.NODE_ENV === 'production' && env.STORAGE_DRIVER === 'local' && !env.STORAGE_SIGNING_KEY) {
      ctx.addIssue({ code: 'custom', path: ['STORAGE_SIGNING_KEY'], message: 'Bắt buộc ở production khi STORAGE_DRIVER=local' });
    }
    if (env.STORAGE_DRIVER === 's3') {
      for (const name of ['R2_ENDPOINT', 'R2_BUCKET_ORIGINALS', 'R2_BUCKET_PUBLIC', 'MEDIA_PUBLIC_URL'] as const) {
        if (!env[name]) ctx.addIssue({ code: 'custom', path: [name], message: 'Bắt buộc khi STORAGE_DRIVER=s3' });
      }
    }
    if (env.REVALIDATE_URL && !env.REVALIDATE_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['REVALIDATE_SECRET'],
        message: 'Bắt buộc khi có REVALIDATE_URL',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;
