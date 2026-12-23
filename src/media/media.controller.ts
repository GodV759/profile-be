import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Public } from '@nestjs/authentication';
import { InjectDisk, receiveSignedUpload, serveFile, StorageDisk } from '@nestjs/storage';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiExcludeController,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import type { Env } from '../config/env.js';
import { apiErrorSchema } from '../common/openapi-schemas.js';
import { IMMUTABLE } from './media.processor.js';
import {
  adminMediaSchema,
  type CreateUpload,
  createUploadResultSchema,
  createUploadSchema,
  listQuerySchema,
  mediaPageSchema,
  type UpdateMedia,
  updateMediaSchema,
} from './media.schemas.js';
import { MediaService } from './media.service.js';
import { ORIGINALS, PUBLIC } from './storage.js';

const NOT_FOUND = { description: 'Không có ảnh này', standardSchema: apiErrorSchema };
const CONFLICT = { description: 'Ảnh không ở trạng thái phù hợp', standardSchema: apiErrorSchema };

/**
 * Thư viện ảnh. Upload gồm hai bước: `POST uploads` lấy URL có chữ ký, trình duyệt `PUT`
 * file lên đó, rồi `POST :id/complete`. Sau đó ảnh được xử lý nền: hỏi lại tới khi `ready`.
 */
@ApiTags('admin')
@ApiCookieAuth()
@Controller('admin/media')
export class AdminMediaController {
  constructor(private readonly media: MediaService) {}

  @Get()
  @ApiOkResponse({ standardSchema: mediaPageSchema })
  list(@Query({ schema: listQuerySchema }) query: { cursor?: string; limit: number }) {
    return this.media.list(query.cursor, query.limit);
  }

  @Post('uploads')
  @ApiCreatedResponse({ standardSchema: createUploadResultSchema })
  @ApiBadRequestResponse({ description: 'Loại hoặc cỡ file không nhận', standardSchema: apiErrorSchema })
  createUpload(@Body({ schema: createUploadSchema }) body: CreateUpload) {
    return this.media.createUpload(body);
  }

  @Get(':id')
  @ApiOkResponse({ standardSchema: adminMediaSchema })
  @ApiNotFoundResponse(NOT_FOUND)
  get(@Param('id') id: string) {
    return this.media.get(id);
  }

  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ description: 'Đã xếp hàng xử lý (`processing`)', standardSchema: adminMediaSchema })
  @ApiBadRequestResponse({ description: 'File không phải ảnh đã khai; bản ghi bị xoá', standardSchema: apiErrorSchema })
  @ApiNotFoundResponse(NOT_FOUND)
  @ApiConflictResponse(CONFLICT)
  complete(@Param('id') id: string) {
    return this.media.complete(id);
  }

  @Patch(':id')
  @ApiOkResponse({ standardSchema: adminMediaSchema })
  @ApiNotFoundResponse(NOT_FOUND)
  update(@Param('id') id: string, @Body({ schema: updateMediaSchema }) body: UpdateMedia) {
    return this.media.update(id, body);
  }

  @Post(':id/retry')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ standardSchema: adminMediaSchema })
  @ApiNotFoundResponse(NOT_FOUND)
  @ApiConflictResponse(CONFLICT)
  retry(@Param('id') id: string) {
    return this.media.retry(id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @ApiNotFoundResponse(NOT_FOUND)
  @ApiConflictResponse({ description: 'Nội dung còn dùng ảnh này', standardSchema: apiErrorSchema })
  remove(@Param('id') id: string) {
    return this.media.remove(id);
  }
}

/**
 * Chỉ khi STORAGE_DRIVER=local: Nest làm thay phần việc của R2. Nhận ảnh gốc ở URL có
 * chữ ký và phục vụ các cỡ ảnh. Với R2, cả hai trả 404. Không có trong OpenAPI.
 */
@ApiExcludeController()
@Public()
@Controller()
export class LocalStorageController {
  private readonly local: boolean;

  constructor(
    @InjectDisk(ORIGINALS) private readonly originals: StorageDisk,
    @InjectDisk(PUBLIC) private readonly publicDisk: StorageDisk,
    config: ConfigService<Env, true>,
  ) {
    this.local = config.get('STORAGE_DRIVER', { infer: true }) === 'local';
  }

  @Put('storage/originals')
  @HttpCode(HttpStatus.OK)
  async upload(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    if (!this.local) throw new NotFoundException();
    await receiveSignedUpload(this.originals, { req, res });
  }

  @Get('files/media/:id/:file')
  serve(
    @Param('id') id: string,
    @Param('file') file: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!this.local || !/^[a-z0-9]{1,40}$/.test(id) || !/^\d{1,5}\.webp$/.test(file)) throw new NotFoundException();
    // Trang công khai (cổng khác khi dev) nhúng ảnh này.
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    return serveFile(this.publicDisk, `media/${id}/${file}`, { req, res, disposition: 'inline', cacheControl: IMMUTABLE });
  }
}
