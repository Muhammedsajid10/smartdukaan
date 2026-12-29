type UnknownRecord = Record<string, unknown>;

function toPlainValue(value: unknown): unknown {
  if (value !== null && typeof value === 'object') {
    const maybeDocument = value as { toObject?: () => unknown };
    if (typeof maybeDocument.toObject === 'function') {
      return maybeDocument.toObject();
    }
  }
  return value;
}

function stripPrivateAttachmentKeys(purchase: unknown): unknown {
  const plain = toPlainValue(purchase);
  if (plain === null || typeof plain !== 'object' || Array.isArray(plain)) {
    return plain;
  }

  const record = plain as UnknownRecord;
  if (!Array.isArray(record.attachments)) {
    return plain;
  }

  return {
    ...record,
    attachments: record.attachments.map((attachment) => {
      if (
        attachment === null ||
        typeof attachment !== 'object' ||
        Array.isArray(attachment)
      ) {
        return attachment;
      }
      const publicAttachment = { ...(attachment as UnknownRecord) };
      delete publicAttachment.key;
      return publicAttachment;
    }),
  };
}

export function serializePurchaseResponse<T>(data: T): T {
  const plain = toPlainValue(data);
  if (plain === null || typeof plain !== 'object') {
    return plain as T;
  }

  if (Array.isArray(plain)) {
    return plain.map((item) => serializePurchaseResponse(item)) as T;
  }

  const record = plain as UnknownRecord;
  let result: UnknownRecord = record;

  if (Array.isArray(record.purchases)) {
    result = {
      ...result,
      purchases: record.purchases.map((purchase) => stripPrivateAttachmentKeys(purchase)),
    };
  }

  if (
    record.purchase !== null &&
    record.purchase !== undefined &&
    typeof record.purchase === 'object' &&
    !Array.isArray(record.purchase)
  ) {
    result = {
      ...result,
      purchase: stripPrivateAttachmentKeys(record.purchase),
    };
  }

  if (Array.isArray(record.attachments)) {
    result = stripPrivateAttachmentKeys(result) as UnknownRecord;
  }

  return result as T;
}
