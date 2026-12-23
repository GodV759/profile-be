import { z } from 'zod';

export const signInSchema = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  // Không kiểm tra độ dài tối thiểu ở đây: luật mật khẩu áp dụng lúc tạo, không lúc đăng nhập.
  password: z.string().min(1).max(4096),
});
export type SignIn = z.infer<typeof signInSchema>;

/** Luật mật khẩu khi tạo hoặc đổi mật khẩu admin. */
export const newPasswordSchema = z.string().min(12, 'Mật khẩu cần ít nhất 12 ký tự').max(4096);

/** Admin trả về cho trình duyệt: không bao giờ kèm hash mật khẩu. */
export const adminUserSchema = z.object({ id: z.string(), email: z.string() });
