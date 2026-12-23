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
    if (env.REVALIDATE_URL && !env.REVALIDATE_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['REVALIDATE_SECRET'],
        message: 'Bắt buộc khi có REVALIDATE_URL',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;
