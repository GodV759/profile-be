import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { AuthenticationModule } from '@nestjs/authentication';
import { AuthModule } from './auth/auth.module.js';
import { CacheControlInterceptor } from './common/cache-control.js';
import { ContentModule } from './content/content.module.js';
import { RateLimitModule } from './common/rate-limit.module.js';
import { createValidationPipe } from './common/validation.js';
import { envSchema, type Env } from './config/env.js';
import { HealthModule } from './health/health.module.js';
import { ObserveModule } from './observe.js';
import { PhotosModule } from './photos/photos.module.js';
import { PostsModule } from './posts/posts.module.js';

@Module({
  imports: [
    // Observe chỉ bật ở production khi đã có key; tắt thì không ghi và không gửi gì.
    // Đọc process.env lúc import: ở production biến môi trường có sẵn trong container.
    ObserveModule.forRoot({
      enabled: process.env.NODE_ENV === 'production' && Boolean(process.env.OBSERVE_APP_KEY),
      appKey: process.env.OBSERVE_APP_KEY ?? '',
      appSecret: process.env.OBSERVE_APP_SECRET ?? '',
      serviceId: 'profile-be',
      http: { ignore: ['/health', '/ready'] },
    }),
    ConfigModule.forRoot({ isGlobal: true, validationSchema: envSchema }),
    // Guard đăng nhập toàn cục: mọi route cần đăng nhập, trừ route gắn @Public().
    AuthenticationModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        session: {
          absoluteTtl: '7d',
          idleTtl: '1d',
          trustedOrigins: [config.get('SITE_URL', { infer: true })],
          cookie: { secure: config.get('SESSION_COOKIE_SECURE', { infer: true }) },
          metadata: (request) => ({
            userAgent: String(request.headers['user-agent'] ?? '').slice(0, 200),
            ip: request.ip,
          }),
        },
      }),
    }),
    AuthModule,
    // Sau AuthenticationModule, để giới hạn request đếm theo admin đã đăng nhập.
    RateLimitModule,
    HealthModule,
    ContentModule,
    PhotosModule,
    PostsModule,
  ],
  providers: [
    { provide: APP_PIPE, useFactory: createValidationPipe },
    { provide: APP_INTERCEPTOR, useClass: CacheControlInterceptor },
  ],
})
export class AppModule {}
