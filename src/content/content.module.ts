import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { MediaModule } from '../media/media.module.js';
import { RevalidateModule } from '../revalidate/revalidate.module.js';
import { AdminContentController, ContentController } from './content.controller.js';
import { ContentService } from './content.service.js';

@Module({
  imports: [PrismaModule, RevalidateModule, MediaModule],
  controllers: [ContentController, AdminContentController],
  providers: [ContentService],
})
export class ContentModule {}
