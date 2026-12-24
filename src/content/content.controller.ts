import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put, Query } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiCookieAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { z } from 'zod';
import { PublicCache } from '../common/cache-control.js';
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
    updatedAt: z.string(),
    content,
    media: z.record(z.string(), publicMediaSchema),
  });
}

const entrySchema = z.object({ content: z.unknown(), updatedAt: z.string() });

const NOT_FOUND = { description: 'Chưa có nội dung', standardSchema: apiErrorSchema };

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

  /** Lưu là lên trang. Body theo schema của key (xem GET /content/<key>). */
  @Put(':key/:locale')
  @ApiBody({ schema: { type: 'object' } })
  @ApiOkResponse({
    description: '`revalidated: false` khi chưa báo được Next; gọi lại /revalidate sau',
    standardSchema: entrySchema.extend({ revalidated: z.boolean() }),
  })
  @ApiBadRequestResponse({ description: 'Nội dung không hợp lệ', standardSchema: apiErrorSchema })
  @ApiNotFoundResponse({ description: 'Không có key hoặc locale này', standardSchema: apiErrorSchema })
  save(@Param('key') key: string, @Param('locale') locale: string, @Body() body: unknown) {
    return this.content.save(key, locale, body);
  }

  @Post(':key/revalidate')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ standardSchema: z.object({ revalidated: z.boolean() }) })
  revalidate(@Param('key') key: string) {
    return this.content.revalidate(key);
  }
}
