import type { AuthenticationStorage } from '@nestjs/authentication';
import { authenticationStoreContract } from '@nestjs/authentication/testing';
import type { ConfigService } from '@nestjs/config';
import { PrismaSessionStore } from '../src/auth/prisma-session.store.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestDatabase, type TestDatabase } from './helpers/test-database.js';

/** Bộ test hợp đồng của @nestjs/authentication cho store session, kèm các trường hợp chạy đồng thời. */
describe('PrismaSessionStore (contract)', () => {
  let db: TestDatabase;
  let prisma: PrismaService;
  const storage = { registerSource: () => undefined } as unknown as AuthenticationStorage;

  beforeAll(async () => {
    db = await createTestDatabase();
    const config = { get: () => db.url } as unknown as ConfigService<never, true>;
    prisma = new PrismaService(config);
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await db?.drop();
  });

  const cases = authenticationStoreContract(
    async () => {
      await prisma.authSession.deleteMany();
      return { sessions: new PrismaSessionStore(prisma, storage) };
    },
    { contracts: ['sessions'], concurrent: true },
  );

  for (const contractCase of cases) {
    it(contractCase.name, () => contractCase.run());
  }
});
