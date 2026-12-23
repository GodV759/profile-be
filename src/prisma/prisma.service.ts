import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import type { Env } from '../config/env.js';

/**
 * Prisma Client duy nhất của app: mỗi client mở một pool kết nối riêng,
 * nên không tạo `new PrismaClient()` ở nơi khác.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor(config: ConfigService<Env, true>) {
    const url = new URL(config.get('DATABASE_URL', { infer: true }));
    // `?schema=` là cú pháp của Prisma CLI; node-postgres không hiểu nên chuyển sang option của adapter.
    const schema = url.searchParams.get('schema') ?? undefined;
    url.searchParams.delete('schema');
    super({ adapter: new PrismaPg({ connectionString: url.toString() }, { schema }) });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
