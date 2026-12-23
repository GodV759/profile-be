import { z } from 'zod';

/** Every error body: Nest's default, plus `errors` (field path → message) when validation fails. */
export const apiErrorSchema = z.object({
  statusCode: z.number(),
  message: z.string(),
  error: z.string().optional(),
  errors: z.record(z.string(), z.string()).optional(),
});
