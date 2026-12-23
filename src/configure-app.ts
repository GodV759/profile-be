import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Env } from './config/env.js';

/**
 * Cấu hình ở mức HTTP server, dùng chung cho main.ts và test e2e
 * (app trong test không chạy main.ts). Pipe và interceptor nằm trong AppModule.
 */
export function configureApp(app: NestExpressApplication): NestExpressApplication {
  const config = app.get(ConfigService<Env, true>);
  const siteUrl = config.get('SITE_URL', { infer: true });

  // Sau Caddy và mạng Docker: req.ip là IP thật của người dùng (từ X-Forwarded-For).
  app.set('trust proxy', config.get('TRUST_PROXY', { infer: true }));

  // Các header bảo mật mặc định như helmet 8, kèm CSP. Swagger UI ở /docs (chỉ khi dev) cần script inline.
  app.useSecurityHeaders(
    config.get('NODE_ENV', { infer: true }) === 'production' ? {} : { contentSecurityPolicy: false },
  );

  // Chặn request thay đổi dữ liệu đến từ site khác (dựa trên Sec-Fetch-Site / Origin).
  app.enableCsrfProtection({ trustedOrigins: [siteUrl] });
  app.enableCors({ origin: [siteUrl], credentials: true });

  // Nội dung blog dạng JSON có thể lớn hơn mặc định 100 KB.
  app.useBodyParser('json', { limit: '1mb' });
  return app;
}
