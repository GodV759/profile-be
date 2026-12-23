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
- `GET /health` (sống), `GET /ready` (kết nối được database).
