import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { vi as vitest } from 'vitest';
import { fakeNext, type FakeNext } from './helpers/fake-next.js';
import { createTestDatabase, type TestDatabase } from './helpers/test-database.js';

const EMAIL = 'admin@example.com';
const PASSWORD = 'correct horse battery staple';
const ORIGIN = 'http://localhost:3000';
const INTERNAL_KEY = 'k'.repeat(40);

const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const doc = (...content: object[]) => ({ type: 'doc', content });

describe('Posts (e2e)', () => {
  let db: TestDatabase;
  let app: INestApplication;
  let next: FakeNext;
  let cookie: string;
  let prisma: import('../src/prisma/prisma.service.js').PrismaService;

  beforeAll(async () => {
    db = await createTestDatabase();
    next = await fakeNext();
    Object.assign(process.env, {
      DATABASE_URL: db.url,
      NODE_ENV: 'test',
      SITE_URL: ORIGIN,
      API_INTERNAL_KEY: INTERNAL_KEY,
      SIGN_IN_RATE_LIMIT: '100',
      REVALIDATE_URL: next.url,
      REVALIDATE_SECRET: 'r'.repeat(32),
      MEDIA_PUBLIC_URL: 'https://media.example.com',
    });
    const { AppModule } = await import('../src/app.module.js');
    const { configureApp } = await import('../src/configure-app.js');
    const { AdminsRepository } = await import('../src/auth/admins.repository.js');
    const { PrismaService } = await import('../src/prisma/prisma.service.js');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ logger: false }));
    await app.init();
    prisma = app.get(PrismaService);

    await app.get(AdminsRepository).create(EMAIL, await app.get(PasswordHasher).hash(PASSWORD));
    const res = await request(app.getHttpServer()).post('/auth/sign-in').send({ email: EMAIL, password: PASSWORD });
    cookie = res.headers['set-cookie']![0].split(';')[0];
  });

  afterAll(async () => {
    await app?.close();
    await db?.drop();
    next?.close();
  });

  const http = () => request(app.getHttpServer());
  const admin = <T extends request.Test>(req: T) => req.set('Cookie', cookie).set('Origin', ORIGIN);

  async function readyMedia(status: 'ready' | 'processing' = 'ready') {
    const media = await prisma.media.create({
      data: { filename: 'p.jpg', mime: 'image/jpeg', bytes: 1, status, width: 1600, height: 900, alt: { vi: 'Hồ' } },
    });
    await prisma.media.update({
      where: { id: media.id },
      data: { variants: [{ width: 640, height: 360, key: `media/${media.id}/640.webp`, bytes: 1 }] },
    });
    return media.id;
  }

  const vi = (title: string, content = doc(p('Nội dung'))) => ({ title, excerpt: 'Tóm tắt', content });
  const body = (extra: object = {}) => ({ translations: { vi: vi('Đà Lạt mùa sương') }, ...extra });

  it('route admin cần đăng nhập', async () => {
    await http().get('/admin/posts').expect(401);
    await http().post('/admin/posts').set('Origin', ORIGIN).send(body()).expect(401);
  });

  it('tạo slug tiếng Việt từ tiêu đề, trùng thì thêm -2; tự đặt slug đã có thì 409', async () => {
    const a = await admin(http().post('/admin/posts')).send(body()).expect(201);
    expect(a.body).toMatchObject({ slug: 'da-lat-mua-suong', status: 'draft', publishedAt: null });
    const b = await admin(http().post('/admin/posts')).send(body()).expect(201);
    expect(b.body.slug).toBe('da-lat-mua-suong-2');
    // Có bản tiếng Anh thì lấy tiêu đề tiếng Anh.
    const c = await admin(http().post('/admin/posts'))
      .send({ translations: { vi: vi('Huế'), en: vi('Hue in the rain') } })
      .expect(201);
    expect(c.body.slug).toBe('hue-in-the-rain');

    const taken = await admin(http().post('/admin/posts')).send(body({ slug: 'da-lat-mua-suong' })).expect(409);
    expect(taken.body.message).toContain('da-lat-mua-suong');
    const bad = await admin(http().post('/admin/posts')).send(body({ slug: 'Đà Lạt' })).expect(400);
    expect(Object.keys(bad.body.errors)).toEqual(['slug']);
    await prisma.post.deleteMany();
  });

  it('bản nháp riêng tư; đăng thì lên trang; sửa sau khi đăng chỉ đổi khi đăng lại', async () => {
    const image = await readyMedia();
    const cover = await readyMedia();
    const content = doc(
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Hồ' }] },
      p('Đoạn một'),
      { type: 'image', attrs: { mediaId: image, alt: null, caption: 'Hồ Xuân Hương' } },
      p('Đoạn hai'),
    );
    const created = await admin(http().post('/admin/posts'))
      .send({ slug: 'ho', coverMediaId: cover, tags: ['Du lịch', 'du lịch', 'Đà Lạt'], translations: { vi: vi('Hồ', content) } })
      .expect(201);
    const id = created.body.id as string;
    expect(created.body.tags).toEqual(['du lịch', 'đà lạt']);
    await http().get('/posts/ho').expect(404);

    next.received.length = 0;
    const published = await admin(http().post(`/admin/posts/${id}/publish`)).expect(200);
    expect(published.body).toMatchObject({ status: 'published', revalidated: true, hasUnpublishedChanges: false });
    expect(next.received.map((r) => r.body)).toEqual([{ tags: ['posts', 'post:ho'] }]);

    const list = await http().get('/posts?locale=vi').expect(200);
    expect(list.headers['cache-control']).toBe('public, max-age=60, stale-while-revalidate=300');
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ slug: 'ho', title: 'Hồ', locale: 'vi', fallback: false, readingTime: 1 });
    expect(list.body.items[0].cover.id).toBe(cover);

    // Chưa có bản tiếng Anh: trả bản tiếng Việt, có đánh dấu.
    const en = await http().get('/posts/ho?locale=en').expect(200);
    expect(en.body).toMatchObject({ locale: 'vi', fallback: true, locales: ['vi'], title: 'Hồ' });
    expect(Object.keys(en.body.media).sort()).toEqual([cover, image].sort());
    expect(en.body.content.content[2]).toEqual({ type: 'image', attrs: { mediaId: image, alt: null, caption: 'Hồ Xuân Hương' } });

    // Sửa bản nháp: trang chưa đổi.
    await admin(http().put(`/admin/posts/${id}`))
      .send({ coverMediaId: cover, translations: { vi: vi('Hồ', doc(p('Viết lại'))), en: vi('Lake', doc(p('Rewritten'))) } })
      .expect(200);
    const after = await admin(http().get(`/admin/posts/${id}`)).expect(200);
    expect(after.body.hasUnpublishedChanges).toBe(true);
    expect((await http().get('/posts/ho?locale=en')).body.title).toBe('Hồ');
    // Ảnh trong bản đã đăng vẫn được tính là đang dùng.
    const blocked = await admin(http().delete(`/admin/media/${image}`)).expect(409);
    expect(blocked.body.message).toContain('blog/ho');

    await admin(http().post(`/admin/posts/${id}/publish`)).expect(200);
    const republished = await http().get('/posts/ho?locale=en').expect(200);
    expect(republished.body).toMatchObject({ title: 'Lake', locale: 'en', fallback: false, locales: ['en', 'vi'] });
    expect(republished.body.updatedAt >= republished.body.publishedAt).toBe(true);
    // Không còn dùng ảnh trong bài cũ: xoá được.
    await admin(http().delete(`/admin/media/${image}`)).expect(204);
    await admin(http().delete(`/admin/media/${cover}`)).expect(409);

    const slugs = await http().get('/posts/slugs').expect(200);
    expect(slugs.body).toEqual([{ slug: 'ho', locales: ['en', 'vi'], updatedAt: expect.any(String) }]);
  });

  it('đổi slug: slug cũ trả redirectTo; slug cũ của bài khác thì 409; quay lại slug cũ được', async () => {
    const id = (await admin(http().post('/admin/posts')).send(body({ slug: 'cu' })).expect(201)).body.id as string;
    await admin(http().post(`/admin/posts/${id}/publish`)).expect(200);

    next.received.length = 0;
    await admin(http().put(`/admin/posts/${id}`)).send(body({ slug: 'moi' })).expect(200);
    expect(next.received.map((r) => r.body)).toEqual([{ tags: ['posts', 'post:cu', 'post:moi'] }]);
    expect((await http().get('/posts/cu').expect(200)).body).toEqual({ redirectTo: 'moi' });
    await http().get('/posts/moi').expect(200);

    // "cu" đang chuyển hướng cho bài này: bài khác không lấy được.
    await admin(http().post('/admin/posts')).send(body({ slug: 'cu' })).expect(409);
    // Chính bài này lấy lại được, và "moi" thành slug cũ.
    await admin(http().put(`/admin/posts/${id}`)).send(body({ slug: 'cu' })).expect(200);
    await http().get('/posts/cu').expect(200);
    expect((await http().get('/posts/moi')).body).toEqual({ redirectTo: 'cu' });

    // Gỡ bài: cả slug và slug cũ đều 404.
    await admin(http().post(`/admin/posts/${id}/unpublish`)).expect(200);
    await http().get('/posts/cu').expect(404);
    await http().get('/posts/moi').expect(404);
    await admin(http().delete(`/admin/posts/${id}`)).expect(204);
  });

  it('xem trước bản nháp chỉ với X-Internal-Key', async () => {
    await admin(http().post('/admin/posts')).send(body({ slug: 'nhap' })).expect(201);
    await http().get('/posts/nhap/preview?locale=vi').expect(403);
    const res = await http().get('/posts/nhap/preview?locale=vi').set('X-Internal-Key', INTERNAL_KEY).expect(200);
    expect(res.body).toMatchObject({ slug: 'nhap', title: 'Đà Lạt mùa sương' });
    expect(res.headers['cache-control']).toBe('no-store');
    await http().get('/posts/nhap').expect(404);
  });

  it('kiểm tra nội dung Tiptap và ảnh', async () => {
    const iframe = await admin(http().post('/admin/posts'))
      .send({ translations: { vi: vi('x', doc({ type: 'iframe', attrs: { src: 'https://evil' } })) } })
      .expect(400);
    expect(Object.keys(iframe.body.errors)[0]).toMatch(/^translations\.vi\.content/);

    const processing = await readyMedia('processing');
    const notReady = await admin(http().post('/admin/posts'))
      .send({ translations: { vi: vi('x', doc({ type: 'image', attrs: { mediaId: processing } })) } })
      .expect(400);
    expect(notReady.body.errors).toEqual({ 'translations.vi.content': 'Ảnh không có hoặc chưa xử lý xong' });

    const none = await admin(http().post('/admin/posts')).send({ translations: {} }).expect(400);
    expect(none.body.errors).toEqual({ translations: 'Cần ít nhất một ngôn ngữ' });

    // Ảnh trong bài (ở bản nháp hay bản đã đăng) thì không xoá được khỏi thư viện.
    const inline = await readyMedia();
    const withImage = await admin(http().post('/admin/posts'))
      .send({ slug: 'co-anh', translations: { vi: vi('Có ảnh', doc({ type: 'image', attrs: { mediaId: inline, caption: 'Hồ' } })) } })
      .expect(201);
    await admin(http().post(`/admin/posts/${withImage.body.id}/publish`)).expect(200);
    const blocked = await admin(http().delete(`/admin/media/${inline}`)).expect(409);
    expect(blocked.body.message).toContain('blog/co-anh');
    // Bỏ ảnh khỏi bản nháp: bản đã đăng vẫn dùng ảnh nên vẫn bị chặn.
    await admin(http().put(`/admin/posts/${withImage.body.id}`)).send({ slug: 'co-anh', translations: { vi: vi('Có ảnh') } }).expect(200);
    await admin(http().delete(`/admin/media/${inline}`)).expect(409);
    // Xoá bài thì xoá được ảnh.
    await admin(http().delete(`/admin/posts/${withImage.body.id}`)).expect(204);
    await admin(http().delete(`/admin/media/${inline}`)).expect(204);
  });

  it('ảnh bị xoá giữa lúc kiểm tra và lúc ghi: 400, không ghi dở bài nào', async () => {
    const { MediaService } = await import('../src/media/media.service.js');
    // Bước kiểm tra thấy ảnh, nhưng ảnh không còn khi ghi.
    const missing = vitest.spyOn(app.get(MediaService), 'missing').mockResolvedValue([]);
    try {
      const gone = 'goneimage0000000000000000';
      const before = await prisma.post.count();
      const created = await admin(http().post('/admin/posts'))
        .send({ slug: 'anh-mat', translations: { vi: vi('Ảnh mất', doc({ type: 'image', attrs: { mediaId: gone } })) } })
        .expect(400);
      expect(created.body.errors).toEqual({ 'translations.vi.content': 'Ảnh không có hoặc chưa xử lý xong' });
      expect(await prisma.post.count()).toBe(before);

      const cover = await admin(http().post('/admin/posts')).send(body({ slug: 'bia-mat', coverMediaId: gone })).expect(400);
      expect(cover.body.errors).toEqual({ coverMediaId: 'Ảnh không có hoặc chưa xử lý xong' });

      // Sửa bài có sẵn: bản nháp giữ nguyên như trước.
      missing.mockRestore();
      const post = await admin(http().post('/admin/posts')).send(body({ slug: 'giu-nguyen' })).expect(201);
      vitest.spyOn(app.get(MediaService), 'missing').mockResolvedValue([]);
      await admin(http().put(`/admin/posts/${post.body.id}`))
        .send({ slug: 'giu-nguyen', translations: { vi: vi('Đổi', doc({ type: 'image', attrs: { mediaId: gone } })) } })
        .expect(400);
      const after = await admin(http().get(`/admin/posts/${post.body.id}`)).expect(200);
      expect(after.body.translations.vi.title).toBe('Đà Lạt mùa sương');
    } finally {
      vitest.restoreAllMocks();
    }
  });
});
