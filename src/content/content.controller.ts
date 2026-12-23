import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { z } from 'zod';
import { PublicCache } from '../common/cache-control.js';
import { InternalKeyGuard } from '../common/internal-key.guard.js';
import { apiErrorSchema } from '../common/openapi-schemas.js';
import {
  aboutSchema,
  CONTENT_KEYS,
  garageSchema,
  homeSchema,
  LOCALES,
  type Locale,
  profileSchema,
} from './content.schemas.js';
import { ContentService } from './content.service.js';
import { publicMediaSchema } from '../media/media.schemas.js';

const localeQuery = { schema: z.enum(LOCALES).default('en') };

/** Body trả về của route công khai, với `content` theo schema của key. */
function published<T extends z.ZodType>(content: T) {
  return z.object({
    locale: z.string(),
    fallback: z.boolean(),
    publishedAt: z.string(),
    content,
    media: z.record(z.string(), publicMediaSchema),
  });
}

const entrySchema = z.object({
  draft: z.unknown(),
  published: z.unknown(),
  updatedAt: z.string(),
  publishedAt: z.string().nullable(),
});

const NOT_FOUND = { description: 'Chưa được đăng', standardSchema: apiErrorSchema };

/** Nội dung đã đăng, cho trang công khai. Mỗi key một route để frontend có kiểu đúng. */
@ApiTags('content')
@Public()
@PublicCache()
@Controller('content')
export class ContentController {
  constructor(private readonly content: ContentService) {}

  @Get('home')
  @ApiOkResponse({ standardSchema: published(homeSchema) })
  @ApiNotFoundResponse(NOT_FOUND)
  home(@Query('locale', localeQuery) locale: Locale) {
    return this.content.published('home', locale);
  }

  @Get('about')
  @ApiOkResponse({ standardSchema: published(aboutSchema) })
  @ApiNotFoundResponse(NOT_FOUND)
  about(@Query('locale', localeQuery) locale: Locale) {
    return this.content.published('about', locale);
  }

  @Get('garage')
  @ApiOkResponse({ standardSchema: published(garageSchema) })
  @ApiNotFoundResponse(NOT_FOUND)
  garage(@Query('locale', localeQuery) locale: Locale) {
    return this.content.published('garage', locale);
  }

  /**
   * Không theo ngôn ngữ: mạng xã hội, GitHub, danh sách công nghệ, ảnh đại diện.
   * `locale` chỉ chọn ngôn ngữ cho alt của ảnh.
   */
  @Get('profile')
  @ApiOkResponse({ standardSchema: published(profileSchema) })
  @ApiNotFoundResponse(NOT_FOUND)
  profile(@Query('locale', localeQuery) locale: Locale) {
    return this.content.published('profile', locale);
  }
}

/**
 * Bản nháp cho chế độ xem trước của Next. Chỉ server Next gọi được (X-Internal-Key);
 * Next chỉ bật xem trước cho admin đã đăng nhập. Không bao giờ được cache.
 */
@ApiTags('content')
@Public()
@UseGuards(InternalKeyGuard)
@Controller('content')
export class ContentPreviewController {
  constructor(private readonly content: ContentService) {}

  @Get(':key/preview')
  @ApiOkResponse({ standardSchema: published(z.unknown()) })
  @ApiForbiddenResponse({ description: 'Thiếu X-Internal-Key', standardSchema: apiErrorSchema })
  @ApiNotFoundResponse(NOT_FOUND)
  preview(@Param('key') key: string, @Query('locale', localeQuery) locale: Locale) {
    return this.content.preview(key, locale);
  }
}

@ApiTags('admin')
@ApiCookieAuth()
@Controller('admin/content')
export class AdminContentController {
  constructor(private readonly content: ContentService) {}

  @Get(':key')
  @ApiOkResponse({
    standardSchema: z.object({
      key: z.enum(CONTENT_KEYS),
      localized: z.boolean(),
      locales: z.array(z.string()),
      entries: z.record(z.string(), entrySchema.nullable()),
    }),
  })
  @ApiNotFoundResponse({ description: 'Không có key này', standardSchema: apiErrorSchema })
  get(@Param('key') key: string) {
    return this.content.forAdmin(key);
  }

  /** Body theo schema của key (xem GET /content/<key>). */
  @Put(':key/:locale')
  @ApiBody({ schema: { type: 'object' } })
  @ApiOkResponse({ standardSchema: entrySchema })
  @ApiBadRequestResponse({ description: 'Nội dung không hợp lệ', standardSchema: apiErrorSchema })
  @ApiNotFoundResponse({ description: 'Không có key hoặc locale này', standardSchema: apiErrorSchema })
  saveDraft(@Param('key') key: string, @Param('locale') locale: string, @Body() body: unknown) {
    return this.content.saveDraft(key, locale, body);
  }

  @Post(':key/publish')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    description: '`revalidated: false` khi chưa báo được Next; gọi lại /revalidate sau',
    standardSchema: z.object({ publishedAt: z.string(), revalidated: z.boolean() }),
  })
  @ApiNotFoundResponse({ description: 'Chưa có bản nháp', standardSchema: apiErrorSchema })
  publish(@Param('key') key: string) {
    return this.content.publish(key);
  }

  @Post(':key/revalidate')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ standardSchema: z.object({ revalidated: z.boolean() }) })
  revalidate(@Param('key') key: string) {
    return this.content.revalidate(key);
  }
}
