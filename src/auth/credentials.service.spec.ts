import { PasswordHasher } from '@nestjs/authentication';
import type { AdminsRepository } from './admins.repository.js';
import { CredentialsService } from './credentials.service.js';

describe('CredentialsService', () => {
  const hasher = new PasswordHasher({ logN: 10 });
  const admin = { id: 'a1', email: 'admin@example.com' };

  function setup(found: { admin: typeof admin; passwordHash: string } | null, serviceHasher = hasher) {
    const admins = {
      findCredentials: vi.fn().mockResolvedValue(found),
      updatePasswordHash: vi.fn(),
    };
    return { admins, service: new CredentialsService(admins as unknown as AdminsRepository, serviceHasher) };
  }

  it('trả admin khi đúng mật khẩu', async () => {
    const { service } = setup({ admin, passwordHash: await hasher.hash('right password') });
    await expect(service.verify(admin.email, 'right password')).resolves.toEqual(admin);
  });

  it('trả null khi sai mật khẩu', async () => {
    const { service } = setup({ admin, passwordHash: await hasher.hash('right password') });
    await expect(service.verify(admin.email, 'wrong password')).resolves.toBeNull();
  });

  it('vẫn kiểm tra hash (giả) khi email không tồn tại, để thời gian trả lời giống nhau', async () => {
    const verify = vi.spyOn(hasher, 'verify');
    const { service } = setup(null);
    await expect(service.verify('nobody@example.com', 'whatever')).resolves.toBeNull();
    expect(verify).toHaveBeenCalledWith('whatever', undefined);
    verify.mockRestore();
  });

  it('băm lại mật khẩu khi hash cũ dùng tham số yếu hơn', async () => {
    // logN thấp nhất thư viện cho phép là 10; cấu hình mới mạnh hơn một bậc.
    const stronger = new PasswordHasher({ logN: 11 });
    const { admins, service } = setup({ admin, passwordHash: await hasher.hash('right password') }, stronger);
    await service.verify(admin.email, 'right password');
    expect(admins.updatePasswordHash).toHaveBeenCalledWith(admin.id, expect.stringMatching(/^\$scrypt\$/));
  });
});
