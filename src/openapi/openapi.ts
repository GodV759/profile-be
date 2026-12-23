import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';

export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('profile-be')
    .setDescription('API cho trang cá nhân: nội dung, Photos, Blog và trang quản trị.')
    .setVersion('1.0')
    .addCookieAuth('__Host-sid')
    .build();
  return SwaggerModule.createDocument(app, config);
}

/** Swagger UI ở /docs và JSON ở /docs-json. Chỉ bật khi không phải production. */
export function setupOpenApi(app: INestApplication): void {
  SwaggerModule.setup('docs', app, () => buildOpenApiDocument(app));
}
