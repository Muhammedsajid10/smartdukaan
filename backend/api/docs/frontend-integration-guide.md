# SmartDukaan — Purchase Management Frontend Integration Guide (Phase 4)

This guide provides frontend engineering teams with the complete integration specification for the **SmartDukaan Purchase Management & Inventory Inbound** module (covering Phase 4A, 4B, 4C, and 4D).

---

## 1. Architectural & Protocol Fundamentals

### Base URL & Versioning
- Local Development: `http://localhost:5000/api/v1`
- Production / Staging: `https://smartdukaan-b8fp.onrender.com/api/v1`
- Swagger UI Documentation: `http://localhost:5000/api-docs`
- Raw OpenAPI 3.0.3 JSON: `http://localhost:5000/api-docs.json`

### Authentication & Tenant Scoping
Every purchase and supplier request is strictly scoped to a tenant shop:
```http
Authorization: Bearer <access_token>
```
- Path structure: `/shops/:shopId/...`
- Ensure the authenticated user has an active membership in `:shopId` with the appropriate role (`owner`, `admin`, `manager`). `cashier` and `staff` roles will receive HTTP 403 Forbidden.

### Monetary Convention (Paise Integers)
All financial amounts are strictly stored, transmitted, and validated as **integers representing Indian paise** (₹1.00 = 100 paise).
- **Never submit floating-point rupee values** to the API.
- TypeScript helpers for your frontend application:
```typescript
/** Convert rupees string/number to integer paise */
export function rupeesToPaise(rupees: number | string): number {
  const val = typeof rupees === 'string' ? parseFloat(rupees) : rupees;
  if (isNaN(val) || val < 0) return 0;
  return Math.round(val * 100);
}

/** Format paise integer to formatted INR currency string */
export function formatPaiseToRupees(paise: number): string {
  const rupees = (paise || 0) / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
  }).format(rupees);
}
```

---

## 2. Supplier Directory Management (Phase 4A)

### Endpoints
| Method | Endpoint | Permission | Description |
|---|---|---|---|
| `GET` | `/shops/:shopId/suppliers` | `suppliers:view` | List suppliers with search & pagination |
| `POST` | `/shops/:shopId/suppliers` | `suppliers:manage` | Create a new supplier |
| `GET` | `/shops/:shopId/suppliers/:supplierId` | `suppliers:view` | Retrieve single supplier details |
| `PATCH` | `/shops/:shopId/suppliers/:supplierId` | `suppliers:manage` | Update supplier details |
| `DELETE` | `/shops/:shopId/suppliers/:supplierId` | `suppliers:manage` | Soft-deactivate supplier |

### Supplier Input Validation
- `name`: String, 1–150 characters (required).
- `gstNumber`: Optional Indian GSTIN. Must match `^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$` (15 characters).
- `phone`: Optional, max 20 chars.
- `email`: Optional valid email, max 150 chars.
- `address`: Optional, max 500 chars.
- `notes`: Optional, max 1000 chars.

> [!NOTE]
> Deleting a supplier is a **soft-deactivation** (`status: 'inactive'`). Inactive suppliers cannot be assigned to new purchase drafts, but existing purchase histories referencing them remain fully queryable.

---

## 3. Purchase Order Lifecycle & Payment Recording (Phase 4B)

### State Machine
```
   [ Create Draft ]
          │
          ▼
       ( draft ) ────────────► ( cancelled ) [Terminal]
          │                        ▲
          ▼ [Confirm]              │
      ( confirmed ) ───────────────┤ (Only if unpaid & unreceived)
          │
          ├─────────────────────────┐
          ▼ [Receive Partial]       ▼ [Receive Full]
   ( partially_received )      ( received )
          │                         ▲
          └─────────────────────────┘
```

