import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { seedContent } from './content.seed.js';

// `pnpm db:seed`, hoặc trong Docker: `node dist/content/seed-cli.js`.
const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
try {
  const created = await seedContent(app.get(PrismaService));
  console.log(created ? `Đã tạo ${created} mục nội dung.` : 'Nội dung đã có sẵn, không tạo gì.');
} finally {
  await app.close();
}
