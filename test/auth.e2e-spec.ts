import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createTestDatabase, type TestDatabase } from './helpers/test-database.js';

const INTERNAL_KEY = 'k'.repeat(40);
const EMAIL = 'admin@example.com';
const PASSWORD = 'correct horse battery staple';

describe('Auth (e2e)', () => {
  let db: TestDatabase;
  let app: INestApplication;

  beforeAll(async () => {
    db = await createTestDatabase();
    // Module options đọc biến môi trường lúc import AppModule: đặt trước khi import.
    Object.assign(process.env, {
      DATABASE_URL: db.url,
      NODE_ENV: 'test',
      SITE_URL: 'http://localhost:3000',
      API_INTERNAL_KEY: INTERNAL_KEY,
      SIGN_IN_RATE_LIMIT: '100',
    });
    const { AppModule } = await import('../src/app.module.js');
    const { configureApp } = await import('../src/configure-app.js');
    const { AdminsRepository } = await import('../src/auth/admins.repository.js');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 })) // mặc định ~0.3 s và 128 MiB mỗi lần băm
      .compile();
    app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ logger: false }));
    await app.init();

    await app.get(AdminsRepository).create(EMAIL, await app.get(PasswordHasher).hash(PASSWORD));
  });

  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  const signIn = (email: string, password: string) =>
    request(app.getHttpServer()).post('/auth/sign-in').send({ email, password });

  it('trả 401 với cùng một câu trả lời cho sai mật khẩu và email không tồn tại', async () => {
    const wrongPassword = await signIn(EMAIL, 'wrong password!').expect(401);
    const unknownEmail = await signIn('nobody@example.com', 'wrong password!').expect(401);
    expect(wrongPassword.body).toEqual(unknownEmail.body);
  });

  it('trả 400 kèm lỗi theo từng trường khi body sai', async () => {
    const res = await request(app.getHttpServer()).post('/auth/sign-in').send({ email: 'x' }).expect(400);
    expect(res.body).toMatchObject({ statusCode: 400, message: 'Validation failed' });
    expect(Object.keys(res.body.errors)).toEqual(expect.arrayContaining(['email', 'password']));
  });

  it('đăng nhập, đọc /auth/me, rồi đăng xuất', async () => {
    const res = await signIn(EMAIL.toUpperCase(), PASSWORD).expect(200);
    expect(res.body).toEqual({ id: expect.any(String), email: EMAIL });
    const setCookie = res.headers['set-cookie']?.[0] ?? '';
    expect(setCookie).toMatch(/^__Host-sid=.+; .*HttpOnly/);
    expect(setCookie).toMatch(/Secure/);
    expect(setCookie).toMatch(/SameSite=Lax/);
    const cookie = setCookie.split(';')[0];

    const me = await request(app.getHttpServer()).get('/auth/me').set('Cookie', cookie).expect(200);
    expect(me.body.email).toBe(EMAIL);
    expect(me.headers['cache-control']).toBe('no-store');

    // Request thay đổi dữ liệu từ site khác bị chặn, phiên vẫn còn.
    await request(app.getHttpServer())
      .post('/auth/sign-out')
      .set('Cookie', cookie)
      .set('Sec-Fetch-Site', 'cross-site')
      .set('Origin', 'https://evil.example')
      .expect(403);
    await request(app.getHttpServer()).get('/auth/me').set('Cookie', cookie).expect(200);

    await request(app.getHttpServer()).post('/auth/sign-out').set('Cookie', cookie).expect(204);
    await request(app.getHttpServer()).get('/auth/me').set('Cookie', cookie).expect(401);
  });

  it('chặn đăng nhập từ site khác (login CSRF)', async () => {
    await signIn(EMAIL, PASSWORD).set('Sec-Fetch-Site', 'cross-site').set('Origin', 'https://evil.example').expect(403);
  });

  it('cho phép đăng nhập từ SITE_URL (Next chuyển tiếp qua rewrites)', async () => {
    await signIn(EMAIL, PASSWORD).set('Sec-Fetch-Site', 'cross-site').set('Origin', 'http://localhost:3000').expect(200);
  });

  it('trả 401 cho route cần đăng nhập khi không có cookie', async () => {
    await request(app.getHttpServer()).get('/auth/me').expect(401);
  });

  it('health và ready trả lời khi không đăng nhập', async () => {
    await request(app.getHttpServer()).get('/health').expect(200, { status: 'ok' });
    const ready = await request(app.getHttpServer()).get('/ready').expect(200);
    expect(ready.body.info.database.status).toBe('up');
  });

  it('bỏ qua giới hạn request khi có đúng X-Internal-Key, và chặn 429 khi không có', async () => {
    // Giới hạn được đọc lúc có request: hạ xuống dưới số lần các test trước đã đăng nhập.
    process.env.SIGN_IN_RATE_LIMIT = '2';
    const limited = await signIn(EMAIL, 'wrong password!').expect(429);
    expect(limited.headers['retry-after']).toBeDefined();
    await signIn(EMAIL, 'wrong password!').set('X-Internal-Key', 'x'.repeat(40)).expect(429);
    await signIn(EMAIL, 'wrong password!').set('X-Internal-Key', INTERNAL_KEY).expect(401);
  });
});
