import type { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import path from 'node:path';
import { z } from 'zod';
import { sendError } from '../types/api.js';

export const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export type AllowedMimeType = (typeof ALLOWED_MIME_TYPES)[number];

export const ATTACHMENT_CATEGORIES = [
  'invoice',
  'bill',
  'delivery_document',
  'other',
] as const;

export type AttachmentCategory = (typeof ATTACHMENT_CATEGORIES)[number];

export const MAX_ATTACHMENT_SIZE_BYTES = 10 * 1024 * 1024; // 10 MiB
export const MAX_ATTACHMENTS_PER_PURCHASE = 10;

/**
 * Zod schema for attachment category.
 */
export const attachmentCategorySchema = z
  .enum(ATTACHMENT_CATEGORIES)
  .optional()
  .default('invoice');

/**
 * Configure bounded in-memory Multer parser.
 */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_ATTACHMENT_SIZE_BYTES,
    files: 1,
  },
});

/**
 * Express middleware for parsing single multipart file named 'file'.
 */
export function parseSingleAttachment(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  upload.single('file')(req, res, (err: unknown) => {
    if (err) {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          sendError(res, 'File size exceeds maximum allowed limit of 10 MiB', 422);
          return;
        }
        if (err.code === 'LIMIT_UNEXPECTED_FILE') {
          sendError(
            res,
            `Unexpected field "${err.field}". Attachments must be uploaded using field "file"`,
            422
          );
          return;
        }
        sendError(res, `Upload error: ${err.message}`, 422);
        return;
      }
      sendError(res, 'Malformed multipart upload request', 400);
      return;
    }

    if (!req.file) {
      sendError(res, 'A file must be provided for upload', 422);
      return;
    }

    next();
  });
}

/**
 * Inspects buffer magic bytes to detect actual file type.
 * Rejects SVGs, HTML, and executables.
 */
export function detectFileSignature(buffer: Buffer): AllowedMimeType | null {
  if (!buffer || buffer.length < 4) {
    return null;
  }

  // 1. Executables check (MZ for Windows PE, ELF for Linux, #! for scripts)
  if (
    (buffer[0] === 0x4d && buffer[1] === 0x5a) || // MZ
    (buffer[0] === 0x7f && buffer.subarray(1, 4).toString('ascii') === 'ELF') || // ELF
    (buffer[0] === 0x23 && buffer[1] === 0x21) // #!
  ) {
    return null;
  }

  // 2. Reject SVG and HTML embedded in text
  const headerPreview = buffer.subarray(0, 1024).toString('utf8', 0, 1024).toLowerCase();
  if (
    headerPreview.includes('<svg') ||
    headerPreview.includes('xmlns="http://www.w3.org/2000/svg"') ||
    headerPreview.includes('<!doctype html') ||
    headerPreview.includes('<html') ||
    headerPreview.includes('<script')
  ) {
    return null;
  }

  // 3. JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // 4. PNG: 89 50 4E 47 0D 0A 1A 0A
  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(pngMagic)) {
    return 'image/png';
  }

  // 5. WebP: 'RIFF' .... 'WEBP'
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  // 6. PDF: '%PDF-'
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    // Basic structure validation: check that it has %%EOF marker
    const tailLength = Math.min(1024, buffer.length);
    const tail = buffer.subarray(buffer.length - tailLength).toString('ascii');
    if (tail.includes('%%EOF')) {
      return 'application/pdf';
    }
    // If not in the very end tail, check overall content (some PDFs have trailer metadata after %%EOF)
    if (buffer.toString('ascii').includes('%%EOF')) {
      return 'application/pdf';
    }
  }

  return null;
}

function createValidationError(code: string, message: string): Error {
  const err = new Error(`${code}: ${message}`);
  (err as any).code = code;
  return err;
}

/**
 * Validates uploaded file and returns sanitized metadata.
 */
export function validateAttachment(file: Express.Multer.File): {
  detectedMimeType: AllowedMimeType;
  safeFileName: string;
  safeExtension: string;
} {
  if (!file || !file.buffer || file.buffer.length === 0) {
    throw createValidationError('EMPTY_FILE', 'File buffer cannot be empty');
  }

  if (file.buffer.length > MAX_ATTACHMENT_SIZE_BYTES) {
    throw createValidationError(
      'FILE_TOO_LARGE',
      'File size exceeds maximum allowed limit of 10 MiB'
    );
  }

  const detected = detectFileSignature(file.buffer);
  if (!detected) {
    throw createValidationError(
      'INVALID_FILE_SIGNATURE',
      'Invalid file signature or disallowed file format'
    );
  }

  // Normalize declared MIME type
  let declared = file.mimetype.toLowerCase().trim();
  if (declared === 'image/jpg') {
    declared = 'image/jpeg';
  }

  if (declared !== detected) {
    throw createValidationError(
      'MIME_TYPE_MISMATCH',
      'Declared MIME type does not match file signature'
    );
  }

  // Sanitize filename
  const baseName = path.basename(file.originalname || 'document');
  const safeBase = baseName.replace(/[^\w.-]/g, '_').substring(0, 150);

  const extensions: Record<AllowedMimeType, string> = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'application/pdf': '.pdf',
  };

  return {
    detectedMimeType: detected,
    safeFileName: safeBase || `attachment${extensions[detected]}`,
    safeExtension: extensions[detected],
  };
}
