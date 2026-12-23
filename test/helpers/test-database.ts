import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import pg from 'pg';

/**
 * Postgres cho test e2e: mỗi file test một schema riêng (Vitest chạy các file song song),
 * áp dụng toàn bộ migration, xoá schema khi xong.
 *
 * `TEST_DATABASE_URL` mặc định trỏ vào `db` của compose.yaml (cổng 5440).
 */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://profile:profile@localhost:5440/profile';

export interface TestDatabase {
  /** URL có `?schema=`, dùng làm DATABASE_URL của app. */
  url: string;
  schema: string;
  drop(): Promise<void>;
}

export async function createTestDatabase(): Promise<TestDatabase> {
  const schema = `test_${randomBytes(6).toString('hex')}`;
  const url = new URL(TEST_DATABASE_URL);
  url.searchParams.set('schema', schema);

  const root = resolve(import.meta.dirname, '../..');
  execFileSync(resolve(root, 'node_modules/.bin/prisma'), ['migrate', 'deploy'], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: url.toString(), DATABASE_URL_DIRECT: '' },
    stdio: 'pipe',
  });

  return {
    url: url.toString(),
    schema,
    async drop() {
      const client = new pg.Client({ connectionString: TEST_DATABASE_URL });
      await client.connect();
      try {
        await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      } finally {
        await client.end();
      }
    },
  };
}