### Endpoints
| Method | Endpoint | Permission | Description |
|---|---|---|---|
| `GET` | `/shops/:shopId/purchases` | `purchases:view` | List purchases with status & date filters |
| `POST` | `/shops/:shopId/purchases` | `purchases:create` | Create a new purchase draft |
| `GET` | `/shops/:shopId/purchases/:purchaseId` | `purchases:view` | Retrieve purchase details & lines |
| `PATCH` | `/shops/:shopId/purchases/:purchaseId` | `purchases:edit` | Update purchase draft |
| `POST` | `/shops/:shopId/purchases/:purchaseId/confirm` | `purchases:confirm` | Confirm purchase draft |
| `POST` | `/shops/:shopId/purchases/:purchaseId/cancel` | `purchases:cancel` | Cancel purchase |
| `POST` | `/shops/:shopId/purchases/:purchaseId/pay` | `purchases:pay` | Record purchase payment |

### Tax Modes
- `exclusive` (default): Subtotal = `(unitCost * qty) - discount`. Line Tax = `subtotal * (taxRatePct / 100)`. Line Total = `subtotal + lineTax`.
- `inclusive`: Line Total = `(unitCost * qty) - discount`. Line Subtotal = `lineTotal / (1 + taxRatePct / 100)`. Line Tax = `lineTotal - lineSubtotal`.

### Payment Recording Rules
- Payment can be recorded for purchases in `confirmed`, `partially_received`, or `received` status.
- Rejected with HTTP 400 (`EMPTY_PURCHASE_PAYMENT`) if grand total is zero or purchase has no items.
- Rejected with HTTP 409 (`PAYMENT_ALREADY_RECORDED`) if a payment is already recorded.
- Drafts that have been paid **cannot be edited or cancelled**.

---

## 4. Two-Phase Stock Receiving & Inventory Integration (Phase 4C)

### Endpoints
| Method | Endpoint | Permission | Description |
|---|---|---|---|
| `POST` | `/shops/:shopId/purchases/:purchaseId/receive` | `purchases:receive` | Receive partial or full stock |
| `GET` | `/shops/:shopId/purchases/:purchaseId/receipts` | `purchases:view` | List stock receipts history |

### Receiving Stock Protocol
1. Client generates a fresh UUID v4 for each receive attempt:
```typescript
const idempotencyKey = crypto.randomUUID();
```
2. Send `POST /shops/:shopId/purchases/:purchaseId/receive`:
```json
{
  "idempotencyKey": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "items": [
    {
      "purchaseItemId": "6726ea1b2c3d4e5f6a7b8c11",
      "quantity": 5
    }
  ],
  "notes": "Delivered in intact packaging"
}
```
3. **Idempotency Behavior:**
   - **Network Timeout / Retry:** Resend the exact same payload with the same `idempotencyKey`. The backend detects the completed receipt and returns HTTP 201 with the existing receipt data, **without duplicating stock increments**.
   - **Payload Mismatch:** If the same `idempotencyKey` is reused with modified items or quantities, the backend returns HTTP 409 (`IDEMPOTENCY_KEY_REUSE_PAYLOAD_MISMATCH`). Always generate a fresh UUID for distinct receiving actions.
   - **Over-receiving Guard:** Attempting to receive more than `orderedQuantity - receivedQuantity` returns HTTP 409 (`RECEIVE_EXCEEDS_ORDER`).

---

## 5. Private Cloudflare R2 Document Attachments (Phase 4D)

### Endpoints
| Method | Endpoint | Permission | Description |
|---|---|---|---|
| `POST` | `/shops/:shopId/purchases/:purchaseId/attachments` | `purchases:edit` | Upload bill/invoice (multipart) |
| `GET` | `/shops/:shopId/purchases/:purchaseId/attachments` | `purchases:view` | List active attachments |
| `GET` | `/shops/:shopId/purchases/:purchaseId/attachments/:attachmentId/download` | `purchases:view` | Get presigned download URL |
| `DELETE` | `/shops/:shopId/purchases/:purchaseId/attachments/:attachmentId` | `purchases:edit` | Delete attachment |

