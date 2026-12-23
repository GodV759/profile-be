import { type CanActivate, type ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import type { Env } from '../config/env.js';
import { hasInternalKey } from './rate-limit.module.js';

/** Chỉ server Next (có `X-Internal-Key`) được gọi route này. Dùng cùng `@Public()`. */
@Injectable()
export class InternalKeyGuard implements CanActivate {
  constructor(private readonly config: ConfigService<Env, true>) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (hasInternalKey(request, this.config.get('API_INTERNAL_KEY', { infer: true }))) return true;
    throw new ForbiddenException();
  }
}
