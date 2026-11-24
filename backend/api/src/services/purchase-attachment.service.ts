import { Types } from 'mongoose';
import { randomUUID } from 'node:crypto';
import { Purchase, type AttachmentCategory, type AttachmentStatus } from '../models/purchase.model.js';
import * as storageService from './storage.service.js';
import {
  validateAttachment,
  MAX_ATTACHMENTS_PER_PURCHASE,
} from '../validators/attachment.validator.js';

export interface PurchaseAttachmentResponse {
  id: string;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  category: AttachmentCategory;
  status: AttachmentStatus;
  uploadedBy: string;
  uploadedAt: Date;
}

export interface AttachmentDownloadResponse {
  downloadUrl: string;
  expiresInSeconds: number;
  originalName: string;
  contentType: string;
  sizeBytes: number;
}

export interface UploadAttachmentParams {
  shopId: string;
  purchaseId: string;
  userId: string;
  file: Express.Multer.File;
  category?: AttachmentCategory;
}

/**
 * Uploads a document/bill attachment to Cloudflare R2 and persists metadata to the Purchase model.
 * If database persistence fails, an immediate compensating deletion is performed in R2.
 */
export async function uploadPurchaseAttachment(
  params: UploadAttachmentParams
): Promise<PurchaseAttachmentResponse> {
  const { shopId, purchaseId, userId, file, category } = params;

  // 1. Validate file format, magic bytes, and size
  const { detectedMimeType, safeFileName, safeExtension } = validateAttachment(file);

  // 2. Verify purchase exists and is not cancelled
  const purchase = await Purchase.findOne({ _id: purchaseId, shopId });
  if (!purchase) {
    const error = new Error('Purchase not found');
    (error as any).code = 'PURCHASE_NOT_FOUND';
    throw error;
  }

  if (purchase.status === 'cancelled') {
    const error = new Error('Cannot upload attachments to a cancelled purchase');
    (error as any).code = 'PURCHASE_CANCELLED';
    throw error;
  }

  // Check capacity
  const activeCount = purchase.attachments.filter((a) => a.status === 'active').length;
  if (activeCount >= MAX_ATTACHMENTS_PER_PURCHASE) {
    const error = new Error(
      `Maximum attachment limit of ${MAX_ATTACHMENTS_PER_PURCHASE} reached for this purchase`
    );
    (error as any).code = 'MAX_ATTACHMENTS_EXCEEDED';
    throw error;
  }

  // Check physical array capacity (prevent unnecessary R2 upload if array is blocked by pending deletions)
  if (purchase.attachments.length >= MAX_ATTACHMENTS_PER_PURCHASE) {
    const error = new Error(
      'Attachment capacity is temporarily blocked by pending deletions. Please retry deleting pending attachments before uploading new ones.'
    );
    (error as any).code = 'ATTACHMENT_CAPACITY_BLOCKED';
    throw error;
  }

  // 3. Prepare private R2 key
  const attachmentId = new Types.ObjectId();
  const fileUuid = randomUUID();
  const key = `shops/${shopId}/purchases/${purchaseId}/attachments/${fileUuid}${safeExtension}`;
  const now = new Date();
  const userObjectId = new Types.ObjectId(userId);
  const selectedCategory: AttachmentCategory = category || 'bill';

  // 4. Upload object buffer to Cloudflare R2 private bucket
  await storageService.uploadObject({
    key,
    buffer: file.buffer,
    contentType: detectedMimeType,
    metadata: {
      shopId,
      purchaseId,
      attachmentId: attachmentId.toString(),
      uploadedBy: userId,
    },
  });

  // 5. Atomically update MongoDB purchase with capacity and status guard
  try {
    const updatedPurchase = await Purchase.findOneAndUpdate(
      {
        _id: purchaseId,
        shopId,
        status: { $ne: 'cancelled' },
        [`attachments.${MAX_ATTACHMENTS_PER_PURCHASE - 1}`]: { $exists: false },
      },
      {
        $push: {
          attachments: {
            _id: attachmentId,
            key,
            originalName: safeFileName,
            contentType: detectedMimeType,
            sizeBytes: file.buffer.length,
            category: selectedCategory,
            status: 'active',
            uploadedBy: userObjectId,
            uploadedAt: now,
          },
        },
      },
      { returnDocument: 'after', runValidators: true }
    );

    if (!updatedPurchase) {
      // Concurrency race: purchase was cancelled or reached max attachments between check and update
      // Execute compensating deletion in R2
      try {
        await storageService.deleteObject(key);
      } catch (delErr) {
        console.error('Failed to cleanup orphaned R2 object after failed purchase update:', delErr);
      }

      const rechecked = await Purchase.findOne({ _id: purchaseId, shopId });
      if (!rechecked) {
        const error = new Error('Purchase not found');
        (error as any).code = 'PURCHASE_NOT_FOUND';
        throw error;
      }
      if (rechecked.status === 'cancelled') {
        const error = new Error('Cannot upload attachments to a cancelled purchase');
        (error as any).code = 'PURCHASE_CANCELLED';
        throw error;
      }
      const recheckedActiveCount = rechecked.attachments.filter((a) => a.status === 'active').length;
      if (recheckedActiveCount >= MAX_ATTACHMENTS_PER_PURCHASE) {
        const error = new Error(
          `Maximum attachment limit of ${MAX_ATTACHMENTS_PER_PURCHASE} reached for this purchase`
        );
        (error as any).code = 'MAX_ATTACHMENTS_EXCEEDED';
        throw error;
      }
      if (rechecked.attachments.length >= MAX_ATTACHMENTS_PER_PURCHASE) {
        const error = new Error(
          'Attachment capacity is temporarily blocked by pending deletions. Please retry deleting pending attachments before uploading new ones.'
        );
        (error as any).code = 'ATTACHMENT_CAPACITY_BLOCKED';
        throw error;
      }

      const error = new Error('Failed to attach document to purchase');
      (error as any).code = 'ATTACHMENT_FAILED';
      throw error;
    }

    return {
      id: attachmentId.toString(),
      originalName: safeFileName,
      contentType: detectedMimeType,
      sizeBytes: file.buffer.length,
      category: selectedCategory,
      status: 'active',
      uploadedBy: userId,
      uploadedAt: now,
    };
  } catch (error: any) {
    // If an unexpected error happened after upload, compensate in R2
    if (error.code !== 'MAX_ATTACHMENTS_EXCEEDED' && error.code !== 'PURCHASE_CANCELLED') {
      try {
        await storageService.deleteObject(key);
      } catch (delErr) {
        console.error('Failed to cleanup orphaned R2 object on error:', delErr);
      }
    }
    throw error;
  }
}

