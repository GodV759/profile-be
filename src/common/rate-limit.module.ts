import { timingSafeEqual } from 'node:crypto';
import { type ExecutionContext, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { Request } from 'express';
import type { Env } from '../config/env.js';

export const INTERNAL_KEY_HEADER = 'x-internal-key';

/** So sánh hằng thời gian, để thời gian trả lời không lộ dần key. */
export function hasInternalKey(request: Request, expected: string | undefined): boolean {
  const given = request.headers[INTERNAL_KEY_HEADER];
  if (!expected || typeof given !== 'string') return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Phải được import SAU AuthenticationModule: guard toàn cục chạy theo thứ tự module,
 * nên khi tới đây `request.user` đã có và admin được đếm theo tài khoản, không theo IP.
 */
@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const internalKey = config.get('API_INTERNAL_KEY', { infer: true });
        return {
          throttlers: [{ ttl: 60_000, limit: config.get('PUBLIC_RATE_LIMIT', { infer: true }) }],
          getTracker: (req: Record<string, any>) => (req.user ? `user:${req.user.id}` : `ip:${req.ip}`),
          // Next gọi từ server (lúc build, khi cập nhật trang) dùng chung một IP: bỏ qua giới hạn.
          skipIf: (context: ExecutionContext) =>
            hasInternalKey(context.switchToHttp().getRequest<Request>(), internalKey),
        };
      },
    }),
  ],
  providers: [ThrottlerGuard, { provide: APP_GUARD, useExisting: ThrottlerGuard }],
})
export class RateLimitModule {}
