import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { RevalidateModule } from '../revalidate/revalidate.module.js';
import { AdminPostsController, PostPreviewController, PostsController } from './posts.controller.js';
import { PostsService } from './posts.service.js';

@Module({
  imports: [PrismaModule, RevalidateModule, MediaModule],
  // PostsController trước: /posts/slugs phải khớp trước /posts/:slug.
  controllers: [PostsController, PostPreviewController, AdminPostsController],
  providers: [PostsService],
})
export class PostsModule {}
