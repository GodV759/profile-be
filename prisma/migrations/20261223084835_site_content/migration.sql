-- CreateTable
CREATE TABLE "site_content" (
    "key" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "draft" JSONB NOT NULL,
    "published" JSONB,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "published_at" TIMESTAMPTZ(3),

    CONSTRAINT "site_content_pkey" PRIMARY KEY ("key","locale")
);
