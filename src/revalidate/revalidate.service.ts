import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';

const ATTEMPTS = 3;
const TIMEOUT_MS = 3_000;
const BACKOFF_MS = [300, 1_000];

/**
 * Báo Next xoá cache của các tag vừa đổi, để trang công khai hiện bản mới ngay.
 * Gọi sau khi đã ghi DB, không bao giờ trong transaction. Không ném lỗi: lỗi thì
 * trả false để admin thấy nút "Cập nhật lại trang" và thử lại sau.
 */
@Injectable()
export class RevalidateService {
  private readonly logger = new Logger(RevalidateService.name);

  constructor(private readonly config: ConfigService<Env, true>) {}

  async revalidate(tags: string[]): Promise<boolean> {
    const url = this.config.get('REVALIDATE_URL', { infer: true });
    const secret = this.config.get('REVALIDATE_SECRET', { infer: true });
    if (!url || !secret) {
      this.logger.warn(`REVALIDATE_URL chưa đặt; bỏ qua cập nhật trang cho ${tags.join(', ')}`);
      return false;
    }

    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-revalidate-secret': secret },
          body: JSON.stringify({ tags }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (response.ok) return true;
        // 4xx (sai secret, sai body) thử lại cũng không khác.
        if (response.status < 500) {
          this.logger.error(`Next trả ${response.status} khi cập nhật ${tags.join(', ')}`);
          return false;
        }
        this.logger.warn(`Next trả ${response.status} (lần ${attempt}/${ATTEMPTS})`);
      } catch (error) {
        this.logger.warn(`Không gọi được Next (lần ${attempt}/${ATTEMPTS}): ${String(error)}`);
      }
      const delay = BACKOFF_MS[attempt - 1];
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    }
    this.logger.error(`Không cập nhật được trang cho ${tags.join(', ')}`);
    return false;
  }
}
