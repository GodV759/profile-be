import { ConsoleLogger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import type { Env } from './config/env.js';
import { configureApp } from './configure-app.js';
import { setupOpenApi } from './openapi/openapi.js';
import { ObserveInstrument } from './observe.js';

const production = process.env.NODE_ENV === 'production';

const app = await NestFactory.create<NestExpressApplication>(AppModule, {
  instrument: ObserveInstrument,
  // Production: log JSON ra stdout cho Docker thu; che các trường nhạy cảm.
  logger: new ConsoleLogger({
    json: production,
    colors: !production,
    logLevels: production ? ['log', 'warn', 'error', 'fatal'] : undefined,
    redact: ['password', 'passwordHash', 'authorization', 'cookie'],
  }),
});

configureApp(app);
app.enableShutdownHooks();
if (!production) setupOpenApi(app);

const server = app.getHttpServer();
server.keepAliveTimeout = 65_000; // lâu hơn thời gian giữ kết nối rảnh của proxy phía trước
server.headersTimeout = 66_000;

await app.listen(app.get(ConfigService<Env, true>).get('PORT', { infer: true }), '0.0.0.0');
