import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import sharp from 'sharp';
import request from 'supertest';
import { fakeNext, type FakeNext } from './helpers/fake-next.js';
import { createTestDatabase, type TestDatabase } from './helpers/test-database.js';

const EMAIL = 'admin@example.com';
const PASSWORD = 'correct horse battery staple';
const ORIGIN = 'http://localhost:3000';
const MEDIA_URL = 'http://localhost:3000/api/files';

describe('Media (e2e)', () => {
  let db: TestDatabase;
  let app: INestApplication;
  let next: FakeNext;
  let root: string;
  let cookie: string;
  let processor: import('../src/media/media.processor.js').MediaProcessor;
  let seed: typeof import('../src/content/content.seed-data.js').SEED;

  beforeAll(async () => {
    db = await createTestDatabase();
    next = await fakeNext();
    root = await mkdtemp(join(tmpdir(), 'media-e2e-'));
    Object.assign(process.env, {
      DATABASE_URL: db.url,
      NODE_ENV: 'test',
      SITE_URL: ORIGIN,
      API_INTERNAL_KEY: 'k'.repeat(40),
      SIGN_IN_RATE_LIMIT: '100',
      REVALIDATE_URL: next.url,
      REVALIDATE_SECRET: 'r'.repeat(32),
      STORAGE_DRIVER: 'local',
      STORAGE_LOCAL_ROOT: root,
      STORAGE_SIGNING_KEY: 's'.repeat(32),
      MEDIA_PUBLIC_URL: MEDIA_URL,
      MEDIA_MAX_BYTES: String(5 * 1024 * 1024),
    });
    const { AppModule } = await import('../src/app.module.js');
    const { configureApp } = await import('../src/configure-app.js');
    const { AdminsRepository } = await import('../src/auth/admins.repository.js');
    const { MediaProcessor } = await import('../src/media/media.processor.js');
    const { PrismaService } = await import('../src/prisma/prisma.service.js');
    const { seedContent } = await import('../src/content/content.seed.js');
    ({ SEED: seed } = await import('../src/content/content.seed-data.js'));

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ logger: false }));
    await app.init();
    processor = app.get(MediaProcessor);
    await seedContent(app.get(PrismaService));

    await app.get(AdminsRepository).create(EMAIL, await app.get(PasswordHasher).hash(PASSWORD));
    const res = await request(app.getHttpServer()).post('/auth/sign-in').send({ email: EMAIL, password: PASSWORD });
    cookie = res.headers['set-cookie']![0].split(';')[0];
  });

  afterAll(async () => {
    await app?.close();
    await db?.drop();
    next?.close();
    if (root) await rm(root, { recursive: true, force: true });
  });

  const http = () => request(app.getHttpServer());
  /** Các ảnh gốc đang nằm trên disk (thư mục rỗng bị LocalDisk xoá luôn). */
  const originals = () => readdir(join(root, 'originals', 'uploads')).catch(() => []);
  const admin = <T extends request.Test>(req: T) => req.set('Cookie', cookie).set('Origin', ORIGIN);

  /** Đường dẫn trên Nest của một URL mà trình duyệt thấy (qua /api của Next). */
  const apiPath = (url: string) => {
    const { pathname, search } = new URL(url);
    return pathname.replace(/^\/api/, '') + search;
  };

  /** Đủ ba bước như trang admin: xin URL, PUT file, báo xong. Trả id. */
  async function upload(body: Buffer, contentType: string, filename = 'photo.jpg') {
    const created = await admin(http().post('/admin/media/uploads'))
      .send({ filename, contentType, contentLength: body.length })
      .expect(201);
    const { media, upload: target } = created.body;
    expect(target.method).toBe('PUT');
    expect(target.url.startsWith(`${ORIGIN}/api/storage/originals?`)).toBe(true);
    await http()
      .put(apiPath(target.url))
      .set(target.headers)
      .set('Origin', ORIGIN)
      .set('Sec-Fetch-Site', 'same-origin')
      .send(body)
      .expect(200);
    return media.id as string;
  }

  const jpeg = (width = 1600, height = 1000) =>
    sharp({ create: { width, height, channels: 3, background: '#2a6' } })
      .jpeg()
      .withExif({ IFD0: { Make: 'PhoneMaker' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '21/1 1/1 0/1' } })
      .toBuffer();

  it('route admin cần đăng nhập', async () => {
    await http().get('/admin/media').expect(401);
    await http()
      .post('/admin/media/uploads')
      .set('Origin', ORIGIN)
      .send({ filename: 'a.jpg', contentType: 'image/jpeg', contentLength: 10 })
      .expect(401);
  });

  it('upload, xử lý, rồi phục vụ các cỡ WebP không còn EXIF', async () => {
    const id = await upload(await jpeg(), 'image/jpeg');
    expect(await originals()).toHaveLength(1);

    const completed = await admin(http().post(`/admin/media/${id}/complete`)).expect(200);
    expect(completed.body.status).toBe('processing');
    await processor.idle();

    const res = await admin(http().get(`/admin/media/${id}`)).expect(200);
    expect(res.body).toMatchObject({ id, status: 'ready', width: 1600, height: 1000, animated: false, error: null });
    expect(res.body.variants.map((v: { width: number }) => v.width)).toEqual([320, 640, 1080, 1600]);
    expect(res.body.variants[0].url).toBe(`${MEDIA_URL}/media/${id}/320.webp`);
    expect(res.body.blurDataUrl).toMatch(/^data:image\/webp;base64,/);
    // Ảnh gốc (còn GPS) đã bị xoá.
    expect(await originals()).toHaveLength(0);

    const file = await http().get(apiPath(res.body.variants[2].url)).buffer(true).expect(200);
    expect(file.headers['content-type']).toBe('image/webp');
    expect(file.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(file.headers['cross-origin-resource-policy']).toBe('cross-origin');
    const meta = await sharp(file.body as Buffer).metadata();
    expect([meta.width, meta.height, meta.exif]).toEqual([1080, 675, undefined]);

    const list = await admin(http().get('/admin/media')).expect(200);
    expect(list.body.items.map((m: { id: string }) => m.id)).toContain(id);
  });

  it('từ chối loại, cỡ và nội dung không đúng', async () => {
    const pdf = await admin(http().post('/admin/media/uploads'))
      .send({ filename: 'a.pdf', contentType: 'application/pdf', contentLength: 10 })
      .expect(400);
    expect(Object.keys(pdf.body.errors)).toEqual(['contentType']);
    const big = await admin(http().post('/admin/media/uploads'))
      .send({ filename: 'a.jpg', contentType: 'image/jpeg', contentLength: 6 * 1024 * 1024 })
      .expect(400);
    expect(big.body.errors).toEqual({ contentLength: 'Tối đa 5 MB' });

    // Content-Type khác loại đã ký: URL không nhận.
    const created = await admin(http().post('/admin/media/uploads'))
      .send({ filename: 'a.png', contentType: 'image/png', contentLength: 20 })
      .expect(201);
    await http()
      .put(apiPath(created.body.upload.url))
      .set('Content-Type', 'text/html')
      .set('Origin', ORIGIN)
      .set('Sec-Fetch-Site', 'same-origin')
      .send(Buffer.alloc(20))
      .expect(403);
    // Chưa có file thì chưa hoàn tất được.
    await admin(http().post(`/admin/media/${created.body.media.id}/complete`)).expect(409);

    // Khai PNG nhưng gửi HTML: bị phát hiện từ các byte đầu, bản ghi bị xoá.
    const html = Buffer.from('<html><script>alert(1)</script></html>');
    const fake = await upload(html, 'image/png', 'evil.png');
    await admin(http().post(`/admin/media/${fake}/complete`)).expect(400);
    await admin(http().get(`/admin/media/${fake}`)).expect(404);
  });

  it('ảnh hỏng thì lỗi, vẫn giữ ảnh gốc để xử lý lại', async () => {
    // Đúng chữ ký JPEG nhưng phần còn lại là rác.
    const broken = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
    const id = await upload(broken, 'image/jpeg', 'broken.jpg');
    await admin(http().post(`/admin/media/${id}/complete`)).expect(200);
    await processor.idle();
    const failed = await admin(http().get(`/admin/media/${id}`)).expect(200);
    expect(failed.body.status).toBe('failed');
    expect(failed.body.error).toEqual(expect.any(String));

    await admin(http().post(`/admin/media/${id}/retry`)).expect(200);
    await processor.idle();
    expect((await admin(http().get(`/admin/media/${id}`))).body.status).toBe('failed');
    await admin(http().delete(`/admin/media/${id}`)).expect(204);
    await admin(http().post(`/admin/media/${id}/retry`)).expect(404);
  });

  it('nội dung trỏ tới ảnh: kiểm tra khi lưu, kèm dữ liệu ảnh khi đọc, chặn xoá', async () => {
    const id = await upload(await jpeg(500, 500), 'image/jpeg', 'avatar.jpg');

    // Chưa xử lý xong thì chưa dùng được.
    const early = await admin(http().put('/admin/content/profile/shared'))
      .send({ ...seed.profile.shared, avatarMediaId: id })
      .expect(400);
    expect(early.body.errors).toEqual({ avatarMediaId: 'Ảnh không có hoặc chưa xử lý xong' });

    await admin(http().post(`/admin/media/${id}/complete`)).expect(200);
    await processor.idle();
    next.received.length = 0;
    await admin(http().patch(`/admin/media/${id}`)).send({ alt: { en: 'My face', vi: 'Mặt mình' } }).expect(200);
    expect(next.received.map((r) => r.body)).toEqual([{ tags: ['media'] }]);

    await admin(http().put('/admin/content/profile/shared'))
      .send({ ...seed.profile.shared, avatarMediaId: id })
      .expect(200);
    await admin(http().post('/admin/content/profile/publish')).expect(200);

    const vi = await http().get('/content/profile?locale=vi').expect(200);
    expect(vi.body.content.avatarMediaId).toBe(id);
    expect(vi.body.media[id]).toMatchObject({ id, width: 500, height: 500, alt: 'Mặt mình', animated: false });
    expect(vi.body.media[id].variants).toEqual([
      { width: 320, height: 320, url: `${MEDIA_URL}/media/${id}/320.webp` },
      { width: 500, height: 500, url: `${MEDIA_URL}/media/${id}/500.webp` },
    ]);
    const home = await http().get('/content/home').expect(200);
    expect(home.body.media).toEqual({});

    const blocked = await admin(http().delete(`/admin/media/${id}`)).expect(409);
    expect(blocked.body.message).toContain('profile/shared');

    await admin(http().put('/admin/content/profile/shared')).send(seed.profile.shared).expect(200);
    await admin(http().post('/admin/content/profile/publish')).expect(200);
    await admin(http().delete(`/admin/media/${id}`)).expect(204);
    await http().get(`/files/media/${id}/500.webp`).expect(404);
  });

  it('dọn upload bỏ dở quá 24 giờ và ảnh xử lý quá lâu', async () => {
    const { PrismaService } = await import('../src/prisma/prisma.service.js');
    const prisma = app.get(PrismaService);
    const abandoned = await upload(await jpeg(100, 100), 'image/jpeg', 'old.jpg');
    const stuck = await prisma.media.create({
      data: { filename: 'stuck.jpg', mime: 'image/jpeg', bytes: 1, status: 'processing', processingStartedAt: new Date() },
    });
    const later = new Date(Date.now() + 25 * 60 * 60_000);
    await processor.sweep(later);

    expect(await prisma.media.findUnique({ where: { id: abandoned } })).toBeNull();
    expect(await originals()).toHaveLength(0);
    expect(await prisma.media.findUnique({ where: { id: stuck.id } })).toMatchObject({
      status: 'failed',
      error: 'Quá thời gian xử lý',
    });
  });

  it('phân trang thư viện vẫn đúng khi ảnh ở con trỏ bị xoá', async () => {
    const { PrismaService } = await import('../src/prisma/prisma.service.js');
    const prisma = app.get(PrismaService);
    // Mới hơn mọi ảnh khác trong file: đứng đầu danh sách.
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const m = await prisma.media.create({
        data: { filename: `page-${i}.png`, mime: 'image/png', bytes: 1, createdAt: new Date(Date.UTC(2099, 0, 5 - i)) },
      });
      ids.push(m.id);
    }
    const first = await admin(http().get('/admin/media?limit=2')).expect(200);
    expect(first.body.items.map((m: { id: string }) => m.id)).toEqual(ids.slice(0, 2));
    // Một tab khác (hay việc dọn upload bỏ dở) xoá đúng ảnh ở con trỏ.
    await prisma.media.delete({ where: { id: ids[1] } });
    const second = await admin(http().get(`/admin/media?limit=2&cursor=${first.body.nextCursor}`)).expect(200);
    expect(second.body.items.map((m: { id: string }) => m.id)).toEqual(ids.slice(2, 4));

    await admin(http().get('/admin/media?cursor=khong-hop-le')).expect(400);
    await prisma.media.deleteMany({ where: { id: { in: ids } } });
  });

  it('chỉ phục vụ đúng dạng đường dẫn của các cỡ ảnh', async () => {
    await http().get('/files/media/abc/..%2F..%2Fsecret.webp').expect(404);
    await http().get('/files/media/abc/640.png').expect(404);
    await http().get('/files/media/nothere/640.webp').expect(404);
  });
});
