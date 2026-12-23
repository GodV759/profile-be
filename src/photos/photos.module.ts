import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { RevalidateModule } from '../revalidate/revalidate.module.js';
import { AdminPhotosController, PhotosController } from './photos.controller.js';
import { PhotosService } from './photos.service.js';

@Module({
  imports: [PrismaModule, RevalidateModule, MediaModule],
  controllers: [PhotosController, AdminPhotosController],
  providers: [PhotosService],
})
export class PhotosModule {}
