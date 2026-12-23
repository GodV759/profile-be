-- CreateEnum
CREATE TYPE "photo_post_status" AS ENUM ('draft', 'published');

-- CreateTable
CREATE TABLE "photo_posts" (
    "id" TEXT NOT NULL,
    "status" "photo_post_status" NOT NULL DEFAULT 'draft',
    "caption" JSONB,
    "location" TEXT,
    "taken_at" DATE,
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "photo_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "photo_items" (
    "post_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "media_id" TEXT NOT NULL,

    CONSTRAINT "photo_items_pkey" PRIMARY KEY ("post_id","position")
);

-- CreateIndex
CREATE INDEX "photo_posts_status_published_at_id_idx" ON "photo_posts"("status", "published_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "photo_posts_created_at_id_idx" ON "photo_posts"("created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "photo_items_media_id_idx" ON "photo_items"("media_id");

-- AddForeignKey
ALTER TABLE "photo_items" ADD CONSTRAINT "photo_items_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "photo_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "photo_items" ADD CONSTRAINT "photo_items_media_id_fkey" FOREIGN KEY ("media_id") REFERENCES "media"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