### Uploading Files
- **Encoding:** `multipart/form-data`
- **Field Name:** `file` (must be exact)
- **Optional Field:** `category` (`invoice` | `bill` | `delivery_document` | `other`)
- **Allowed Formats:** PDF (`.pdf`), JPEG (`.jpg`/`.jpeg`), PNG (`.png`), WebP (`.webp`).
- **File Limit:** Max 10 MiB (10,485,760 bytes).
- **Max Attachments:** 10 active attachments per purchase.

Example frontend upload code:
```typescript
async function uploadInvoice(shopId: string, purchaseId: string, file: File, category = 'invoice') {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('category', category);

  const res = await fetch(`/api/v1/shops/${shopId}/purchases/${purchaseId}/attachments`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      // Note: Do NOT set Content-Type manually when using FormData
    },
    body: formData,
  });

  if (res.status === 409) {
    const errorData = await res.json();
    if (errorData.error.includes('pending deletions')) {
      alert(
        'Attachment capacity is blocked by an unfinalized deletion. ' +
        'Please retry deleting the pending attachment (or contact an operator) to free capacity before uploading.'
      );
      return;
    }
  }

  return res.json();
}
```

### Presigned Download Flow
Internal storage keys are private and never exposed to the frontend.
To display or download an attachment:
1. Call `GET /shops/:shopId/purchases/:purchaseId/attachments/:attachmentId/download`.
2. The response contains `{ downloadUrl, expiresInSeconds: 60 }`.
3. Open or trigger download directly in the browser:
```typescript
async function downloadAttachment(shopId: string, purchaseId: string, attachmentId: string) {
  const res = await api.get(`/shops/${shopId}/purchases/${purchaseId}/attachments/${attachmentId}/download`);
  const { downloadUrl } = res.data.data;
  window.open(downloadUrl, '_blank');
}
```

### Deletion & Recovery Mechanics (E-01 & E-04)
- **Two-Phase Soft-Deletion State Machine:**
  1. `active` $\rightarrow$ `deleting`: Atomically marks status in MongoDB.
  2. R2 Deletion: Issues S3 `deleteObject` to Cloudflare R2.
  3. MongoDB Pull: Upon R2 success (or explicit `NoSuchKey`), pulls attachment subdocument from array.
- **Why Pending Deletions Block Capacity (`ATTACHMENT_CAPACITY_BLOCKED`):**
  MongoDB enforces a physical array ceiling of 10 items to prevent unbounded document growth. If an attachment is in `deleting` status because R2 or MongoDB `$pull` failed, it continues to occupy an array slot.
- **Important: Automatic Deletion Recovery is NOT Currently Implemented:**
  Waiting alone will **not** clear a pending deletion. Action must be taken:
  1. **Client-side Recovery:** When a `DELETE` request fails (e.g. HTTP 500 `STORAGE_DELETION_FAILED`), the frontend should retain the `attachmentId` in local/component state and offer a **"Retry Deletion"** button. An authorized `DELETE /shops/:shopId/purchases/:purchaseId/attachments/:attachmentId` retry will resume the deletion from the server-controlled key, finalize the `$pull`, and free the slot.
  2. **Operator Recovery (Read-Only Diagnostic Query):**
     If the frontend no longer has the `attachmentId`, a shop administrator or backend operator can discover all pending deletions using this safe read-only MongoDB aggregation:
     ```javascript
     db.purchases.aggregate([
       { $match: { "attachments.status": "deleting" } },
       { $unwind: "$attachments" },
       { $match: { "attachments.status": "deleting" } },
       {
         $project: {
           _id: 0,
           shopId: 1,
           purchaseId: "$_id",
           attachmentId: "$attachments._id",
           deletedAt: "$attachments.deletedAt",
           status: "$attachments.status"
         }
       }
     ])
     ```
     *Note: This query intentionally returns only operational recovery identifiers (`shopId`, `purchaseId`, `attachmentId`, `deletedAt`, `status`) and never exposes private storage keys or filenames.*
  3. **Finalize via API:** With the identified `attachmentId`, an authorized user (owner, admin, manager) executes the standard `DELETE` endpoint to complete the cleanup.
  4. **Retry Upload:** Once the deletion completes, upload capacity is restored.

