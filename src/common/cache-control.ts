import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';
import { type Observable, tap } from 'rxjs';

const PUBLIC_CACHE = 'cache-control:public';

/** Route công khai có thể cache: CDN và trình duyệt giữ 60 giây, dùng bản cũ thêm 5 phút khi đang lấy bản mới. */
export const PublicCache = () => SetMetadata(PUBLIC_CACHE, true);

const PUBLIC_VALUE = 'public, max-age=60, stale-while-revalidate=300';

/**
 * Mặc định mọi response là `no-store` (dữ liệu admin, phiên đăng nhập).
 * Chỉ route gắn `@PublicCache()` mới được cache, và chỉ khi trả về thành công.
 */
@Injectable()
export class CacheControlInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const response = context.switchToHttp().getResponse<Response>();
    const cacheable = this.reflector.getAllAndOverride<boolean>(PUBLIC_CACHE, [context.getHandler(), context.getClass()]);
    response.setHeader('Cache-Control', 'no-store');
    return next.handle().pipe(
      tap(() => {
        if (cacheable && !response.headersSent) response.setHeader('Cache-Control', PUBLIC_VALUE);
      }),
    );
  }
}
