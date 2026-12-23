import { Body, Controller, Get, HttpCode, HttpStatus, Post, UnauthorizedException } from '@nestjs/common';
import { CurrentUser, Public, SignInService } from '@nestjs/authentication';
import { Throttle } from '@nestjs/throttler';
import {
  ApiBadRequestResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { apiErrorSchema } from '../common/openapi-schemas.js';
import type { AdminUser } from './admin-user.js';
import { adminUserSchema, signInSchema, type SignIn } from './auth.schemas.js';
import { CredentialsService } from './credentials.service.js';
import { SIGN_IN_THROTTLE } from './sign-in-throttle.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly credentials: CredentialsService,
    private readonly signInService: SignInService,
  ) {}

  @Public()
  @Throttle(SIGN_IN_THROTTLE)
  @Post('sign-in')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ description: 'Đăng nhập thành công; cookie phiên được đặt trong Set-Cookie', standardSchema: adminUserSchema })
  @ApiBadRequestResponse({ description: 'Dữ liệu không hợp lệ', standardSchema: apiErrorSchema })
  @ApiUnauthorizedResponse({ description: 'Sai email hoặc mật khẩu', standardSchema: apiErrorSchema })
  @ApiTooManyRequestsResponse({ description: 'Thử quá nhiều lần', standardSchema: apiErrorSchema })
  async signIn(@Body({ schema: signInSchema }) body: SignIn): Promise<AdminUser> {
    const admin = await this.credentials.verify(body.email, body.password);
    // Cùng một câu trả lời cho sai email và sai mật khẩu.
    if (!admin) throw new UnauthorizedException('Sai email hoặc mật khẩu');
    await this.signInService.signIn(admin.id, { method: 'password' });
    return admin;
  }

  @Post('sign-out')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Đã đăng xuất, cookie phiên bị xoá' })
  async signOut(): Promise<void> {
    await this.signInService.signOut();
  }

  @Get('me')
  @ApiOkResponse({ description: 'Admin đang đăng nhập', standardSchema: adminUserSchema })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập', standardSchema: apiErrorSchema })
  me(@CurrentUser() admin: AdminUser): AdminUser {
    return admin;
  }
}
