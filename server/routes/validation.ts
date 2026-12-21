import type { Response } from 'express';
import type { z } from 'zod';

export function sendValidationError(res: Response, error: z.ZodError): void {
  res.status(400).json({
    error: 'Validation failed',
    issues: error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    })),
  });
}

export function getRouteParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}
