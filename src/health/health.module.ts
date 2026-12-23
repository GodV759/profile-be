import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { PrismaModule } from '../prisma/prisma.module.js';
import { DatabaseHealthIndicator, HealthController } from './health.controller.js';

@Module({
  // Khi nhận SIGTERM, /ready trả 503 trong 1 giây trước khi tắt, để proxy ngừng gửi request tới.
  imports: [TerminusModule.forRoot({ gracefulShutdownTimeoutMs: 1000 }), PrismaModule],
  controllers: [HealthController],
  providers: [DatabaseHealthIndicator],
})
export class HealthModule {}