/**
 * Lists all active attachments for a purchase.
 * Private storage keys are omitted to protect backend security.
 */
export async function listPurchaseAttachments(
  shopId: string,
  purchaseId: string
): Promise<PurchaseAttachmentResponse[]> {
  const purchase = await Purchase.findOne({ _id: purchaseId, shopId }).lean();
  if (!purchase) {
    const error = new Error('Purchase not found');
    (error as any).code = 'PURCHASE_NOT_FOUND';
    throw error;
  }

  const active = (purchase.attachments || []).filter((a) => a.status === 'active');

  return active.map((a) => ({
    id: a._id.toString(),
    originalName: a.originalName,
    contentType: a.contentType,
    sizeBytes: a.sizeBytes,
    category: a.category || 'bill',
    status: a.status,
    uploadedBy: a.uploadedBy.toString(),
    uploadedAt: a.uploadedAt,
  }));
}

/**
 * Generates a short-lived presigned download URL (60-second expiration) for an active attachment.
 */
export async function getAttachmentDownloadUrl(
  shopId: string,
  purchaseId: string,
  attachmentId: string
): Promise<AttachmentDownloadResponse> {
  const purchase = await Purchase.findOne({ _id: purchaseId, shopId }).lean();
  if (!purchase) {
    const error = new Error('Purchase not found');
    (error as any).code = 'PURCHASE_NOT_FOUND';
    throw error;
  }

  const attachment = (purchase.attachments || []).find(
    (a) => a._id.toString() === attachmentId && a.status === 'active'
  );

  if (!attachment) {
    const error = new Error('Attachment not found');
    (error as any).code = 'ATTACHMENT_NOT_FOUND';
    throw error;
  }

  const expiresInSeconds = 60;
  const downloadUrl = await storageService.getPresignedDownloadUrl({
    key: attachment.key,
    originalFileName: attachment.originalName,
    contentType: attachment.contentType,
    expiresInSeconds,
  });

  return {
    downloadUrl,
    expiresInSeconds,
    originalName: attachment.originalName,
    contentType: attachment.contentType,
    sizeBytes: attachment.sizeBytes,
  };
}

