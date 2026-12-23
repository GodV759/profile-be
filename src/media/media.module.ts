import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { RevalidateModule } from '../revalidate/revalidate.module.js';
import { AdminMediaController, LocalStorageController } from './media.controller.js';
import { MediaProcessor } from './media.processor.js';
import { MediaService } from './media.service.js';
import { MediaStorageModule } from './storage.js';

@Module({
  imports: [PrismaModule, RevalidateModule, MediaStorageModule],
  controllers: [AdminMediaController, LocalStorageController],
  providers: [MediaService, MediaProcessor],
  exports: [MediaService],
})
export class MediaModule {}
