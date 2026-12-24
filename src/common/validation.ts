import { BadRequestException, StandardSchemaValidationPipe, type StandardSchemaValidationPipeOptions } from '@nestjs/common';

type Issues = Parameters<NonNullable<StandardSchemaValidationPipeOptions['exceptionFactory']>>[0];

/**
 * Lỗi validate theo quy ước API:
 * `{ statusCode: 400, message: 'Validation failed', errors: { 'paragraphs.1': '...' } }`
 * để form admin gắn lỗi vào từng trường. Lỗi đầu tiên của mỗi trường được giữ.
 */
export function validationErrors(issues: Issues): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const path = (issue.path ?? [])
      .map((segment) => (typeof segment === 'object' ? segment.key : segment))
      .map(String)
      .join('.');
    const key = path || '_';
    errors[key] ??= issue.message;
  }
  return errors;
}

/** 400 theo quy ước API, cho lỗi mà service tự phát hiện (ảnh không có, con trỏ hỏng...). */
export function validationFailed(errors: Record<string, string>): BadRequestException {
  return new BadRequestException({ statusCode: 400, message: 'Validation failed', errors });
}

export function createValidationPipe() {
  return new StandardSchemaValidationPipe({
    exceptionFactory: (issues) => validationFailed(validationErrors(issues)),
  });
}
