import {
  PutObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { getS3Client, getR2Config } from '../config/r2.js';

export interface StorageUploadParams {
  key: string;
  buffer: Buffer;
  contentType: string;
  metadata?: Record<string, string>;
}

export interface PresignedDownloadParams {
  key: string;
  originalFileName: string;
  contentType: string;
  expiresInSeconds?: number;
}

/**
 * Uploads a buffer to Cloudflare R2 private bucket.
 */
export async function uploadObject(params: StorageUploadParams): Promise<void> {
  const client = getS3Client();
  const config = getR2Config();

  const command = new PutObjectCommand({
    Bucket: config.bucketName,
    Key: params.key,
    Body: params.buffer,
    ContentType: params.contentType,
    Metadata: params.metadata,
  });

  await client.send(command);
}

/**
 * Deletes an object from Cloudflare R2 bucket.
 */
export async function deleteObject(key: string): Promise<void> {
  const client = getS3Client();
  const config = getR2Config();

  const command = new DeleteObjectCommand({
    Bucket: config.bucketName,
    Key: key,
  });

  await client.send(command);
}

/**
 * Generates a short-lived presigned GET URL for secure downloading/viewing.
 * Sets Content-Disposition header with the sanitized original filename.
 */
export async function getPresignedDownloadUrl(
  params: PresignedDownloadParams
): Promise<string> {
  const client = getS3Client();
  const config = getR2Config();
  const expiresIn = params.expiresInSeconds ?? 60;

  // Sanitize filename for HTTP header
  const safeAsciiName = params.originalFileName
    .replace(/[^\w.-]/g, '_')
    .substring(0, 100);

  const command = new GetObjectCommand({
    Bucket: config.bucketName,
    Key: params.key,
    ResponseContentType: params.contentType,
    ResponseContentDisposition: `inline; filename="${safeAsciiName}"; filename*=UTF-8''${encodeURIComponent(
      params.originalFileName
    )}`,
  });

  return getSignedUrl(client, command, { expiresIn });
}
