import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { fakeNext, type FakeNext } from './helpers/fake-next.js';
import { createTestDatabase, type TestDatabase } from './helpers/test-database.js';

const INTERNAL_KEY = 'k'.repeat(40);
const SECRET = 'r'.repeat(32);
const EMAIL = 'admin@example.com';
const PASSWORD = 'correct horse battery staple';
const ORIGIN = 'http://localhost:3000';

describe('Content (e2e)', () => {
  let db: TestDatabase;
  let app: INestApplication;
  let next: FakeNext;
  /** Mã trả về tiếp theo của Next giả; rỗng thì 200. */
  const nextStatuses: number[] = [];
  let cookie: string;
  let seed: typeof import('../src/content/content.seed-data.js').SEED;

  beforeAll(async () => {
    db = await createTestDatabase();
    next = await fakeNext(nextStatuses);
    Object.assign(process.env, {
      DATABASE_URL: db.url,
      NODE_ENV: 'test',
      SITE_URL: ORIGIN,
      API_INTERNAL_KEY: INTERNAL_KEY,
      SIGN_IN_RATE_LIMIT: '100',
      REVALIDATE_URL: next.url,
      REVALIDATE_SECRET: SECRET,
    });
    const { AppModule } = await import('../src/app.module.js');
    const { configureApp } = await import('../src/configure-app.js');
    const { AdminsRepository } = await import('../src/auth/admins.repository.js');
    ({ SEED: seed } = await import('../src/content/content.seed-data.js'));

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ logger: false }));
    await app.init();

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
  // Như trình duyệt trên trang admin: cùng origin, kèm cookie phiên.
  const admin = <T extends request.Test>(req: T) => req.set('Cookie', cookie).set('Origin', ORIGIN);

  it('trả 404 khi chưa có nội dung, rồi seed tạo đủ và chạy lại không đổi gì', async () => {
    await http().get('/content/home?locale=vi').expect(404);
    const { PrismaService } = await import('../src/prisma/prisma.service.js');
    const { seedContent } = await import('../src/content/content.seed.js');
    expect(await seedContent(app.get(PrismaService))).toBe(7);
    expect(await seedContent(app.get(PrismaService))).toBe(0);

    const res = await http().get('/content/home?locale=vi').expect(200);
    expect(res.body).toMatchObject({ locale: 'vi', fallback: false, content: seed.home.vi });
    expect(res.headers['cache-control']).toBe('public, max-age=60, stale-while-revalidate=300');
    const profile = await http().get('/content/profile').expect(200);
    expect(profile.body.content).toEqual(seed.profile.shared);
  });

  it('kiểm tra locale', async () => {
    const res = await http().get('/content/home?locale=fr').expect(400);
    expect(res.body.message).toBe('Validation failed');
    await http().get('/content/home').expect(200); // mặc định en
  });

  it('route admin cần đăng nhập', async () => {
    await http().get('/admin/content/home').expect(401);
    await http().put('/admin/content/home/vi').set('Origin', ORIGIN).send(seed.home.vi).expect(401);
  });

  it('lưu nháp không đổi trang công khai; đăng thì đổi và báo Next', async () => {
    const intro = 'Đoạn giới thiệu mới';
    const saved = await admin(http().put('/admin/content/home/vi')).send({ ...seed.home.vi, intro }).expect(200);
    expect(saved.body.draft.intro).toBe(intro);
    expect(saved.body.published.intro).toBe(seed.home.vi.intro);

    const before = await http().get('/content/home?locale=vi').expect(200);
    expect(before.body.content.intro).toBe(seed.home.vi.intro);

    // Bản nháp xem được qua route xem trước, chỉ với X-Internal-Key.
    await http().get('/content/home/preview?locale=vi').expect(403);
    const preview = await http()
      .get('/content/home/preview?locale=vi')
      .set('X-Internal-Key', INTERNAL_KEY)
      .expect(200);
    expect(preview.body.content.intro).toBe(intro);
    expect(preview.headers['cache-control']).toBe('no-store');

    next.received.length = 0;
    const published = await admin(http().post('/admin/content/home/publish')).expect(200);
    expect(published.body).toEqual({ publishedAt: expect.any(String), revalidated: true });
    expect(next.received).toEqual([{ secret: SECRET, body: { tags: ['content:home'] } }]);

    const after = await http().get('/content/home?locale=vi').expect(200);
    expect(after.body.content.intro).toBe(intro);
    // Bản tiếng Anh cũng được đăng lại, không đổi nội dung.
    const en = await http().get('/content/home?locale=en').expect(200);
    expect(en.body.content.intro).toBe(seed.home.en.intro);
  });

  it('trả lỗi theo từng trường khi nội dung sai', async () => {
    const res = await admin(http().put('/admin/content/about/en'))
      .send({ ...seed.about.en, paragraphs: ['ok', ''], quote: undefined })
      .expect(400);
    expect(res.body).toEqual({
      statusCode: 400,
      message: 'Validation failed',
      errors: { quote: expect.any(String), 'paragraphs.1': 'Không được để trống' },
    });
  });

  it('trả 404 cho key hoặc locale không có', async () => {
    await admin(http().get('/admin/content/nope')).expect(404);
    await admin(http().put('/admin/content/profile/vi')).send(seed.profile.shared).expect(404);
    await admin(http().put('/admin/content/home/shared')).send(seed.home.en).expect(404);
  });

  it('form admin nhận mọi locale của key', async () => {
    const res = await admin(http().get('/admin/content/profile')).expect(200);
    expect(res.body).toMatchObject({ key: 'profile', localized: false, locales: ['shared'] });
    expect(res.body.entries.shared.published).toEqual(seed.profile.shared);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('trả revalidated: false khi Next lỗi, và cho gọi lại sau', async () => {
    nextStatuses.push(500, 500, 500);
    next.received.length = 0;
    const res = await admin(http().post('/admin/content/garage/publish')).expect(200);
    expect(res.body.revalidated).toBe(false);
    expect(next.received).toHaveLength(3);

    const again = await admin(http().post('/admin/content/garage/revalidate')).expect(200);
    expect(again.body).toEqual({ revalidated: true });
    expect(next.received.at(-1)).toEqual({ secret: SECRET, body: { tags: ['content:garage'] } });
  });

  it('chặn request ghi từ site khác', async () => {
    await http()
      .put('/admin/content/home/vi')
      .set('Cookie', cookie)
      .set('Origin', 'https://evil.example')
      .set('Sec-Fetch-Site', 'cross-site')
      .send(seed.home.vi)
      .expect(403);
  });
});
