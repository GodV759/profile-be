import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put, Query } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { z } from 'zod';
import { PublicCache } from '../common/cache-control.js';
import { apiErrorSchema } from '../common/openapi-schemas.js';
import { LOCALES, type Locale } from '../content/content.schemas.js';
import {
  adminListQuery,
  adminPhotoPageSchema,
  adminPhotoSchema,
  publicListQuery,
  type PublicListQuery,
  publicPhotoPageSchema,
  publicPhotoSchema,
  type SavePhoto,
  savePhotoSchema,
} from './photos.schemas.js';
import { PhotosService } from './photos.service.js';

const NOT_FOUND = { description: 'Không có bài này', standardSchema: apiErrorSchema };
const INVALID = { description: 'Dữ liệu không hợp lệ', standardSchema: apiErrorSchema };
const withRevalidated = adminPhotoSchema.extend({
  /** false khi chưa báo được Next; trang sẽ tự cập nhật sau tối đa một giờ. */
  revalidated: z.boolean(),
});

/** Các bài đã đăng, mới nhất trước. Bài không còn ảnh nào thì không hiện. */
@ApiTags('photos')
@Public()
@PublicCache()
@Controller('photos')
export class PhotosController {
  constructor(private readonly photos: PhotosService) {}

  @Get()
  @ApiOkResponse({ standardSchema: publicPhotoPageSchema })
  @ApiBadRequestResponse(INVALID)
  list(@Query({ schema: publicListQuery }) query: PublicListQuery) {
    return this.photos.publicPage(query);
  }

  @Get(':id')
  @ApiOkResponse({ standardSchema: publicPhotoSchema })
  @ApiNotFoundResponse(NOT_FOUND)
  get(@Param('id') id: string, @Query('locale', { schema: z.enum(LOCALES).default('en') }) locale: Locale) {
    return this.photos.publicPost(id, locale);
  }
}

@ApiTags('admin')
@ApiCookieAuth()
@Controller('admin/photos')
export class AdminPhotosController {
  constructor(private readonly photos: PhotosService) {}

  /** Mọi bài, cả bản nháp, mới tạo trước. */
  @Get()
  @ApiOkResponse({ standardSchema: adminPhotoPageSchema })
  list(@Query({ schema: adminListQuery }) query: { cursor?: string; limit: number }) {
    return this.photos.adminPage(query.cursor, query.limit);
  }

  @Post()
  @ApiCreatedResponse({ standardSchema: adminPhotoSchema })
  @ApiBadRequestResponse(INVALID)
  create(@Body({ schema: savePhotoSchema }) body: SavePhoto) {
    return this.photos.create(body);
  }

  @Get(':id')
  @ApiOkResponse({ standardSchema: adminPhotoSchema })
  @ApiNotFoundResponse(NOT_FOUND)
  get(@Param('id') id: string) {
    return this.photos.get(id);
  }

  @Put(':id')
  @ApiOkResponse({ standardSchema: adminPhotoSchema })
  @ApiBadRequestResponse(INVALID)
  @ApiNotFoundResponse(NOT_FOUND)
  update(@Param('id') id: string, @Body({ schema: savePhotoSchema }) body: SavePhoto) {
    return this.photos.update(id, body);
  }

  @Post(':id/publish')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ standardSchema: withRevalidated })
  @ApiBadRequestResponse({ description: 'Bài chưa có ảnh', standardSchema: apiErrorSchema })
  @ApiNotFoundResponse(NOT_FOUND)
  publish(@Param('id') id: string) {
    return this.photos.publish(id);
  }

  @Post(':id/unpublish')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ standardSchema: withRevalidated })
  @ApiNotFoundResponse(NOT_FOUND)
  unpublish(@Param('id') id: string) {
    return this.photos.unpublish(id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @ApiNotFoundResponse(NOT_FOUND)
  remove(@Param('id') id: string) {
    return this.photos.remove(id);
  }
}
