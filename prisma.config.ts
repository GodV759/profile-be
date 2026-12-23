// Cấu hình cho Prisma CLI (migrate, generate, studio). Ứng dụng không đọc file này.
// Prisma 7 không tự đọc .env nên nạp bằng dotenv; thiếu file .env thì bỏ qua.
import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // Migration chạy qua kết nối trực tiếp (Neon khuyên không đi qua pooler).
    // `prisma generate` không cần URL nên để trống được, ví dụ lúc build image.
    url: process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL,
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL,
  },
});
