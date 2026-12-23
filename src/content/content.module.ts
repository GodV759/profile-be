import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { MediaModule } from '../media/media.module.js';
import { RevalidateModule } from '../revalidate/revalidate.module.js';
import { AdminContentController, ContentController, ContentPreviewController } from './content.controller.js';
import { ContentService } from './content.service.js';

@Module({
  imports: [PrismaModule, RevalidateModule, MediaModule],
  // ContentController trước: /content/home phải khớp trước /content/:key/preview.
  controllers: [ContentController, ContentPreviewController, AdminContentController],
  providers: [ContentService],
})
export class ContentModule {}