/**
 * Safe deletion of an attachment:
 * - If status is 'active': atomically marks attachment as 'deleting' in MongoDB.
 * - If status is already 'deleting' (from a previous failed or in-progress attempt):
 *   resumes/retries deletion safely using the server-controlled key.
 * - Deletes object from Cloudflare R2 (treating already-absent object as successful).
 * - On R2 success, conditionally pulls attachment subdocument from Purchase.
 */
export async function deletePurchaseAttachment(
  shopId: string,
  purchaseId: string,
  attachmentId: string,
  userId: string
): Promise<{ success: boolean; attachmentId: string }> {
  const userObjectId = new Types.ObjectId(userId);
  const targetAttachmentObjectId = new Types.ObjectId(attachmentId);

  let targetKey: string | undefined;

  // Phase 1: Atomically transition attachment status from 'active' to 'deleting'
  const purchaseBefore = await Purchase.findOneAndUpdate(
    {
      _id: purchaseId,
      shopId,
      attachments: {
        $elemMatch: {
          _id: targetAttachmentObjectId,
          status: 'active',
        },
      },
    },
    {
      $set: {
        'attachments.$.status': 'deleting',
        'attachments.$.deletedAt': new Date(),
        'attachments.$.deletedBy': userObjectId,
      },
    },
    { returnDocument: 'before' }
  );

  if (purchaseBefore) {
    const targetAttachment = purchaseBefore.attachments.find(
      (a) => a._id.toString() === attachmentId
    );
    targetKey = targetAttachment?.key;
  } else {
    // If not active, check if purchase exists and whether attachment is already 'deleting'
    const purchase = await Purchase.findOne({ _id: purchaseId, shopId });
    if (!purchase) {
      const error = new Error('Purchase not found');
      (error as any).code = 'PURCHASE_NOT_FOUND';
      throw error;
    }

    const att = (purchase.attachments || []).find((a) => a._id.toString() === attachmentId);
    if (!att) {
      // Attachment was already deleted/removed (e.g., by a concurrent request)
      const error = new Error('Attachment not found');
      (error as any).code = 'ATTACHMENT_NOT_FOUND';
      throw error;
    }

    if (att.status === 'deleting') {
      // Recoverable state: attachment was already marked 'deleting' in a previous attempt.
      // Retrieve the existing server-controlled object key from the database record.
      targetKey = att.key;
    } else {
      const error = new Error('Attachment not found');
      (error as any).code = 'ATTACHMENT_NOT_FOUND';
      throw error;
    }
  }

  if (!targetKey) {
    const error = new Error('Attachment not found');
    (error as any).code = 'ATTACHMENT_NOT_FOUND';
    throw error;
  }

  // Phase 2: Delete from Cloudflare R2 (treat already absent / NoSuchKey as successful cleanup)
  try {
    await storageService.deleteObject(targetKey);
  } catch (r2Error: any) {
    const errorName = r2Error?.name;
    const errorCode = (r2Error as any)?.code || (r2Error as any)?.Code;

    // E-01: Accept explicitly identified missing-object errors only (NoSuchKey).
    // Do NOT accept generic HTTP 404, NoSuchBucket, or ambiguous storage errors as object deletion.
    const isExplicitNoSuchKey =
      (errorName === 'NoSuchKey' || errorCode === 'NoSuchKey') &&
      errorName !== 'NoSuchBucket' &&
      errorCode !== 'NoSuchBucket';

    if (!isExplicitNoSuchKey) {
      console.error(`Failed to delete object from R2 (${targetKey}):`, r2Error);
      const error = new Error('Failed to delete attachment from object storage');
      (error as any).code = 'STORAGE_DELETION_FAILED';
      throw error;
    }
  }

  // Phase 3: On R2 success (or already absent), pull from array
  await Purchase.updateOne(
    { _id: purchaseId, shopId },
    {
      $pull: {
        attachments: { _id: targetAttachmentObjectId },
      },
    }
  );

  return {
    success: true,
    attachmentId,
  };
}