### Safe Orphan Storage Reconciliation Procedure (E-02)
> [!IMPORTANT]
> **Automatic background orphan reconciliation is NOT currently implemented in the codebase.**
> Automated sweeping workers or destructive bucket lifecycle policies must **never** be applied blindly.

If operations performs scheduled manual or script-assisted storage reconciliation, the following safety invariants **must** be enforced:
1. **Full Key Comparison:** Compare R2 bucket objects against **all** persisted attachment keys in MongoDB—including `status: 'active'` **AND** `status: 'deleting'`. Never cross-reference active attachments only.
2. **In-Flight Upload Protection (Grace Period):** Ignore any R2 object whose `LastModified` timestamp is within a conservative grace period (minimum **24 hours**). This guarantees concurrent in-progress uploads or compensating rollbacks are never prematurely deleted.
3. **Dry-Run Candidate Reporting:** The reconciliation script must first produce a strictly read-only dry-run report listing orphaned object keys, sizes, and timestamps.
4. **Pre-Deletion Recheck:** Immediately before any authorized deletion of a candidate orphan, recheck MongoDB to ensure no concurrent transaction committed an attachment reference for that key.
5. **Explicit Human Approval:** Destructive deletion of storage objects must require explicit human operational review and approval.
6. **No Blanket Bucket Expiration Policies:** Cloudflare R2 lifecycle rules must **never** be set to auto-expire or delete objects after N days. Purchase invoices and bills are permanent financial audit records required by law for multiple financial years.

---

## 6. Comprehensive Error Code Matrix

| Error Code | HTTP Status | Frontend Cause | Recommended UI Action |
|---|---|---|---|
| `PURCHASE_NOT_FOUND` | 404 | Invalid purchase ID | Redirect to purchase list or show 404 message |
| `PURCHASE_CANNOT_BE_EDITED` | 409 | Attempting to update a non-draft or paid purchase | Disable edit form; show banner "Purchase is locked" |
| `CANNOT_CANCEL_PAID_PURCHASE` | 409 | Attempting to cancel purchase with payments | Disable cancel button; display "Cannot cancel paid orders" |
| `CANNOT_CANCEL_AFTER_RECEIVE` | 409 | Attempting to cancel purchase with received stock | Disable cancel button; display "Stock has already been received" |
| `PAYMENT_ALREADY_RECORDED` | 409 | Double payment submission | Show "Payment already recorded" and refresh purchase state |
| `EMPTY_PURCHASE_PAYMENT` | 400 | Attempting payment on empty draft / 0 total | Block payment button until line items with positive total exist |
| `RECEIVE_EXCEEDS_ORDER` | 409 | Receive quantity > outstanding ordered quantity | Highlight item row; adjust input to maximum allowable balance |
| `IDEMPOTENCY_KEY_REUSE_PAYLOAD_MISMATCH` | 409 | Same idempotency key submitted with different items | Generate new UUID via `crypto.randomUUID()` and prompt user |
| `CONCURRENT_MODIFICATION` | 409 | Another user modified stock/purchase concurrently | Refresh purchase details and notify user of concurrent update |
| `MAX_ATTACHMENTS_EXCEEDED` | 409 | 10 active attachments reached | Disable upload button when active attachments count = 10 |
| `ATTACHMENT_CAPACITY_BLOCKED` | 409 | Physical array full due to unfinalized deletion | Retain failed `attachmentId` and retry `DELETE`, or have operator clear it via diagnostic query. Do not simply wait. |
| `STORAGE_DELETION_FAILED` | 500 | R2 or network blip during attachment deletion | Show "Deletion failed, please retry". Keep attachment ID available for retry. |
| `ATTACHMENT_FILE_TOO_LARGE` | 422 / 400 | File > 10 MiB | Validate file size on client before upload (`file.size <= 10 * 1024 * 1024`) |
| `INVALID_FILE_SIGNATURE` | 422 / 400 | Disallowed format or corrupted magic bytes | Prompt user to upload genuine PDF, PNG, JPG, or WebP files |
