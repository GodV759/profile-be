import { resolve } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { LocalDisk, S3Disk, StorageModule, type StorageModuleOptions } from '@nestjs/storage';
import type { Env } from '../config/env.js';

/** Ảnh gốc: riêng tư, xoá sau khi xử lý xong. */
export const ORIGINALS = 'originals';
/** Các cỡ ảnh: công khai, Cloudflare cache. */
export const PUBLIC = 'public';

/** Gốc URL của các cỡ ảnh, như trình duyệt thấy. */
export function mediaPublicUrl(config: ConfigService<Env, true>): string {
  return config.get('MEDIA_PUBLIC_URL', { infer: true }) ?? 'http://localhost:4000/files';
}

export function storageOptions(config: ConfigService<Env, true>): StorageModuleOptions {
  const publicUrl = mediaPublicUrl(config);

  if (config.get('STORAGE_DRIVER', { infer: true }) === 's3') {
    // Cloudflare R2: region `auto`. Khoá đọc từ AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY.
    const endpoint = config.get('R2_ENDPOINT', { infer: true })!;
    const common = { endpoint, region: 'auto', timeout: '30s' } as const;
    return {
      default: PUBLIC,
      disks: {
        [ORIGINALS]: new S3Disk({ ...common, bucket: config.get('R2_BUCKET_ORIGINALS', { infer: true })! }),
        [PUBLIC]: new S3Disk({ ...common, bucket: config.get('R2_BUCKET_PUBLIC', { infer: true })!, publicUrl }),
      },
    };
  }

  // local: Nest tự làm phần của R2. Trình duyệt PUT ảnh gốc lên URL có chữ ký
  // (qua Next: /api/storage/originals), và đọc các cỡ ảnh ở /files.
  const root = resolve(config.get('STORAGE_LOCAL_ROOT', { infer: true }));
  // Production bắt buộc có khoá (xem env.ts); khoá mặc định chỉ để chạy trên máy cho tiện.
  const keys = [config.get('STORAGE_SIGNING_KEY', { infer: true }) ?? 'dev-only-storage-signing-key-not-a-secret'];
  const site = config.get('SITE_URL', { infer: true });
  const uploadUrl = config.get('UPLOAD_URL', { infer: true }) ?? `${site}/api/storage/originals`;
  return {
    default: PUBLIC,
    disks: {
      [ORIGINALS]: new LocalDisk({ root: resolve(root, 'originals'), signedUrls: { baseUrl: uploadUrl, keys } }),
      [PUBLIC]: new LocalDisk({ root: resolve(root, 'public'), publicUrl }),
    },
  };
}

export const MediaStorageModule = StorageModule.forRootAsync({
  inject: [ConfigService],
  useFactory: storageOptions,
});
