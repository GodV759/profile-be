/** Admin đã đăng nhập, như `@CurrentUser()` trả về. Không bao giờ chứa password hash. */
export interface AdminUser {
  id: string;
  email: string;
}

declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: AdminUser;
  }
}
