import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { z } from 'zod';
import { PublicCache } from '../common/cache-control.js';
import { InternalKeyGuard } from '../common/internal-key.guard.js';
import { apiErrorSchema } from '../common/openapi-schemas.js';
import { LOCALES, type Locale } from '../content/content.schemas.js';
import {
  adminPostPageSchema,
  adminPostSchema,
  publicListQuery,
  type PublicListQuery,
  publicPostPageSchema,
  publicPostSchema,
  redirectSchema,
  type SavePost,
  savePostSchema,
  slugListSchema,
} from './posts.schemas.js';
import { PostsService } from './posts.service.js';

const localeQuery = { schema: z.enum(LOCALES).default('en') };
const NOT_FOUND = { description: 'Không có bài này', standardSchema: apiErrorSchema };
const INVALID = { description: 'Dữ liệu không hợp lệ', standardSchema: apiErrorSchema };
const SLUG_TAKEN = { description: 'Slug đã có bài khác dùng', standardSchema: apiErrorSchema };
const withRevalidated = adminPostSchema.extend({ revalidated: z.boolean() });

/** Bài đã đăng, mới nhất trước. */
@ApiTags('posts')
@Public()
@PublicCache()
@Controller('posts')
export class PostsController {
  constructor(private readonly posts: PostsService) {}

  @Get()
  @ApiOkResponse({ standardSchema: publicPostPageSchema })
  @ApiBadRequestResponse(INVALID)
  list(@Query({ schema: publicListQuery }) query: PublicListQuery) {
    return this.posts.publicPage(query);
  }

  /** Cho sitemap. */
  @Get('slugs')
  @ApiOkResponse({ standardSchema: slugListSchema })
  slugs() {
    return this.posts.slugs();
  }

  /** Slug cũ trả `{ redirectTo }`: trang chuyển hướng 308 sang slug đó. */
  @Get(':slug')
  @ApiOkResponse({ standardSchema: z.union([publicPostSchema, redirectSchema]) })
  @ApiNotFoundResponse(NOT_FOUND)
  get(@Param('slug') slug: string, @Query('locale', localeQuery) locale: Locale) {
    return this.posts.publicPost(slug, locale);
  }
}

/** Bản nháp cho chế độ xem trước của Next; chỉ server Next gọi được. */
@ApiTags('posts')
@Public()
@UseGuards(InternalKeyGuard)
@Controller('posts')
export class PostPreviewController {
  constructor(private readonly posts: PostsService) {}

  @Get(':slug/preview')
  @ApiOkResponse({ standardSchema: publicPostSchema })
  @ApiForbiddenResponse({ description: 'Thiếu X-Internal-Key', standardSchema: apiErrorSchema })
  @ApiNotFoundResponse(NOT_FOUND)
  preview(@Param('slug') slug: string, @Query('locale', localeQuery) locale: Locale) {
    return this.posts.preview(slug, locale);
  }
}

@ApiTags('admin')
@ApiCookieAuth()
@Controller('admin/posts')
export class AdminPostsController {
  constructor(private readonly posts: PostsService) {}

  /** Mọi bài, cả bản nháp, mới tạo trước. */
  @Get()
  @ApiOkResponse({ standardSchema: adminPostPageSchema })
  list(@Query({ schema: z.object({ cursor: z.string().max(200).optional(), limit: z.coerce.number().int().min(1).max(100).default(30) }) }) query: { cursor?: string; limit: number }) {
    return this.posts.adminPage(query.cursor, query.limit);
  }

  @Post()
  @ApiCreatedResponse({ standardSchema: adminPostSchema })
  @ApiBadRequestResponse(INVALID)
  @ApiConflictResponse(SLUG_TAKEN)
  create(@Body({ schema: savePostSchema }) body: SavePost) {
    return this.posts.create(body);
  }

  @Get(':id')
  @ApiOkResponse({ standardSchema: adminPostSchema })
  @ApiNotFoundResponse(NOT_FOUND)
  get(@Param('id') id: string) {
    return this.posts.get(id);
  }

  @Put(':id')
  @ApiOkResponse({ standardSchema: adminPostSchema })
  @ApiBadRequestResponse(INVALID)
  @ApiNotFoundResponse(NOT_FOUND)
  @ApiConflictResponse(SLUG_TAKEN)
  update(@Param('id') id: string, @Body({ schema: savePostSchema }) body: SavePost) {
    return this.posts.update(id, body);
  }

  @Post(':id/publish')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ standardSchema: withRevalidated })
  @ApiNotFoundResponse(NOT_FOUND)
  publish(@Param('id') id: string) {
    return this.posts.publish(id);
  }

  @Post(':id/unpublish')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ standardSchema: withRevalidated })
  @ApiNotFoundResponse(NOT_FOUND)
  unpublish(@Param('id') id: string) {
    return this.posts.unpublish(id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @ApiNotFoundResponse(NOT_FOUND)
  remove(@Param('id') id: string) {
    return this.posts.remove(id);
  }
}
