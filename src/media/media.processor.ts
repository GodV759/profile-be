import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { InjectDisk, StorageDisk } from '@nestjs/storage';
import sharp from 'sharp';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { processImage } from './image-processor.js';
import type { StoredVariant } from './media.schemas.js';
import { ORIGINALS, PUBLIC } from './storage.js';

/** Các cỡ ảnh không bao giờ đổi nội dung: mỗi ảnh mới có id mới. */
export const IMMUTABLE = 'public, max-age=31536000, immutable';

/** Ảnh đang xử lý quá lâu (tiến trình chết giữa chừng ở instance khác, treo...) bị đánh dấu lỗi. */
const STALE_PROCESSING_MS = 10 * 60_000;
/** Đã xin URL upload nhưng không bao giờ hoàn tất. */
const ABANDONED_UPLOAD_MS = 24 * 60 * 60_000;
const SWEEP_EVERY_MS = 5 * 60_000;

export function variantKey(id: string, width: number): string {
  return `media/${id}/${width}.webp`;
}

/**
 * Hàng đợi xử lý ảnh trong tiến trình: tối đa IMAGE_CONCURRENCY ảnh cùng lúc, libvips một
 * thread, để Next trên cùng VPS không bị chậm. Trạng thái thật nằm trong DB: khởi động lại thì
 * các ảnh còn `processing` được xếp hàng lại.
 */
@Injectable()
export class MediaProcessor implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(MediaProcessor.name);
  private readonly queue: string[] = [];
  private readonly active = new Map<string, Promise<void>>();
  private readonly concurrency: number;
  private sweepTimer?: NodeJS.Timeout;
  private stopped = false;

  constructor(
    private readonly prisma: PrismaService,
    @InjectDisk(ORIGINALS) private readonly originals: StorageDisk,
    @InjectDisk(PUBLIC) private readonly publicDisk: StorageDisk,
    config: ConfigService<Env, true>,
  ) {
    this.concurrency = config.get('IMAGE_CONCURRENCY', { infer: true });
    sharp.concurrency(1);
    sharp.cache(false);
  }

  async onApplicationBootstrap() {
    const pending = await this.prisma.media.findMany({
      where: { status: 'processing' },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    for (const { id } of pending) this.enqueue(id);
    this.sweepTimer = setInterval(() => void this.sweep(), SWEEP_EVERY_MS);
    this.sweepTimer.unref();
  }

  async onApplicationShutdown() {
    this.stopped = true;
    clearInterval(this.sweepTimer);
    this.queue.length = 0;
    // Ảnh đang làm dở sẽ được xếp hàng lại ở lần khởi động sau.
    await Promise.allSettled(this.active.values());
  }

  /** Xếp ảnh vào hàng đợi; ảnh đã có trong hàng hoặc đang xử lý thì bỏ qua. */
  enqueue(id: string): void {
    if (this.stopped || this.isQueued(id)) return;
    this.queue.push(id);
    this.pump();
  }

  isQueued(id: string): boolean {
    return this.active.has(id) || this.queue.includes(id);
  }

  /** Chờ hàng đợi rỗng. Cho test. */
  async idle(): Promise<void> {
    while (this.active.size > 0) await Promise.allSettled(this.active.values());
  }

  private pump() {
    while (!this.stopped && this.active.size < this.concurrency && this.queue.length > 0) {
      const id = this.queue.shift()!;
      const job = this.process(id)
        .catch((error: unknown) => this.logger.error(`Ảnh ${id}: ${String(error)}`))
        .finally(() => {
          this.active.delete(id);
          this.pump();
        });
      this.active.set(id, job);
    }
  }

  private async process(id: string): Promise<void> {
    const media = await this.prisma.media.findUnique({ where: { id } });
    if (media?.status !== 'processing' || !media.originalKey) return;
    await this.prisma.media.update({ where: { id }, data: { processingStartedAt: new Date() } });

    let written: StoredVariant[] = [];
    try {
      const input = await this.originals.getBuffer(media.originalKey);
      const image = await processImage(input);
      for (const variant of image.variants) {
        const key = variantKey(id, variant.width);
        await this.publicDisk.put(key, variant.body, { contentType: 'image/webp', cacheControl: IMMUTABLE });
        written.push({ width: variant.width, height: variant.height, key, bytes: variant.body.length });
      }
      const { count } = await this.prisma.media.updateMany({
        where: { id, status: 'processing' },
        data: {
          status: 'ready',
          width: image.width,
          height: image.height,
          animated: image.animated,
          variants: written,
          blurDataUrl: image.blurDataUrl,
          originalKey: null,
          error: null,
        },
      });
      if (count === 0) {
        // Bị xoá trong lúc xử lý: dọn các cỡ vừa ghi.
        await this.publicDisk.delete(written.map((v) => v.key));
        return;
      }
      written = [];
      await this.originals.delete(media.originalKey).catch((error: unknown) => {
        this.logger.warn(`Không xoá được ảnh gốc ${media.originalKey}: ${String(error)}`);
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Xử lý ảnh ${id} lỗi: ${message}`);
      if (written.length) await this.publicDisk.delete(written.map((v) => v.key)).catch(() => undefined);
      await this.prisma.media.updateMany({
        where: { id, status: 'processing' },
        data: { status: 'failed', error: message.slice(0, 500) },
      });
    }
  }

  /** Dọn định kỳ: ảnh xử lý quá lâu thành lỗi, upload bỏ dở quá 24 giờ bị xoá. */
  async sweep(now = new Date()): Promise<void> {
    try {
      const stale = await this.prisma.media.findMany({
        where: { status: 'processing', processingStartedAt: { lt: new Date(now.getTime() - STALE_PROCESSING_MS) } },
        select: { id: true },
      });
      const staleIds = stale.map((m) => m.id).filter((id) => !this.isQueued(id));
      if (staleIds.length) {
        await this.prisma.media.updateMany({
          where: { id: { in: staleIds }, status: 'processing' },
          data: { status: 'failed', error: 'Quá thời gian xử lý' },
        });
      }

      const abandoned = await this.prisma.media.findMany({
        where: { status: 'uploading', createdAt: { lt: new Date(now.getTime() - ABANDONED_UPLOAD_MS) } },
        select: { id: true, originalKey: true },
      });
      for (const media of abandoned) {
        const { count } = await this.prisma.media.deleteMany({ where: { id: media.id, status: 'uploading' } });
        if (count && media.originalKey) await this.originals.delete(media.originalKey);
      }
    } catch (error) {
      this.logger.error(`Dọn ảnh lỗi: ${String(error)}`);
    }
  }
}
