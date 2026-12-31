import { z } from 'zod';

export const email = z.string().trim().email('Enter a valid email address.');
export const newPassword = z.string().min(10, 'Use at least 10 characters.').max(200)
  .refine((v) => /[a-z]/i.test(v) && /\d/.test(v), 'Include both letters and numbers.');
