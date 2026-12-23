/**
 * Ghi tài liệu OpenAPI ra `openapi.json` để frontend sinh type (`npm run gen:api`).
 * Chạy: `pnpm openapi:export`. Không cần database: app được tạo nhưng không init.
 */
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

process.env.DATABASE_URL ??= 'postgresql://openapi-export@localhost/unused';
process.env.NODE_ENV ??= 'development';

const { NestFactory } = await import('@nestjs/core');
const { AppModule } = await import('../app.module.js');
const { buildOpenApiDocument } = await import('./openapi.js');

const app = await NestFactory.create(AppModule, { logger: ['error', 'warn'], abortOnError: false });
const document = buildOpenApiDocument(app);
const target = resolve(import.meta.dirname, '../../openapi.json');
await writeFile(target, `${JSON.stringify(document, null, 2)}\n`);
await app.close();
console.log(`Đã ghi ${target}`);
