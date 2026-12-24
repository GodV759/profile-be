-- Bỏ bản nháp: mỗi nội dung chỉ còn một bản, là bản trang công khai hiển thị.
-- Viết tay (không dùng SQL Prisma sinh ra) để giữ dữ liệu.

-- Bài ảnh và bài blog: `draft` giờ chỉ nghĩa là "đang ẩn".
ALTER TYPE "photo_post_status" RENAME VALUE 'draft' TO 'hidden';
ALTER TYPE "post_status" RENAME VALUE 'draft' TO 'hidden';
ALTER TABLE "photo_posts" ALTER COLUMN "status" SET DEFAULT 'hidden';
ALTER TABLE "posts" ALTER COLUMN "status" SET DEFAULT 'hidden';

-- Content: giữ bản đang hiện; key chưa đăng lần nào thì giữ bản nháp.
ALTER TABLE "site_content" ADD COLUMN "content" JSONB;
UPDATE "site_content" SET "content" = COALESCE("published", "draft");
ALTER TABLE "site_content" ALTER COLUMN "content" SET NOT NULL;
ALTER TABLE "site_content" DROP COLUMN "draft", DROP COLUMN "published", DROP COLUMN "published_at";

-- Blog, bài đang hiện: bản đã đăng (posts.published) trở lại làm nội dung bài; thay đổi
-- chưa đăng trong bản nháp bị bỏ. Bài đang ẩn giữ bản nháp (không có bản nào đang hiện).
DELETE FROM "post_translations" t
USING "posts" p
WHERE t."post_id" = p."id"
  AND p."status" = 'published'
  AND p."published" IS NOT NULL
  AND NOT ((p."published" -> 'translations') ? t."locale");

INSERT INTO "post_translations" ("post_id", "locale", "title", "excerpt", "content", "updated_at")
SELECT p."id", v.key, v.value ->> 'title', COALESCE(v.value ->> 'excerpt', ''), v.value -> 'content',
       COALESCE(p."republished_at", p."published_at", now())
FROM "posts" p
CROSS JOIN LATERAL jsonb_each(p."published" -> 'translations') v
WHERE p."status" = 'published' AND p."published" IS NOT NULL
ON CONFLICT ("post_id", "locale") DO UPDATE
SET "title" = EXCLUDED."title",
    "excerpt" = EXCLUDED."excerpt",
    "content" = EXCLUDED."content",
    "updated_at" = EXCLUDED."updated_at";

-- updated_at của bài đang hiện: lần đăng gần nhất, ngày "Cập nhật" người đọc đã thấy.
UPDATE "posts"
SET "cover_media_id" = "published" ->> 'coverMediaId',
    "tags" = ARRAY(SELECT jsonb_array_elements_text("published" -> 'tags')),
    "updated_at" = COALESCE("republished_at", "published_at", "updated_at")
WHERE "status" = 'published' AND "published" IS NOT NULL;

ALTER TABLE "posts" DROP COLUMN "published", DROP COLUMN "republished_at";

-- post_media: chỉ còn ảnh nội dung hiện tại dùng (ảnh bìa và ảnh trong bài).
DELETE FROM "post_media";
INSERT INTO "post_media" ("post_id", "media_id")
SELECT DISTINCT r."post_id", r."media_id"
FROM (
  SELECT "id" AS "post_id", "cover_media_id" AS "media_id" FROM "posts" WHERE "cover_media_id" IS NOT NULL
  UNION
  SELECT "post_id", jsonb_path_query("content", '$.**.attrs.mediaId') #>> '{}' FROM "post_translations"
) r
JOIN "media" m ON m."id" = r."media_id";
