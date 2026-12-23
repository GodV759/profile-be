# profile-be

API NestJS cho trang Profile: nội dung Home/About sửa được, Photos và Blog. Kế hoạch đầy đủ nằm ở `docs/backend-plan.md` trong repo Profile.

## Yêu cầu

- Node 24 (`nvm use` đọc `.nvmrc`). Prisma 7 chưa hỗ trợ Node 26.
- pnpm 12.30.1 (ghim trong `package.json`).
- Docker, để chạy Postgres local.

## Chạy trên máy

```bash
cp .env.example .env
docker compose up -d db        # Postgres 18 ở cổng 5440
pnpm install
pnpm db:generate               # sinh Prisma Client vào src/generated/prisma
pnpm db:deploy                 # áp dụng migration
pnpm build && pnpm db:seed     # nội dung ban đầu; chạy lại không ghi đè gì
pnpm start:dev                 # http://localhost:4000, tài liệu API ở /docs
```

Tạo hoặc đổi mật khẩu admin (sau `pnpm build`). Đổi mật khẩu sẽ đăng xuất mọi phiên:

```bash
pnpm admin:create you@example.com   # nhập mật khẩu (ít nhất 12 ký tự) khi được hỏi
```

## Scripts

| Script | Việc làm |
| --- | --- |
| `pnpm db:migrate` | Tạo migration mới từ `prisma/schema.prisma` (cần `SHADOW_DATABASE_URL`) |
| `pnpm db:deploy` | Áp dụng migration chưa chạy |
| `pnpm db:generate` | Sinh lại Prisma Client |
| `pnpm db:seed` | Tạo nội dung ban đầu cho key chưa có (sau `pnpm build`) |
| `pnpm test` | Unit test |
| `pnpm test:e2e` | E2E với Postgres thật; mỗi file dùng một schema riêng, xoá khi xong |
| `pnpm openapi:export` | Ghi `openapi.json` cho frontend sinh type. CI báo lỗi nếu file cũ |
| `pnpm lint` | oxlint |

## Docker

```bash
docker compose up --build      # db, migrate (chạy một lần), api ở cổng 4000
```

Image chạy `node dist/main.js`; dịch vụ `migrate` dùng cùng image với lệnh `prisma migrate deploy`. CI đẩy image lên GHCR khi push vào `main`.

## Endpoint hiện có

- `POST /auth/sign-in`, `POST /auth/sign-out`, `GET /auth/me`: phiên admin bằng cookie `__Host-sid`.
- `GET /content/{home,about,garage}?locale=en|vi`, `GET /content/profile`: nội dung đã đăng, cache 60 giây.
- `GET /content/:key/preview`: bản nháp cho chế độ xem trước của Next, cần `X-Internal-Key`.
- `GET /admin/content/:key`, `PUT /admin/content/:key/:locale`, `POST /admin/content/:key/publish`, `POST /admin/content/:key/revalidate`: trang quản trị.
- `GET /admin/media`, `POST /admin/media/uploads`, `POST /admin/media/:id/complete`, `GET|PATCH|DELETE /admin/media/:id`, `POST /admin/media/:id/retry`: thư viện ảnh (xem bên dưới).
- `GET /photos?locale=&cursor=&limit=`, `GET /photos/:id?locale=`: bài ảnh đã đăng, mới nhất trước, cache 60 giây.
- `GET|POST /admin/photos`, `GET|PUT|DELETE /admin/photos/:id`, `POST /admin/photos/:id/publish|unpublish`: soạn bài ảnh (tối đa 10 ảnh, theo thứ tự trong `mediaIds`).
- `GET /posts?locale=&cursor=&limit=`, `GET /posts/:slug?locale=`, `GET /posts/slugs`: bài blog đã đăng, cache 60 giây. Bài chưa có bản dịch ở `locale` trả bản còn lại kèm `fallback: true`; slug cũ của bài đã đăng trả `{ redirectTo: <slug mới> }`.
- `GET /posts/:slug/preview?locale=`: bản nháp của bài cho chế độ xem trước, cần `X-Internal-Key`.
- `GET|POST /admin/posts`, `GET|PUT|DELETE /admin/posts/:id`, `POST /admin/posts/:id/publish|unpublish`: soạn bài blog (xem bên dưới).
- `GET /health` (sống), `GET /ready` (kết nối được database).

## Blog

- Nội dung bài là JSON Tiptap, kiểm tra theo danh sách cho phép trong `src/posts/tiptap.ts` (đoạn, tiêu đề 2–3, danh sách, trích dẫn, code, đường kẻ, ảnh từ thư viện; link chỉ `http(s)`, `mailto:`, đường dẫn trong site hoặc `#`). Thuộc tính lạ bị bỏ.
- Lưu chỉ sửa bản nháp (bảng `post_translations`). Đăng chụp bản nháp vào `posts.published`; trang công khai chỉ đọc bản chụp đó, nên sửa bài đã đăng không lên trang cho tới khi đăng lại (`hasUnpublishedChanges`).
- Slug đổi ngay khi lưu. Với bài đã từng đăng, slug cũ vào `post_slug_history` và trang Next chuyển hướng 308 sang slug mới.
- `post_media` giữ các ảnh mà bản nháp hoặc bản đã đăng dùng, để không xoá được ảnh đang có trong bài.

## Ảnh

Upload gồm ba bước, file không đi qua Nest khi chạy với R2:

1. `POST /admin/media/uploads` `{ filename, contentType, contentLength }`: tạo bản ghi `uploading` và trả URL có chữ ký.
2. Trình duyệt `PUT` file lên URL đó với đúng các header được trả về (chỉ nhận đúng loại và đúng số byte đã khai, trong 15 phút).
3. `POST /admin/media/:id/complete`: kiểm tra file có thật, đúng cỡ, và các byte đầu đúng loại ảnh (không tin Content-Type), rồi xếp hàng xử lý.

Xử lý chạy nền trong tiến trình (`IMAGE_CONCURRENCY`, mặc định 1): xoay theo EXIF, tạo các cỡ WebP rộng 640, 1080, 2048 (không phóng to), ảnh mờ 16 px, bỏ toàn bộ metadata (EXIF, GPS). Xong thì `ready` và ảnh gốc bị xoá; lỗi thì `failed`, giữ ảnh gốc để `retry`. Nhận JPEG, PNG, WebP, AVIF, GIF (giữ chuyển động); không nhận HEIC.

Hai disk: `originals` (riêng tư) và `public` (các cỡ ảnh, `Cache-Control: immutable`).

- `STORAGE_DRIVER=local`: thư mục `STORAGE_LOCAL_ROOT`. Nest nhận upload ở `PUT /storage/originals` và phục vụ ảnh ở `GET /files/media/:id/:width.webp`.
- `STORAGE_DRIVER=s3`: Cloudflare R2. Bucket public gắn domain `MEDIA_PUBLIC_URL`; bucket originals cần CORS cho `PUT` từ `SITE_URL` (header `Content-Type`). Hai route trên trả 404.

Nội dung trỏ tới ảnh qua các trường tên kết thúc bằng `MediaId` (`profile.avatarMediaId`, `home.song.coverMediaId`). Route công khai kèm dữ liệu các ảnh đó trong `media`; lưu nháp trỏ tới ảnh chưa `ready` bị từ chối; ảnh còn được dùng thì không xoá được.
