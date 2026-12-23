import type { ConfigService } from '@nestjs/config';
import { fakeNext } from '../../test/helpers/fake-next.js';
import type { Env } from '../config/env.js';
import { RevalidateService } from './revalidate.service.js';

const SECRET = 's'.repeat(32);

function service(env: Partial<Env>) {
  const config = { get: (name: keyof Env) => env[name] } as unknown as ConfigService<Env, true>;
  return new RevalidateService(config);
}

describe('RevalidateService', () => {
  it('gửi tag và secret, trả true khi Next trả 200', async () => {
    const next = await fakeNext([200]);
    try {
      const ok = await service({ REVALIDATE_URL: next.url, REVALIDATE_SECRET: SECRET }).revalidate(['content:home']);
      expect(ok).toBe(true);
      expect(next.received).toEqual([{ secret: SECRET, body: { tags: ['content:home'] } }]);
    } finally {
      next.close();
    }
  });

  it('thử lại khi Next lỗi 5xx', async () => {
    const next = await fakeNext([503, 200]);
    try {
      expect(await service({ REVALIDATE_URL: next.url, REVALIDATE_SECRET: SECRET }).revalidate(['x'])).toBe(true);
      expect(next.received).toHaveLength(2);
    } finally {
      next.close();
    }
  });

  it('không thử lại khi Next từ chối (4xx)', async () => {
    const next = await fakeNext([401, 200]);
    try {
      expect(await service({ REVALIDATE_URL: next.url, REVALIDATE_SECRET: SECRET }).revalidate(['x'])).toBe(false);
      expect(next.received).toHaveLength(1);
    } finally {
      next.close();
    }
  });

  it('trả false khi chưa cấu hình', async () => {
    expect(await service({}).revalidate(['x'])).toBe(false);
  });
});
