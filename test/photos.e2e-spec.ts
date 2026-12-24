import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { fakeNext, type FakeNext } from './helpers/fake-next.js';
import { createTestDatabase, type TestDatabase } from './helpers/test-database.js';

const EMAIL = 'admin@example.com';
const PASSWORD = 'correct horse battery staple';
const ORIGIN = 'http://localhost:3000';
const MEDIA_URL = 'https://media.example.com';

describe('Photos (e2e)', () => {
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
      API_INTERNAL_KEY: 'k'.repeat(40),
      SIGN_IN_RATE_LIMIT: '100',
      REVALIDATE_URL: next.url,
      REVALIDATE_SECRET: 'r'.repeat(32),
      MEDIA_PUBLIC_URL: MEDIA_URL,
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

  /** Một ảnh đã xử lý xong trong thư viện (không cần file thật). */
  async function readyMedia(alt: { en?: string; vi?: string } = {}) {
    const media = await prisma.media.create({
      data: { filename: 'p.jpg', mime: 'image/jpeg', bytes: 1, status: 'ready', width: 800, height: 1000, alt },
    });
    const variants = [320, 640, 800].map((width) => ({
      width,
      height: width * 1.25,
      key: `media/${media.id}/${width}.webp`,
      bytes: 1,
    }));
    await prisma.media.update({ where: { id: media.id }, data: { variants } });
    return media.id;
  }

  const body = (mediaIds: string[], extra: object = {}) => ({
    caption: { vi: 'Đà Lạt mùa sương', en: '' },
    location: 'Đà Lạt',
    takenAt: '2026-11-02',
    mediaIds,
    ...extra,
  });

  async function publishedPost(mediaIds: string[]) {
    const created = await admin(http().post('/admin/photos')).send(body(mediaIds)).expect(201);
    await admin(http().post(`/admin/photos/${created.body.id}/publish`)).expect(200);
    return created.body.id as string;
  }

  it('route admin cần đăng nhập', async () => {
    await http().get('/admin/photos').expect(401);
    await http().post('/admin/photos').set('Origin', ORIGIN).send(body([])).expect(401);
  });

  it('bài ẩn không hiện; đăng thì hiện trên lưới, đúng thứ tự ảnh, và báo Next', async () => {
    const [a, b] = [await readyMedia({ vi: 'Hồ Xuân Hương' }), await readyMedia()];
    const created = await admin(http().post('/admin/photos')).send(body([])).expect(201);
    expect(created.body).toMatchObject({ status: 'hidden', publishedAt: null, items: [], takenAt: '2026-11-02' });
    const id = created.body.id as string;

    // Chưa có ảnh thì chưa đăng được.
    const empty = await admin(http().post(`/admin/photos/${id}/publish`)).expect(400);
    expect(empty.body.errors).toEqual({ mediaIds: 'Cần ít nhất một ảnh để đăng' });

    next.received.length = 0;
    const saved = await admin(http().put(`/admin/photos/${id}`)).send(body([b, a])).expect(200);
    expect(saved.body.items.map((m: { id: string }) => m.id)).toEqual([b, a]);
    expect(next.received).toEqual([]); // bài đang ẩn: không cần báo Next
    await http().get(`/photos/${id}`).expect(404);

    const published = await admin(http().post(`/admin/photos/${id}/publish`)).expect(200);
    expect(published.body).toMatchObject({ status: 'published', revalidated: true });
    expect(next.received.map((r) => r.body)).toEqual([{ tags: ['photos', `photo:${id}`] }]);

    const list = await http().get('/photos?locale=en').expect(200);
    expect(list.headers['cache-control']).toBe('public, max-age=60, stale-while-revalidate=300');
    const card = list.body.items.find((p: { id: string }) => p.id === id);
    // Không có chú thích tiếng Anh: dùng tiếng Việt.
    expect(card).toMatchObject({ caption: 'Đà Lạt mùa sương', location: 'Đà Lạt', count: 2 });
    expect(card.cover.id).toBe(b);

    const post = await http().get(`/photos/${id}?locale=vi`).expect(200);
    expect(post.body.items.map((m: { id: string }) => m.id)).toEqual([b, a]);
    expect(post.body.items[1]).toMatchObject({ alt: 'Hồ Xuân Hương', width: 800, height: 1000 });
    expect(post.body.items[1].variants[0]).toEqual({ width: 320, height: 400, url: `${MEDIA_URL}/media/${a}/320.webp` });

    // Ảnh đang dùng trong bài thì không xoá được.
    const blocked = await admin(http().delete(`/admin/media/${a}`)).expect(409);
    expect(blocked.body.message).toContain(`photos/${id}`);
    // Bài đã đăng không được bỏ hết ảnh.
    const noItems = await admin(http().put(`/admin/photos/${id}`)).send(body([])).expect(400);
    expect(noItems.body.errors).toEqual({ mediaIds: 'Bài đã đăng cần ít nhất một ảnh' });
  });

  it('gỡ bài thì biến khỏi trang công khai; đăng lại giữ ngày đăng đầu tiên', async () => {
    const id = await publishedPost([await readyMedia()]);
    const first = (await admin(http().get(`/admin/photos/${id}`))).body.publishedAt;

    await admin(http().post(`/admin/photos/${id}/unpublish`)).expect(200);
    await http().get(`/photos/${id}`).expect(404);
    const list = await http().get('/photos').expect(200);
    expect(list.body.items.map((p: { id: string }) => p.id)).not.toContain(id);

    const again = await admin(http().post(`/admin/photos/${id}/publish`)).expect(200);
    expect(again.body.publishedAt).toBe(first);
  });

  it('phân trang bằng con trỏ, mới nhất trước', async () => {
    await prisma.photoItem.deleteMany();
    await prisma.photoPost.deleteMany();
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push(await publishedPost([await readyMedia()]));

    const page1 = await http().get('/photos?limit=2').expect(200);
    expect(page1.body.total).toBe(3);
    expect(page1.body.items.map((p: { id: string }) => p.id)).toEqual([ids[2], ids[1]]);
    const page2 = await http().get(`/photos?limit=2&cursor=${page1.body.nextCursor}`).expect(200);
    expect(page2.body.items.map((p: { id: string }) => p.id)).toEqual([ids[0]]);
    expect(page2.body.nextCursor).toBeNull();

    await http().get('/photos?cursor=rubbish').expect(400);
    await http().get('/photos?limit=500').expect(400);

    const adminList = await admin(http().get('/admin/photos?limit=2')).expect(200);
    expect(adminList.body.items).toHaveLength(2);
    expect(adminList.body.nextCursor).toEqual(expect.any(String));
  });

  it('kiểm tra ảnh và các trường khi lưu', async () => {
    const ready = await readyMedia();
    const processing = await prisma.media.create({
      data: { filename: 'x.jpg', mime: 'image/jpeg', bytes: 1, status: 'processing' },
    });

    const dup = await admin(http().post('/admin/photos')).send(body([ready, ready])).expect(400);
    expect(dup.body.errors).toEqual({ mediaIds: 'Mỗi ảnh chỉ một lần trong bài' });
    const notReady = await admin(http().post('/admin/photos')).send(body([ready, processing.id])).expect(400);
    expect(notReady.body.errors).toEqual({ 'mediaIds.1': 'Ảnh không có hoặc chưa xử lý xong' });
    const date = await admin(http().post('/admin/photos')).send(body([ready], { takenAt: '2026-13-40' })).expect(400);
    expect(Object.keys(date.body.errors)).toEqual(['takenAt']);
    const tooMany = await admin(http().post('/admin/photos')).send(body(Array.from({ length: 11 }, (_, i) => `m${i}`))).expect(400);
    expect(tooMany.body.errors.mediaIds).toBe('Tối đa 10 ảnh');
  });

  it('xoá bài giữ lại ảnh trong thư viện', async () => {
    const media = await readyMedia();
    const id = await publishedPost([media]);
    next.received.length = 0;
    await admin(http().delete(`/admin/photos/${id}`)).expect(204);
    expect(next.received.map((r) => r.body)).toEqual([{ tags: ['photos', `photo:${id}`] }]);
    await admin(http().get(`/admin/photos/${id}`)).expect(404);
    await admin(http().get(`/admin/media/${media}`)).expect(200);
    await admin(http().delete(`/admin/media/${media}`)).expect(204);
  });
});
