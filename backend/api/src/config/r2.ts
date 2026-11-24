import { S3Client } from '@aws-sdk/client-s3';

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  endpoint?: string;
}

let s3ClientInstance: S3Client | null = null;

export function getR2Config(): R2Config {
  const accountId = process.env.R2_ACCOUNT_ID?.trim() ?? '';
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim() ?? '';
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim() ?? '';
  const bucketName = process.env.R2_BUCKET_NAME?.trim() ?? '';
  const endpoint = process.env.R2_ENDPOINT?.trim() || undefined;

  // In test environments or when mock clients are injected, allow fallback
  const isTest = process.env.NODE_ENV === 'test';
  if (!isTest && (!accountId || !accessKeyId || !secretAccessKey || !bucketName)) {
    throw new Error(
      'Missing required Cloudflare R2 environment variables (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME)'
    );
  }

  return {
    accountId: accountId || 'test-account-id',
    accessKeyId: accessKeyId || 'test-access-key',
    secretAccessKey: secretAccessKey || 'test-secret-key',
    bucketName: bucketName || 'test-bucket',
    endpoint:
      endpoint ||
      (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : undefined),
  };
}

export function getS3Client(): S3Client {
  if (s3ClientInstance) {
    return s3ClientInstance;
  }

  const config = getR2Config();
  s3ClientInstance = new S3Client({
    region: 'auto',
    endpoint: config.endpoint,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });

  return s3ClientInstance;
}

/**
 * Injects a custom/mock S3Client instance for testing purposes.
 */
export function setS3Client(client: S3Client | null): void {
  s3ClientInstance = client;
}
