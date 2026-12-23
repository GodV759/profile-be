import type { StorageDisk } from '@nestjs/storage';
import type { Media } from '../generated/prisma/client.js';
import type { Locale } from '../content/content.schemas.js';
import { type AdminMedia, type PublicMedia, storedVariantsSchema, type StoredVariant } from './media.schemas.js';

export function storedVariants(media: Pick<Media, 'variants'>): StoredVariant[] {
  const parsed = storedVariantsSchema.safeParse(media.variants ?? []);
  return parsed.success ? parsed.data : [];
}

function altOf(media: Pick<Media, 'alt'>): { en: string; vi: string } {
  const alt = (media.alt ?? {}) as Partial<Record<Locale, unknown>>;
  return {
    en: typeof alt.en === 'string' ? alt.en : '',
    vi: typeof alt.vi === 'string' ? alt.vi : '',
  };
}

function variantsWithUrls(disk: StorageDisk, media: Pick<Media, 'variants'>) {
  return storedVariants(media).map(({ width, height, key }) => ({ width, height, url: disk.url(key) }));
}

export function toAdminMedia(disk: StorageDisk, media: Media): AdminMedia {
  return {
    id: media.id,
    status: media.status,
    filename: media.filename,
    mime: media.mime,
    bytes: media.bytes,
    width: media.width,
    height: media.height,
    animated: media.animated,
    blurDataUrl: media.blurDataUrl,
    alt: altOf(media),
    variants: variantsWithUrls(disk, media),
    error: media.error,
    createdAt: media.createdAt.toISOString(),
    updatedAt: media.updatedAt.toISOString(),
  };
}

/** Alt ở ngôn ngữ được hỏi, không có thì ở ngôn ngữ còn lại. */
export function toPublicMedia(disk: StorageDisk, media: Media, locale: Locale): PublicMedia {
  const alt = altOf(media);
  const other: Locale = locale === 'en' ? 'vi' : 'en';
  return {
    id: media.id,
    width: media.width ?? 0,
    height: media.height ?? 0,
    animated: media.animated,
    blurDataUrl: media.blurDataUrl,
    alt: alt[locale] || alt[other],
    variants: variantsWithUrls(disk, media),
  };
}
