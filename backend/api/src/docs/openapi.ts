export const openApiSpec = {
  "openapi": "3.0.3",
  "info": {
    "title": "SmartDukaan API",
    "version": "1.0.0",
    "description": "\n# SmartDukaan API Documentation (Phase 1 & Phase 2)\n\nSmartDukaan is a multi-tenant mobile retail shop management and POS SaaS application tailored for mobile shops in Kerala, India.\n\n## Authentication Overview\n- **Access Tokens:** Short-lived JWTs (15 minutes). Sent in the `Authorization` header as `Bearer <token>`.\n- **Refresh Tokens:** Long-lived (7 days). Distributed automatically via `HttpOnly`, `SameSite=strict`, secure cookies named `sd_refresh`.\n- **Token Rotation:** Every `POST /api/v1/auth/refresh` consumes the old refresh token and issues a new one.\n- **Replay Detection:** If an old refresh token is reused, all active sessions for that user are immediately invalidated.\n\n## Multi-Tenant Architecture\n- Every user belongs to one or more shops via a **ShopMembership**.\n- Accessing any shop-scoped route (`/api/v1/shops/:shopId/*`) requires:\n  1. Valid Bearer JWT.\n  2. Active membership in the target `shopId` (enforced by `requireShopAccess`).\n  3. Requisite role permissions (enforced by `authorize(permission)`).\n\n## Role Hierarchy\n1. **owner** — Full operational, administrative, and ownership permissions. Can update store settings, assign owners, and manage members.\n2. **admin** — Operational management and employee administration (cannot demote/remove owners or update critical shop settings).\n3. **manager** — Day-to-day shop management, view members, manage POS, inventory, reports, and expenses.\n4. **cashier** — POS billing, view inventory, record expenses.\n5. **staff** — View inventory and basic operational data.\n\n## Phase 3: Product Catalog & Inventory Management\n- **Monetary Convention:** All monetary amounts (`costPrice`, `sellingPrice`) are stored and exchanged as non-negative integers representing **paise** (₹1.00 = 100 paise).\n- **Shop-Unique Registries:** SKUs and barcodes are enforced shop-unique across both products and variants using dedicated registry collections (`SkuRegistry` and `BarcodeRegistry`).\n- **Product Variants:** Products can be non-variant (single sellable entity with direct inventory) or variant-enabled (e.g. phones with Storage and Color attributes). For variant-enabled products, the root selling price defaults to the minimum variant price, and sellable inventory is held strictly at the variant level.\n- **Product Archiving:** Archiving a product frees its SKU and barcode namespace for immediate reuse, while strictly preserving historical inventory and movement records for audit integrity.\n- **Multi-Document ACID Transactions:** Product creation, updates, archiving, variant additions, and manual stock adjustments execute inside MongoDB Atlas replica-set transactions.\n- **Inventory Safety & Optimistic Concurrency:** Stock adjustments enforce conditional version checks and ensure available stock (`quantityOnHand - reservedQuantity`) cannot drop below zero. Concurrent conflicts return HTTP 409 Conflict.\n- **Append-Only Audit Ledger:** Stock movements are strictly immutable with signed deltas, before/after snapshots, populated user audit information, and deterministic sorting.\n\n## Phase 4: Purchase Management, Supplier Directory & Inventory Inbound\n- **Monetary Convention:** All purchase line items and totals (`unitCostPaise`, `discountPaise`, `lineSubtotalPaise`, `lineTaxPaise`, `lineTotalPaise`, `subtotalPaise`, `totalDiscountPaise`, `totalTaxPaise`, `grandTotalPaise`, `paidAmountPaise`) are stored and computed in integer **paise** (₹1.00 = 100 paise).\n- **Tax Modes:** Line items support either `exclusive` (tax added onto discounted subtotal) or `inclusive` (tax extracted from discounted total) calculation modes.\n- **Phase 4A: Supplier Management:** Tenant-scoped supplier directory with optional 15-character Indian GSTIN validation. Suppliers can be soft-deactivated, preserving purchase history while blocking new purchase orders.\n- **Phase 4B: Purchase Lifecycle & Payments:** Purchases transition through `draft` -> `confirmed` -> `partially_received` / `received`. Cancellations are permitted only for unpaid drafts and unreceived confirmed orders. Payment recording is atomic, restricted to confirmed or received non-empty purchases, and protected against concurrency races and draft tampering.\n- **Phase 4C: Two-Phase Stock Receiving & Inventory Integration:** Two-phase idempotent receiving against confirmed purchases. Atomically increases variant/product `quantityOnHand`, records immutable `StockMovement` ledger entries with `PURCHASE_RECEIVE` action, and logs idempotency-protected `PurchaseReceipt` records. Automatic transitions between `confirmed`, `partially_received`, and `received`.\n- **Phase 4D: Secure Cloudflare R2 Purchase Attachments:** Secure multi-document bill/invoice uploads via private S3-compatible Cloudflare R2 object storage. Enforces magic-byte validation, extension whitelist, max 10 active attachments per purchase, two-phase recoverable deletion (`active` -> `deleting` -> R2 deletion -> `$pull`), and 60-second presigned download URLs.\n",
    "contact": {
      "name": "SmartDukaan Engineering Team",
      "email": "dev@smartdukaan.com"
    }
  },
  "servers": [
    {
      "url": "http://localhost:5000/api/v1",
      "description": "Local Development Server"
    },
    {
      "url": "https://smartdukaan-b8fp.onrender.com/api/v1",
      "description": "Staging / Production Server (Render)"
    }
  ],
  "tags": [
    {
      "name": "Health",
      "description": "System health and database connectivity"
    },
    {
      "name": "Authentication",
      "description": "User registration, login, token refresh, and session lifecycle"
    },
    {
      "name": "Shop Management",
      "description": "Multi-tenant store creation, configuration, and tenant-scoped details"
    },
    {
      "name": "Member Management",
      "description": "Shop employee memberships, role assignments, and permissions"
    },
    {
      "name": "Product Management",
      "description": "Product catalog lifecycle, variants, pricing in paise, barcode/SKU registries, and archiving"
    },
    {
      "name": "Inventory Management",
      "description": "Real-time stock levels, multi-document atomic adjustments, low-stock alerts, and append-only audit ledger"
    },
    {
      "name": "Supplier Management",
      "description": "Supplier directory lifecycle, contact details, Indian GSTIN validation, and soft-deactivation"
    },
    {
      "name": "Purchase Management",
      "description": "Purchase order lifecycle, financial calculation in paise, payment recording, two-phase receiving with stock ledger integration, and private Cloudflare R2 attachments"
    }
  ],
  "paths": {
    "/health": {
      "get": {
        "tags": [
          "Health"
        ],
        "summary": "System & Database Health Check",
        "description": "Returns real-time server status, environment, timestamp, and Mongoose connection state.",
        "responses": {
          "200": {
            "description": "API is running and database state is reported.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/HealthResponse"
                }
              }
            }
          }
        }
      }
    },
    "/auth/register": {
      "post": {
        "tags": [
          "Authentication"
        ],
        "summary": "Register User & Initial Store",
        "description": "\nCreates a new User account, generates an initial Shop with unique slug, and assigns the user as **owner** atomically via a MongoDB transaction.\nAlso generates a session, sets the `sd_refresh` HttpOnly cookie, and returns the access token.\n\n*Rate-limited: 20 requests per 15 minutes.*\n        ",
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/RegisterRequest"
              }
            }
          }
        },
        "responses": {
          "201": {
            "description": "User, store, and owner membership successfully created.",
            "headers": {
              "Set-Cookie": {
                "description": "HttpOnly refresh token cookie: `sd_refresh=<token>; Path=/api/v1/auth; HttpOnly; SameSite=Strict; Max-Age=604800`",
                "schema": {
                  "type": "string"
                }
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/AuthResponse"
                }
              }
            }
          },
          "400": {
            "description": "Validation failed (malformed email, password < 8 chars, missing fields).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "409": {
            "description": "Duplicate email: an account with this email address already exists.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "429": {
            "description": "Too many requests, rate limit exceeded.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/auth/login": {
      "post": {
        "tags": [
          "Authentication"
        ],
        "summary": "User Login",
        "description": "\nAuthenticates user credentials using constant-time bcrypt comparison. Returns user profile, active accessible stores, and access token. Sets `sd_refresh` HttpOnly cookie.\n\n*Rate-limited: 20 requests per 15 minutes.*\n        ",
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/LoginRequest"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successfully authenticated.",
            "headers": {
              "Set-Cookie": {
                "description": "HttpOnly refresh token cookie: `sd_refresh=<token>; Path=/api/v1/auth; HttpOnly; SameSite=Strict`",
                "schema": {
                  "type": "string"
                }
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/LoginResponse"
                }
              }
            }
          },
          "400": {
            "description": "Validation failed.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "401": {
            "description": "Invalid email or password.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "429": {
            "description": "Too many requests.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/auth/refresh": {
      "post": {
        "tags": [
          "Authentication"
        ],
        "summary": "Refresh Access Token (Token Rotation)",
        "description": "\nExchanges a valid refresh token for a newly minted access token and rotated refresh token.\nToken can be passed via the `sd_refresh` cookie (standard web flow) or via JSON body `{ \"refreshToken\": \"...\" }` (non-browser client fallback).\nIf an already-revoked refresh token is re-submitted, automatic replay protection invalidates all active sessions for that user.\n        ",
        "requestBody": {
          "required": false,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/RefreshRequest"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Token successfully rotated.",
            "headers": {
              "Set-Cookie": {
                "description": "New rotated refresh token cookie",
                "schema": {
                  "type": "string"
                }
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/TokenResponse"
                }
              }
            }
          },
          "401": {
            "description": "Invalid, expired, missing, or reused refresh token.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/auth/logout": {
      "post": {
        "tags": [
          "Authentication"
        ],
        "summary": "Logout & Session Revocation",
        "description": "\nInvalidates the current session in the database and clears the `sd_refresh` cookie.\n        ",
        "requestBody": {
          "required": false,
          "content": {
            "application/json": {
              "schema": {
                "type": "object",
                "properties": {
                  "refreshToken": {
                    "type": "string",
                    "description": "Optional if cookie is present"
                  }
                }
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Successfully logged out.",
            "headers": {
              "Set-Cookie": {
                "description": "Clears `sd_refresh` cookie",
                "schema": {
                  "type": "string"
                }
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "properties": {
                    "success": {
                      "type": "boolean",
                      "example": true
                    },
                    "message": {
                      "type": "string",
                      "example": "Logged out successfully"
                    },
                    "data": {
                      "type": "null",
                      "example": null
                    }
                  }
                }
              }
            }
          }
        }
      }
    },
    "/auth/me": {
      "get": {
        "tags": [
          "Authentication"
        ],
        "summary": "Get Current Authenticated Profile & Stores",
        "description": "Returns the currently authenticated user profile and all active stores they hold membership in.",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "responses": {
          "200": {
            "description": "Authenticated user profile and active memberships.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/MeResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthenticated or expired token.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops": {
      "get": {
        "tags": [
          "Shop Management"
        ],
        "summary": "List Accessible Stores",
        "description": "Returns all shops where the authenticated user has an active membership.",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "responses": {
          "200": {
            "description": "List of accessible shops with assigned roles.",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "properties": {
                    "success": {
                      "type": "boolean",
                      "example": true
                    },
                    "data": {
                      "type": "array",
                      "items": {
                        "$ref": "#/components/schemas/UserShopItem"
                      }
                    }
                  }
                }
              }
            }
          },
          "401": {
            "description": "Unauthenticated.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      },
      "post": {
        "tags": [
          "Shop Management"
        ],
        "summary": "Create Additional Store",
        "description": "\nCreates an additional shop under the authenticated user. Automatically generates a unique slug and assigns the user as **owner**.\nEnforces the maximum store limit (`MAX_SHOPS_PER_USER`, default 3).\n        ",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/CreateShopRequest"
              }
            }
          }
        },
        "responses": {
          "201": {
            "description": "Shop created successfully.",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "properties": {
                    "success": {
                      "type": "boolean",
                      "example": true
                    },
                    "message": {
                      "type": "string",
                      "example": "Shop created successfully"
                    },
                    "data": {
                      "$ref": "#/components/schemas/Shop"
                    }
                  }
                }
              }
            }
          },
          "400": {
            "description": "Validation failed.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthenticated.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Shop limit exceeded (user already owns maximum allowed stores).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}": {
      "get": {
        "tags": [
          "Shop Management"
        ],
        "summary": "Get Store Details",
        "description": "\nReturns store metadata.\n*Permission required:* `shop:view` (all roles).\n*Tenant check:* Caller must be an active member of this shop.\n        ",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "description": "24-character hexadecimal MongoDB ObjectId of the shop",
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Shop details.",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "properties": {
                    "success": {
                      "type": "boolean",
                      "example": true
                    },
                    "data": {
                      "$ref": "#/components/schemas/Shop"
                    }
                  }
                }
              }
            }
          },
          "400": {
            "description": "Invalid shop identifier format.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthenticated.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Access denied (caller is not a member of this shop).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "Shop not found or inactive.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      },
      "patch": {
        "tags": [
          "Shop Management"
        ],
        "summary": "Update Store Settings",
        "description": "\nUpdates shop profile settings.\n*Permission required:* `shop:settings:update` (owner only).\n*Tenant check:* Caller must be an active member of this shop.\n        ",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/UpdateShopRequest"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Shop updated successfully.",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "properties": {
                    "success": {
                      "type": "boolean",
                      "example": true
                    },
                    "message": {
                      "type": "string",
                      "example": "Shop updated successfully"
                    },
                    "data": {
                      "$ref": "#/components/schemas/Shop"
                    }
                  }
                }
              }
            }
          },
          "400": {
            "description": "Validation failed.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Permission denied: only an owner can update store settings.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "Shop not found.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}/members": {
      "get": {
        "tags": [
          "Member Management"
        ],
        "summary": "List Store Members",
        "description": "\nLists all employees and their roles in the shop.\n*Permission required:* `members:view` (owner, admin, manager).\n*Tenant check:* Caller must be an active member of this shop.\n        ",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "List of shop members.",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "properties": {
                    "success": {
                      "type": "boolean",
                      "example": true
                    },
                    "data": {
                      "type": "array",
                      "items": {
                        "$ref": "#/components/schemas/MemberItem"
                      }
                    }
                  }
                }
              }
            }
          },
          "403": {
            "description": "Permission denied (cashier, staff cannot view member list).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      },
      "post": {
        "tags": [
          "Member Management"
        ],
        "summary": "Add / Enroll Member",
        "description": "\nEnrolls an existing registered user into the shop with an assigned role.\n*Permission required:* `members:add` (owner, admin).\n*Privilege Escalation Rule:* Only an `owner` can assign the `owner` role. Admins attempting to assign owner role receive `403 Forbidden`.\n        ",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/AddMemberRequest"
              }
            }
          }
        },
        "responses": {
          "201": {
            "description": "Member added successfully.",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "properties": {
                    "success": {
                      "type": "boolean",
                      "example": true
                    },
                    "message": {
                      "type": "string",
                      "example": "Member added successfully"
                    },
                    "data": {
                      "$ref": "#/components/schemas/ShopMembership"
                    }
                  }
                }
              }
            }
          },
          "400": {
            "description": "Validation failed.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden: caller lacks `members:add` or non-owner tried to assign owner role.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "User with requested email not found (ask them to register first).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "409": {
            "description": "User is already an active member of this shop.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}/members/{memberId}": {
      "patch": {
        "tags": [
          "Member Management"
        ],
        "summary": "Update Member Role or Status",
        "description": "\nUpdates an employee's role or status (active/suspended).\n*Permission required:* `members:update` (owner, admin).\n*Defensive Rules:*\n- Users cannot modify their own membership.\n- Only an owner can modify another owner.\n- Only an owner can promote a user to owner.\n- Cannot demote the last active owner.\n        ",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "memberId",
            "in": "path",
            "required": true,
            "description": "24-character hexadecimal ObjectId of the ShopMembership",
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/UpdateMemberRequest"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Member updated successfully.",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "properties": {
                    "success": {
                      "type": "boolean",
                      "example": true
                    },
                    "message": {
                      "type": "string",
                      "example": "Member updated successfully"
                    },
                    "data": {
                      "$ref": "#/components/schemas/ShopMembership"
                    }
                  }
                }
              }
            }
          },
          "400": {
            "description": "Cannot modify own membership, member not found, or cannot demote last active owner.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden: only an owner can modify or promote to owner.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      },
      "delete": {
        "tags": [
          "Member Management"
        ],
        "summary": "Remove Member",
        "description": "\nRemoves an employee from the shop (marks membership status as `removed`).\n*Permission required:* `members:remove` (owner, admin).\n*Defensive Rules:*\n- Users cannot remove themselves from the shop.\n- Only an owner can remove an owner.\n- Cannot remove the last active owner of the shop.\n        ",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "memberId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Member removed successfully.",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "properties": {
                    "success": {
                      "type": "boolean",
                      "example": true
                    },
                    "message": {
                      "type": "string",
                      "example": "Member removed successfully"
                    },
                    "data": {
                      "type": "null",
                      "example": null
                    }
                  }
                }
              }
            }
          },
          "400": {
            "description": "Cannot remove yourself, member not found, or cannot remove last active owner.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden: only an owner can remove an owner.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}/products": {
      "get": {
        "tags": [
          "Product Management"
        ],
        "summary": "List Products",
        "description": "Retrieves a paginated list of products for a shop with filtering and search.\n*Permission required:* `inventory:view` (owner, admin, manager, cashier, staff).\n\n*Filtering & Search Rules:*\n- `status`: Defaults to `active`. Can filter by `active`, `inactive`, `archived`, or `all`.\n- `search`: Performs a case-insensitive regex match against product name, SKU, or barcode.\n- `category` & `brand`: Exact match filtering.\n- `hasVariants`: Filter by variant configuration.",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            },
            "description": "24-character hexadecimal Shop ID"
          },
          {
            "name": "status",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "enum": [
                "active",
                "inactive",
                "archived",
                "all"
              ],
              "default": "active"
            },
            "description": "Filter by product status (default: active)"
          },
          {
            "name": "category",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string"
            },
            "description": "Filter by category name"
          },
          {
            "name": "brand",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string"
            },
            "description": "Filter by brand name"
          },
          {
            "name": "search",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string"
            },
            "description": "Search string matching name, SKU, or barcode"
          },
          {
            "name": "hasVariants",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "enum": [
                "true",
                "false"
              ]
            },
            "description": "Filter products by variant support"
          },
          {
            "name": "page",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 1,
              "default": 1
            },
            "description": "Page number for pagination"
          },
          {
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 1,
              "maximum": 100,
              "default": 20
            },
            "description": "Maximum items per page (max: 100)"
          }
        ],
        "responses": {
          "200": {
            "description": "Paginated list of products retrieved successfully.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ProductListResponse"
                }
              }
            }
          },
          "400": {
            "description": "Validation failed (invalid query parameters or shopId format).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthenticated (missing or invalid Bearer JWT).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden (user is not an active member of this shop or lacks inventory:view).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      },
      "post": {
        "tags": [
          "Product Management"
        ],
        "summary": "Create Product",
        "description": "Creates a new product with atomic SKU and barcode registration, inventory initialization, and optional opening stock movement.\n*Permission required:* `inventory:update` (owner, admin, manager).\n\n*Business Rules:*\n- **Monetary amounts:** `costPrice` and `sellingPrice` must be non-negative integers in paise (₹1.00 = 100 paise).\n- **Non-variant products:** `sellingPrice` is required. An `Inventory` record with `variantId: null` is created. If `openingQuantity > 0`, an initial `StockMovement` of type `opening` is generated.\n- **Variant products:** `hasVariants: true` requires at least one variant in the `variants` array. Root selling price defaults to the minimum variant selling price if omitted. Each variant receives its own SKU, optional barcode, inventory record, and optional opening stock movement.\n- **SKU/Barcode Uniqueness:** SKUs and barcodes are enforced unique per shop across all products and variants via `SkuRegistry` and `BarcodeRegistry`.",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            },
            "description": "Target Shop ID"
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/CreateProductRequest"
              }
            }
          }
        },
        "responses": {
          "201": {
            "description": "Product created successfully.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ProductResponse"
                }
              }
            }
          },
          "400": {
            "description": "Validation failed (missing required fields, negative prices, invalid variant configuration).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthenticated.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden (role lacks inventory:update or user is not a shop member).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "409": {
            "description": "Conflict (SKU or barcode already exists in this shop).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}/products/{productId}": {
      "get": {
        "tags": [
          "Product Management"
        ],
        "summary": "Get Product Details",
        "description": "Retrieves product details along with current inventory snapshot (quantity on hand, reserved quantity, and available quantity).\n*Permission required:* `inventory:view` (owner, admin, manager, cashier, staff).",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "productId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Product and inventory details retrieved successfully.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ProductDetailResponse"
                }
              }
            }
          },
          "400": {
            "description": "Invalid ObjectId format.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthenticated.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "Product not found in this shop.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      },
      "patch": {
        "tags": [
          "Product Management"
        ],
        "summary": "Update Product",
        "description": "Updates general product metadata, prices (in paise), tax rate, status, or root SKU/barcode.\n*Permission required:* `inventory:update` (owner, admin, manager).\n\n*Rules:*\n- Changing the root SKU or barcode atomically updates the `SkuRegistry` and `BarcodeRegistry`.\n- Cannot modify an archived product (returns 400 with `PRODUCT_ARCHIVED`).\n- `hasVariants` cannot be modified after product creation.",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "productId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/UpdateProductRequest"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Product updated successfully.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ProductResponse"
                }
              }
            }
          },
          "400": {
            "description": "Validation error or product is archived.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthenticated.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "Product not found.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "409": {
            "description": "Duplicate SKU or barcode collision during update.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}/products/{productId}/archive": {
      "patch": {
        "tags": [
          "Product Management"
        ],
        "summary": "Archive Product",
        "description": "Archives a product (sets status to `archived`).\n*Permission required:* `inventory:update` (owner, admin, manager).\n\n*Audit & Namespace Behavior:*\n- Atomically removes all root and variant SKUs and barcodes from `SkuRegistry` and `BarcodeRegistry`, releasing the namespace so other active products may reuse them.\n- All historical `Inventory` records and `StockMovement` ledger entries are strictly preserved for audit integrity.\n- Archived products are excluded from default listings and low-stock alerts, but historical snapshots remain accessible via `GET /shops/:shopId/inventory/:productId`.",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "productId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Product archived successfully.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ProductResponse"
                }
              }
            }
          },
          "400": {
            "description": "Invalid ObjectId format.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthenticated.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "Product not found.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}/products/{productId}/variants": {
      "post": {
        "tags": [
          "Product Management"
        ],
        "summary": "Add Product Variant",
        "description": "Appends a new variant to an existing variant-enabled product.\n*Permission required:* `inventory:update` (owner, admin, manager).\n\n*Rules:*\n- Product must have `hasVariants: true` and status not archived.\n- Registers variant SKU and optional barcode in registries.\n- Creates an `Inventory` record for the new variant.\n- Creates an opening `StockMovement` record if `openingQuantity > 0`.",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "productId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/AddVariantRequest"
              }
            }
          }
        },
        "responses": {
          "201": {
            "description": "Variant added successfully.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ProductResponse"
                }
              }
            }
          },
          "400": {
            "description": "Validation failed, product does not support variants (CANNOT_ADD_VARIANT), or product is archived (PRODUCT_ARCHIVED).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthenticated.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "Product not found.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "409": {
            "description": "Variant SKU or barcode already exists in this shop.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}/products/{productId}/variants/{variantId}": {
      "patch": {
        "tags": [
          "Product Management"
        ],
        "summary": "Update Product Variant",
        "description": "Updates an existing variant's metadata, pricing in paise, attributes map, status, SKU, or barcode.\n*Permission required:* `inventory:update` (owner, admin, manager).",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "productId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "variantId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/UpdateVariantRequest"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Variant updated successfully.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ProductResponse"
                }
              }
            }
          },
          "400": {
            "description": "Validation failed or product is archived.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthenticated.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "Product or variant not found.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "409": {
            "description": "New SKU or barcode conflicts with another product or variant.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}/inventory": {
      "get": {
        "tags": [
          "Inventory Management"
        ],
        "summary": "List Inventory Catalog",
        "description": "Returns a paginated list of inventory items enriched with product and variant details.\n*Permission required:* `inventory:view` (owner, admin, manager, cashier, staff).\n\n*Available stock calculation:* `availableQuantity = quantityOnHand - reservedQuantity`.\nArchived products are excluded by default unless a specific `productId` is provided.",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "productId",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            },
            "description": "Filter inventory by specific Product ID"
          },
          {
            "name": "lowStock",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "enum": [
                "true",
                "false"
              ]
            },
            "description": "Filter items where available stock <= lowStockThreshold"
          },
          {
            "name": "search",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string"
            },
            "description": "Search string matching product name, SKU, barcode, or variant metadata"
          },
          {
            "name": "page",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 1,
              "default": 1
            }
          },
          {
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 1,
              "maximum": 100,
              "default": 50
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Inventory items retrieved successfully.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/InventoryListResponse"
                }
              }
            }
          },
          "400": {
            "description": "Validation error.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthenticated.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}/inventory/alerts/low-stock": {
      "get": {
        "tags": [
          "Inventory Management"
        ],
        "summary": "Get Low-Stock Alerts",
        "description": "Returns active products and variants where available stock is below or equal to their `lowStockThreshold`.\n*Permission required:* `inventory:view` (owner, admin, manager, cashier, staff).\n\n*Sorting & Deficit:* Sorted deterministically by `deficit` descending (`deficit = lowStockThreshold - availableQuantity`), then `updatedAt` ascending.\nArchived products are strictly excluded.",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "page",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 1,
              "default": 1
            }
          },
          {
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 1,
              "maximum": 100,
              "default": 50
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Low stock alerts retrieved successfully.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/LowStockAlertsResponse"
                }
              }
            }
          },
          "400": {
            "description": "Validation error.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthenticated.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}/inventory/movements": {
      "get": {
        "tags": [
          "Inventory Management"
        ],
        "summary": "List Stock Movements Audit Ledger",
        "description": "Returns the append-only, immutable stock movement audit ledger for a shop.\n*Permission required:* `inventory:view` (owner, admin, manager, cashier, staff).\n\n*Ledger Characteristics:*\n- Signed quantities: Positive for inbound adjustments/openings/returns; negative for outbound adjustments/sales.\n- Audit snapshot: Every movement records exact `quantityBefore` and `quantityAfter` state.\n- Populated references: `performedBy` (fullName, _id) and `productId` (name, sku).\n- Chronological ordering: Strictly sorted by `createdAt: -1, _id: -1`.",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "productId",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "variantId",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "type",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "enum": [
                "opening",
                "purchase",
                "adjustment_in",
                "adjustment_out",
                "sale",
                "return_in",
                "return_out",
                "transfer_in",
                "transfer_out"
              ]
            },
            "description": "Filter by stock movement type"
          },
          {
            "name": "from",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "format": "date-time"
            },
            "description": "Start date/datetime for created range filter"
          },
          {
            "name": "to",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "format": "date-time"
            },
            "description": "End date/datetime for created range filter"
          },
          {
            "name": "page",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 1,
              "default": 1
            }
          },
          {
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "minimum": 1,
              "maximum": 100,
              "default": 50
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Stock movement ledger retrieved successfully.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/StockMovementListResponse"
                }
              }
            }
          },
          "400": {
            "description": "Validation failed (e.g. from date is after to date).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthenticated.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}/inventory/adjust": {
      "post": {
        "tags": [
          "Inventory Management"
        ],
        "summary": "Manual Stock Adjustment",
        "description": "Applies an atomic manual stock adjustment (`adjustment_in` or `adjustment_out`).\n*Permission required:* `inventory:adjust` (owner, admin, manager). Cashier and Staff are strictly rejected with 403.\n\n*Concurrency & Integrity Safeguards:*\n- **Atomic MongoDB Transaction:** Inventory modification and immutable `StockMovement` creation commit together or abort entirely.\n- **Reserved Stock Protection:** Decrements cannot reduce `quantityOnHand` below `reservedQuantity`. Attempting to do so fails with 409 Conflict (`INSUFFICIENT_STOCK`).\n- **Optimistic Concurrency:** Uses conditional version preconditions. Concurrent conflicting modifications return 409 Conflict (`CONCURRENT_MODIFICATION`).\n- **Product Variants:** Products with variants strictly require a valid `variantId`. Non-variant products reject requests containing `variantId`.\n- **Archived Products:** Adjusting an archived product returns 400 Bad Request (`PRODUCT_ARCHIVED`).",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/AdjustStockRequest"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Stock adjusted successfully.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/AdjustStockResponse"
                }
              }
            }
          },
          "400": {
            "description": "Invalid input (non-positive quantity, missing variantId on variant product, or product is archived).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthenticated.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden (role lacks inventory:adjust or cross-tenant access attempted).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "Product, variant, or inventory record not found in this shop.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "409": {
            "description": "Conflict: insufficient available stock on hand, or concurrent modification conflict.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}/inventory/{productId}": {
      "get": {
        "tags": [
          "Inventory Management"
        ],
        "summary": "Get Product Inventory Details",
        "description": "Retrieves inventory records for a specific product, including all variant rows with their location and live available quantities.\n*Permission required:* `inventory:view` (owner, admin, manager, cashier, staff).\nHistorical inventory remains accessible even if the product has been archived.",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "productId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Product inventory snapshot retrieved successfully.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ProductInventoryDetailsResponse"
                }
              }
            }
          },
          "400": {
            "description": "Invalid ID format.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthenticated.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "Product not found in this shop.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}/suppliers": {
      "get": {
        "tags": [
          "Supplier Management"
        ],
        "summary": "List Suppliers",
        "description": "Retrieves a paginated list of suppliers for the shop with filtering and search.\n*Permission required:* `suppliers:view` (owner, admin, manager).",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            },
            "description": "24-character hexadecimal Shop ID"
          },
          {
            "name": "search",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string"
            },
            "description": "Search by supplier name, phone, email, or GSTIN"
          },
          {
            "name": "status",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "enum": [
                "active",
                "inactive"
              ]
            },
            "description": "Filter by supplier status"
          },
          {
            "name": "page",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "default": 1
            },
            "description": "Page number"
          },
          {
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "default": 50,
              "maximum": 100
            },
            "description": "Items per page"
          }
        ],
        "responses": {
          "200": {
            "description": "Suppliers successfully retrieved.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/SupplierListResponse"
                }
              }
            }
          },
          "400": {
            "description": "Invalid query parameters.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthorized.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden - requires `suppliers:view`.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      },
      "post": {
        "tags": [
          "Supplier Management"
        ],
        "summary": "Create Supplier",
        "description": "Creates a new supplier directory entry for the shop with optional GSTIN validation.\n*Permission required:* `suppliers:manage` (owner, admin).",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SupplierInput"
              }
            }
          }
        },
        "responses": {
          "201": {
            "description": "Supplier successfully created.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/SupplierResponse"
                }
              }
            }
          },
          "400": {
            "description": "Validation error (e.g. invalid GSTIN format).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthorized.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden - requires `suppliers:manage`.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}/suppliers/{supplierId}": {
      "get": {
        "tags": [
          "Supplier Management"
        ],
        "summary": "Get Supplier Details",
        "description": "Retrieves detailed information for a single supplier by ID.\n*Permission required:* `suppliers:view` (owner, admin, manager).",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "supplierId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Supplier details returned.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/SupplierResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthorized.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden - requires `suppliers:view`.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "Supplier not found.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      },
      "patch": {
        "tags": [
          "Supplier Management"
        ],
        "summary": "Update Supplier",
        "description": "Updates supplier fields such as name, phone, address, GSTIN, or status.\n*Optional text field semantics:* Omitted fields remain unchanged. Sending `null` clears the stored optional field. Non-empty strings are trimmed and stored. Empty or whitespace-only strings are rejected with HTTP 400.\n*Permission required:* `suppliers:manage` (owner, admin).",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "supplierId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/UpdateSupplierInput"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Supplier successfully updated. Cleared optional text fields are omitted from the response.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/SupplierResponse"
                }
              }
            }
          },
          "400": {
            "description": "Validation error, including empty or whitespace-only optional text values.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthorized.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden - requires `suppliers:manage`.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "Supplier not found.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      },
      "delete": {
        "tags": [
          "Supplier Management"
        ],
        "summary": "Deactivate Supplier (Soft Deactivation)",
        "description": "Soft-deactivates a supplier by setting `status: 'inactive'`. Inactive suppliers cannot be linked to new purchases, but their historical purchase records remain intact.\n*Permission required:* `suppliers:manage` (owner, admin).",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "supplierId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Supplier deactivated.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/SupplierResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthorized.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden - requires `suppliers:manage`.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "Supplier not found.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}/purchases": {
      "get": {
        "tags": [
          "Purchase Management"
        ],
        "summary": "List Purchases",
        "description": "Retrieves a paginated list of purchases with filtering by status, supplier, and date range.\n*Permission required:* `purchases:view` (owner, admin, manager).",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "status",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "enum": [
                "draft",
                "confirmed",
                "partially_received",
                "received",
                "cancelled"
              ]
            }
          },
          {
            "name": "supplierId",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "from",
            "in": "query",
            "required": false,
            "description": "Inclusive lower bound on purchaseDate. Either a YYYY-MM-DD calendar date (start of that day in the shop's configured IANA timezone, falling back to Asia/Kolkata) or an ISO-8601 timestamp with explicit offset/Z (exact instant).",
            "schema": {
              "type": "string"
            }
          },
          {
            "name": "to",
            "in": "query",
            "required": false,
            "description": "Inclusive upper bound on purchaseDate. Either a YYYY-MM-DD calendar date (the whole day in the shop's configured IANA timezone, i.e. before the following local midnight) or an ISO-8601 timestamp with explicit offset/Z (exact instant).",
            "schema": {
              "type": "string"
            }
          },
          {
            "name": "page",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "default": 1
            }
          },
          {
            "name": "limit",
            "in": "query",
            "required": false,
            "schema": {
              "type": "integer",
              "default": 50,
              "maximum": 100
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Purchases retrieved successfully.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PurchaseListResponse"
                }
              }
            }
          },
          "400": {
            "description": "Invalid query parameters.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthorized.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden - requires `purchases:view`.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      },
      "post": {
        "tags": [
          "Purchase Management"
        ],
        "summary": "Create Purchase Draft",
        "description": "Creates a new purchase in `draft` status. Computes all line item subtotals, tax amounts, and grand total in integer paise.\n*Permission required:* `purchases:create` (owner, admin, manager).",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/CreatePurchaseInput"
              }
            }
          }
        },
        "responses": {
          "201": {
            "description": "Purchase draft created.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PurchaseResponse"
                }
              }
            }
          },
          "400": {
            "description": "Validation error (e.g. duplicate line item for same product/variant).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthorized.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden - requires `purchases:create`.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "Referenced supplier or product not found.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "422": {
            "description": "Domain validation error (e.g. supplier is inactive, product is archived, discount exceeds line amount).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}/purchases/{purchaseId}": {
      "get": {
        "tags": [
          "Purchase Management"
        ],
        "summary": "Get Purchase Details",
        "description": "Retrieves complete details of a purchase including line items, financial totals in paise, payment status, and attachment summaries.\n*Permission required:* `purchases:view` (owner, admin, manager).",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "purchaseId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Purchase details returned.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PurchaseResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthorized.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden - requires `purchases:view`.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "Purchase not found.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      },
      "patch": {
        "tags": [
          "Purchase Management"
        ],
        "summary": "Update Purchase Draft",
        "description": "Updates line items, tax mode, supplier, invoice number, or notes on an existing purchase.\n*Rules & Guards:*\n- Only purchases in `draft` status may be edited.\n- Editing is strictly rejected with HTTP 409 if a payment has already been recorded.\n- Optional `invoiceNumber` and `notes` accept `null` to clear the stored value; omitted fields remain unchanged. Empty or whitespace-only strings are rejected with HTTP 400.\n- Setting `supplierId` to `null` clears both the supplier link and the cached `supplierName` in the same update.\n*Permission required:* `purchases:edit` (owner, admin, manager).",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "purchaseId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/UpdatePurchaseInput"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Purchase draft updated. Cleared optional fields are omitted and a cleared supplier returns supplierId as null with no supplierName.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PurchaseResponse"
                }
              }
            }
          },
          "400": {
            "description": "Validation error, including empty or whitespace-only optional text values.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthorized.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden - requires `purchases:edit`.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "Purchase or referenced product not found.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "409": {
            "description": "Conflict: purchase is already confirmed, cancelled, or paid (`PURCHASE_CANNOT_BE_EDITED`).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "422": {
            "description": "Domain error (e.g. inactive supplier or discount exceeds subtotal).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}/purchases/{purchaseId}/confirm": {
      "post": {
        "tags": [
          "Purchase Management"
        ],
        "summary": "Confirm Purchase Draft",
        "description": "Transitions a purchase from `draft` to `confirmed`. Confirmed purchases lock line items and become eligible for stock receiving and payment recording.\n*Permission required:* `purchases:confirm` (owner, admin, manager).",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "purchaseId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Purchase confirmed successfully.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PurchaseResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthorized.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden - requires `purchases:confirm`.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "Purchase not found.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "409": {
            "description": "Conflict: purchase is not in draft status (`INVALID_STATUS_TRANSITION`).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}/purchases/{purchaseId}/cancel": {
      "post": {
        "tags": [
          "Purchase Management"
        ],
        "summary": "Cancel Purchase",
        "description": "Cancels a purchase.\n*Protections & Guards:*\n- Cannot cancel a purchase that has recorded payments (returns 409 `CANNOT_CANCEL_PAID_PURCHASE`).\n- Cannot cancel a purchase after stock has been received (returns 409 `CANNOT_CANCEL_AFTER_RECEIVE`).\n- Managers cannot cancel draft purchases created by another employee.\n*Permission required:* `purchases:cancel` (owner, admin, manager).",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "purchaseId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Purchase cancelled successfully.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PurchaseResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthorized.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden - requires `purchases:cancel` or manager ownership restriction.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "Purchase not found.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "409": {
            "description": "Conflict: cannot cancel paid purchase (`CANNOT_CANCEL_PAID_PURCHASE`), received stock (`CANNOT_CANCEL_AFTER_RECEIVE`), or already cancelled (`PURCHASE_ALREADY_CANCELLED`).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}/purchases/{purchaseId}/pay": {
      "post": {
        "tags": [
          "Purchase Management"
        ],
        "summary": "Record Purchase Payment",
        "description": "Atomically records full payment for a purchase in `confirmed`, `partially_received`, or `received` status.\n*Protections:*\n- Rejects payment if grand total is zero or purchase has no line items (400 `EMPTY_PURCHASE_PAYMENT`).\n- Uses atomic database conditional filters on grandTotal and status to prevent race conditions with concurrent draft edits or double payments.\n*Permission required:* `purchases:pay` (owner, admin, manager).",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "purchaseId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/PayPurchaseInput"
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "Payment recorded successfully.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PurchaseResponse"
                }
              }
            }
          },
          "400": {
            "description": "Validation failed or purchase has no items / zero grand total (`EMPTY_PURCHASE_PAYMENT`, `INVALID_PAYMENT_AMOUNT`).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthorized.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden - requires `purchases:pay`.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "Purchase not found.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "409": {
            "description": "Conflict: payment already recorded (`PAYMENT_ALREADY_RECORDED`), purchase cancelled, or purchase modified concurrently (`CONCURRENT_MODIFICATION`).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}/purchases/{purchaseId}/receive": {
      "post": {
        "tags": [
          "Purchase Management"
        ],
        "summary": "Receive Stock for Purchase",
        "description": "Receives partial or full line items for a confirmed purchase inside an ACID multi-document replica-set transaction.\n*Actions performed atomically:*\n1. Increases `receivedQuantity` on purchase items.\n2. Transitions purchase status to `partially_received` or `received`.\n3. Increments variant or product `quantityOnHand` in Inventory.\n4. Appends immutable `StockMovement` audit ledger records with action `PURCHASE_RECEIVE`.\n5. Persists an idempotent `PurchaseReceipt` record.\n*Idempotency:*\nMandatory `idempotencyKey` UUID v4 header/body. Identical retries replay the saved receipt safely without double-incrementing stock.\n*Permission required:* `purchases:receive` (owner, admin, manager).",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "purchaseId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/ReceivePurchaseInput"
              }
            }
          }
        },
        "responses": {
          "201": {
            "description": "Stock received and inventory incremented successfully.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ReceiptResponse"
                }
              }
            }
          },
          "400": {
            "description": "Validation error (e.g. invalid UUID idempotency key, duplicate line items).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthorized.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden - requires `purchases:receive`.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "Purchase or line item not found.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "409": {
            "description": "Conflict: receiving exceeds ordered quantity (`RECEIVE_EXCEEDS_ORDER`), idempotency key reused with different items (`IDEMPOTENCY_KEY_REUSE_PAYLOAD_MISMATCH`), purchase not confirmed, or concurrent modification (`CONCURRENT_MODIFICATION`).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "422": {
            "description": "Domain error.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}/purchases/{purchaseId}/receipts": {
      "get": {
        "tags": [
          "Purchase Management"
        ],
        "summary": "List Purchase Receipts",
        "description": "Retrieves the history of all stock receipts recorded against this purchase in reverse chronological order.\n*Permission required:* `purchases:view` (owner, admin, manager).",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "purchaseId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Receipts list returned.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ReceiptListResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthorized.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden - requires `purchases:view`.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "Purchase not found.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}/purchases/{purchaseId}/attachments": {
      "post": {
        "tags": [
          "Purchase Management"
        ],
        "summary": "Upload Purchase Attachment",
        "description": "Uploads a document or invoice attachment to Cloudflare R2 private bucket and stores metadata on the purchase.\n*Validation & Security Rules:*\n- Supported formats: PDF (`application/pdf`), JPEG (`image/jpeg`), PNG (`image/png`), WebP (`image/webp`).\n- Strict magic-byte detection; rejects scripts, HTML, and executables.\n- Max file size: 10 MiB (10,485,760 bytes).\n- Capacity: maximum 10 active attachments per purchase. Blocked with 409 (`ATTACHMENT_CAPACITY_BLOCKED`) if pending deletions exist.\n- Compensation: deletes orphaned R2 object if MongoDB metadata persistence fails.\n*Permission required:* `purchases:edit` (owner, admin, manager).",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "purchaseId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "requestBody": {
          "required": true,
          "content": {
            "multipart/form-data": {
              "schema": {
                "type": "object",
                "required": [
                  "file"
                ],
                "properties": {
                  "file": {
                    "type": "string",
                    "format": "binary",
                    "description": "Binary file (PDF, JPEG, PNG, WebP up to 10 MiB)"
                  },
                  "category": {
                    "type": "string",
                    "enum": [
                      "invoice",
                      "bill",
                      "delivery_document",
                      "other"
                    ],
                    "default": "bill",
                    "description": "Attachment category"
                  }
                }
              }
            }
          }
        },
        "responses": {
          "201": {
            "description": "Attachment uploaded successfully.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/AttachmentUploadResponse"
                }
              }
            }
          },
          "400": {
            "description": "File validation error (`ATTACHMENT_LIMIT_EXCEEDED`, `ATTACHMENT_FILE_TOO_LARGE`, `ATTACHMENT_INVALID_FILE_TYPE`, `ATTACHMENT_MALICIOUS_CONTENT`).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthorized.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden - requires `purchases:edit`.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "Purchase not found.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "409": {
            "description": "Capacity limit reached (`MAX_ATTACHMENTS_EXCEEDED`) or blocked by pending deletions (`ATTACHMENT_CAPACITY_BLOCKED`).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "422": {
            "description": "Unprocessable entity (e.g. file missing or MIME mismatch).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "500": {
            "description": "Object storage error (`ATTACHMENT_FAILED`).",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      },
      "get": {
        "tags": [
          "Purchase Management"
        ],
        "summary": "List Purchase Attachments",
        "description": "Lists all active document attachments for a purchase. Internal R2 keys and pending deletions are excluded.\n*Permission required:* `purchases:view` (owner, admin, manager).",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "purchaseId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Active attachments returned.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/AttachmentListResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthorized.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden - requires `purchases:view`.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "Purchase not found.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}/purchases/{purchaseId}/attachments/{attachmentId}/download": {
      "get": {
        "tags": [
          "Purchase Management"
        ],
        "summary": "Get Attachment Presigned Download URL",
        "description": "Generates a temporary presigned Cloudflare R2 download URL with 60-second validity and Content-Disposition headers for direct browser download.\n*Permission required:* `purchases:view` (owner, admin, manager).",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "purchaseId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "attachmentId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Presigned download URL returned.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/AttachmentDownloadResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthorized.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden - requires `purchases:view`.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "Purchase or attachment not found.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    },
    "/shops/{shopId}/purchases/{purchaseId}/attachments/{attachmentId}": {
      "delete": {
        "tags": [
          "Purchase Management"
        ],
        "summary": "Delete Purchase Attachment",
        "description": "Safely removes an attachment through a two-phase recoverable execution state machine:\n1. Atomically marks attachment `status: 'deleting'` in MongoDB.\n2. Deletes object from Cloudflare R2 (treating explicitly identified missing-object `NoSuchKey` as valid cleanup on retries, while preserving deleting state for `NoSuchBucket` or ambiguous storage errors).\n3. Conditionally pulls attachment subdocument from Purchase array.\n*Permission required:* `purchases:edit` (owner, admin, manager).",
        "security": [
          {
            "BearerAuth": []
          }
        ],
        "parameters": [
          {
            "name": "shopId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "purchaseId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          },
          {
            "name": "attachmentId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[0-9a-fA-F]{24}$"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Attachment deleted successfully.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/AttachmentDeleteResponse"
                }
              }
            }
          },
          "401": {
            "description": "Unauthorized.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "403": {
            "description": "Forbidden - requires `purchases:edit`.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "404": {
            "description": "Purchase or attachment not found.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          },
          "500": {
            "description": "Object storage deletion failed (`STORAGE_DELETION_FAILED`). Retrying will safely resume cleanup.",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ErrorResponse"
                }
              }
            }
          }
        }
      }
    }
  },
  "components": {
    "securitySchemes": {
      "BearerAuth": {
        "type": "http",
        "scheme": "bearer",
        "bearerFormat": "JWT",
        "description": "Provide your JWT access token as `Bearer <token>`"
      },
      "CookieAuth": {
        "type": "apiKey",
        "in": "cookie",
        "name": "sd_refresh",
        "description": "HttpOnly cookie containing the active session refresh token"
      }
    },
    "schemas": {
      "ErrorResponse": {
        "type": "object",
        "required": [
          "success",
          "error"
        ],
        "properties": {
          "success": {
            "type": "boolean",
            "example": false
          },
          "error": {
            "type": "string",
            "example": "Invalid email or password"
          },
          "message": {
            "type": "string",
            "example": "Detailed error info (development only)"
          }
        }
      },
      "HealthResponse": {
        "type": "object",
        "properties": {
          "success": {
            "type": "boolean",
            "example": true
          },
          "message": {
            "type": "string",
            "example": "SmartDukaan API is running"
          },
          "data": {
            "type": "object",
            "properties": {
              "database": {
                "type": "string",
                "enum": [
                  "connected",
                  "disconnected",
                  "connecting",
                  "disconnecting",
                  "unknown"
                ],
                "example": "connected"
              },
              "environment": {
                "type": "string",
                "example": "development"
              },
              "timestamp": {
                "type": "string",
                "format": "date-time",
                "example": "2026-10-30T10:00:00.000Z"
              }
            }
          }
        }
      },
      "User": {
        "type": "object",
        "properties": {
          "_id": {
            "type": "string",
            "example": "6721ea1b2c3d4e5f6a7b8c90"
          },
          "fullName": {
            "type": "string",
            "example": "Muhammed Sajid"
          },
          "email": {
            "type": "string",
            "format": "email",
            "example": "sajid@smartdukaan.com"
          },
          "phone": {
            "type": "string",
            "example": "9876543210"
          },
          "status": {
            "type": "string",
            "enum": [
              "active",
              "suspended"
            ],
            "example": "active"
          },
          "createdAt": {
            "type": "string",
            "format": "date-time"
          },
          "updatedAt": {
            "type": "string",
            "format": "date-time"
          }
        }
      },
      "Shop": {
        "type": "object",
        "properties": {
          "_id": {
            "type": "string",
            "example": "6721ea1b2c3d4e5f6a7b8c91"
          },
          "name": {
            "type": "string",
            "example": "Smart Mobiles Calicut"
          },
          "slug": {
            "type": "string",
            "example": "smart-mobiles-calicut-a1b2c3"
          },
          "phone": {
            "type": "string",
            "example": "9847112233"
          },
          "email": {
            "type": "string",
            "format": "email",
            "example": "calicut@smartdukaan.com"
          },
          "address": {
            "type": "string",
            "example": "Mavoor Road, Kozhikode, Kerala 673004"
          },
          "currency": {
            "type": "string",
            "example": "INR"
          },
          "timezone": {
            "type": "string",
            "example": "Asia/Kolkata"
          },
          "status": {
            "type": "string",
            "enum": [
              "active",
              "suspended",
              "closed"
            ],
            "example": "active"
          },
          "createdAt": {
            "type": "string",
            "format": "date-time"
          },
          "updatedAt": {
            "type": "string",
            "format": "date-time"
          }
        }
      },
      "ShopMembership": {
        "type": "object",
        "properties": {
          "_id": {
            "type": "string",
            "example": "6721ea1b2c3d4e5f6a7b8c92"
          },
          "userId": {
            "type": "string",
            "example": "6721ea1b2c3d4e5f6a7b8c90"
          },
          "shopId": {
            "type": "string",
            "example": "6721ea1b2c3d4e5f6a7b8c91"
          },
          "role": {
            "type": "string",
            "enum": [
              "owner",
              "admin",
              "manager",
              "cashier",
              "staff"
            ],
            "example": "owner"
          },
          "status": {
            "type": "string",
            "enum": [
              "active",
              "suspended",
              "removed"
            ],
            "example": "active"
          },
          "createdAt": {
            "type": "string",
            "format": "date-time"
          },
          "updatedAt": {
            "type": "string",
            "format": "date-time"
          }
        }
      },
      "UserShopItem": {
        "type": "object",
        "properties": {
          "shop": {
            "$ref": "#/components/schemas/Shop"
          },
          "role": {
            "type": "string",
            "enum": [
              "owner",
              "admin",
              "manager",
              "cashier",
              "staff"
            ],
            "example": "owner"
          },
          "membershipId": {
            "type": "string",
            "example": "6721ea1b2c3d4e5f6a7b8c92"
          }
        }
      },
      "MemberItem": {
        "type": "object",
        "properties": {
          "_id": {
            "type": "string",
            "example": "6721ea1b2c3d4e5f6a7b8c92"
          },
          "shopId": {
            "type": "string",
            "example": "6721ea1b2c3d4e5f6a7b8c91"
          },
          "role": {
            "type": "string",
            "enum": [
              "owner",
              "admin",
              "manager",
              "cashier",
              "staff"
            ],
            "example": "cashier"
          },
          "status": {
            "type": "string",
            "enum": [
              "active",
              "suspended",
              "removed"
            ],
            "example": "active"
          },
          "userId": {
            "type": "object",
            "properties": {
              "_id": {
                "type": "string",
                "example": "6721ea1b2c3d4e5f6a7b8c95"
              },
              "fullName": {
                "type": "string",
                "example": "Nishana Employee"
              },
              "email": {
                "type": "string",
                "format": "email",
                "example": "nishana@smartdukaan.com"
              },
              "phone": {
                "type": "string",
                "example": "9847000111"
              },
              "status": {
                "type": "string",
                "example": "active"
              }
            }
          },
          "createdAt": {
            "type": "string",
            "format": "date-time"
          },
          "updatedAt": {
            "type": "string",
            "format": "date-time"
          }
        }
      },
      "RegisterRequest": {
        "type": "object",
        "required": [
          "fullName",
          "email",
          "password",
          "shopName"
        ],
        "properties": {
          "fullName": {
            "type": "string",
            "minLength": 2,
            "maxLength": 100,
            "example": "Muhammed Sajid"
          },
          "email": {
            "type": "string",
            "format": "email",
            "example": "sajid@smartdukaan.com"
          },
          "phone": {
            "type": "string",
            "example": "9876543210"
          },
          "password": {
            "type": "string",
            "minLength": 8,
            "maxLength": 128,
            "example": "K3ralaMobile!2026"
          },
          "shopName": {
            "type": "string",
            "minLength": 2,
            "maxLength": 100,
            "example": "Smart Mobiles Calicut"
          }
        }
      },
      "LoginRequest": {
        "type": "object",
        "required": [
          "email",
          "password"
        ],
        "properties": {
          "email": {
            "type": "string",
            "format": "email",
            "example": "sajid@smartdukaan.com"
          },
          "password": {
            "type": "string",
            "example": "K3ralaMobile!2026"
          }
        }
      },
      "RefreshRequest": {
        "type": "object",
        "properties": {
          "refreshToken": {
            "type": "string",
            "description": "Optional if browser supplies the `sd_refresh` cookie",
            "example": "a7c92b84...64-bytes-hex..."
          }
        }
      },
      "CreateShopRequest": {
        "type": "object",
        "required": [
          "name"
        ],
        "properties": {
          "name": {
            "type": "string",
            "minLength": 2,
            "maxLength": 100,
            "example": "Smart Mobiles Kochi"
          },
          "phone": {
            "type": "string",
            "example": "9847223344"
          },
          "email": {
            "type": "string",
            "format": "email",
            "example": "kochi@smartdukaan.com"
          },
          "address": {
            "type": "string",
            "example": "MG Road, Kochi, Kerala 682016"
          },
          "currency": {
            "type": "string",
            "length": 3,
            "default": "INR",
            "example": "INR"
          },
          "timezone": {
            "type": "string",
            "default": "Asia/Kolkata",
            "example": "Asia/Kolkata"
          }
        }
      },
      "UpdateShopRequest": {
        "type": "object",
        "properties": {
          "name": {
            "type": "string",
            "minLength": 2,
            "maxLength": 100,
            "example": "Smart Mobiles Mega Store"
          },
          "phone": {
            "type": "string",
            "example": "9847111222"
          },
          "email": {
            "type": "string",
            "format": "email",
            "example": "contact@smartdukaan.com"
          },
          "address": {
            "type": "string",
            "example": "Mavoor Road, Kozhikode, Kerala"
          },
          "currency": {
            "type": "string",
            "length": 3,
            "example": "INR"
          },
          "timezone": {
            "type": "string",
            "example": "Asia/Kolkata"
          }
        }
      },
      "AddMemberRequest": {
        "type": "object",
        "required": [
          "email",
          "role"
        ],
        "properties": {
          "email": {
            "type": "string",
            "format": "email",
            "example": "staff1@smartdukaan.com"
          },
          "role": {
            "type": "string",
            "enum": [
              "owner",
              "admin",
              "manager",
              "cashier",
              "staff"
            ],
            "example": "cashier"
          }
        }
      },
      "UpdateMemberRequest": {
        "type": "object",
        "properties": {
          "role": {
            "type": "string",
            "enum": [
              "owner",
              "admin",
              "manager",
              "cashier",
              "staff"
            ],
            "example": "manager"
          },
          "status": {
            "type": "string",
            "enum": [
              "active",
              "suspended"
            ],
            "example": "active"
          }
        }
      },
      "AuthResponse": {
        "type": "object",
        "properties": {
          "success": {
            "type": "boolean",
            "example": true
          },
          "message": {
            "type": "string",
            "example": "Registration successful"
          },
          "data": {
            "type": "object",
            "properties": {
              "user": {
                "$ref": "#/components/schemas/User"
              },
              "shop": {
                "$ref": "#/components/schemas/Shop"
              },
              "accessToken": {
                "type": "string",
                "example": "eyJhbGciOiJIUzI1NiIsIn..."
              }
            }
          }
        }
      },
      "LoginResponse": {
        "type": "object",
        "properties": {
          "success": {
            "type": "boolean",
            "example": true
          },
          "data": {
            "type": "object",
            "properties": {
              "user": {
                "$ref": "#/components/schemas/User"
              },
              "shops": {
                "type": "array",
                "items": {
                  "$ref": "#/components/schemas/UserShopItem"
                }
              },
              "accessToken": {
                "type": "string",
                "example": "eyJhbGciOiJIUzI1NiIsIn..."
              }
            }
          }
        }
      },
      "TokenResponse": {
        "type": "object",
        "properties": {
          "success": {
            "type": "boolean",
            "example": true
          },
          "data": {
            "type": "object",
            "properties": {
              "accessToken": {
                "type": "string",
                "example": "eyJhbGciOiJIUzI1NiIsIn..."
              }
            }
          }
        }
      },
      "MeResponse": {
        "type": "object",
        "properties": {
          "success": {
            "type": "boolean",
            "example": true
          },
          "data": {
            "type": "object",
            "properties": {
              "user": {
                "$ref": "#/components/schemas/User"
              },
              "shops": {
                "type": "array",
                "items": {
                  "$ref": "#/components/schemas/UserShopItem"
                }
              }
            }
          }
        }
      },
      "ProductVariant": {
        "type": "object",
        "required": [
          "_id",
          "name",
          "sku",
          "costPrice",
          "sellingPrice",
          "status"
        ],
        "properties": {
          "_id": {
            "type": "string",
            "example": "6722ea1b2c3d4e5f6a7b8c01"
          },
          "name": {
            "type": "string",
            "example": "Natural Titanium 256GB"
          },
          "sku": {
            "type": "string",
            "example": "IPHONE15P-V1"
          },
          "barcode": {
            "type": "string",
            "nullable": true,
            "example": "195949012345"
          },
          "costPrice": {
            "type": "integer",
            "minimum": 0,
            "description": "Cost price in paise (₹1.00 = 100 paise)",
            "example": 11000000
          },
          "sellingPrice": {
            "type": "integer",
            "minimum": 0,
            "description": "Selling price in paise (₹1.00 = 100 paise)",
            "example": 12490000
          },
          "attributes": {
            "type": "object",
            "additionalProperties": {
              "type": "string"
            },
            "description": "Key-value map of variant attributes (e.g. Color, Storage)",
            "example": {
              "Color": "Natural Titanium",
              "Storage": "256GB"
            }
          },
          "status": {
            "type": "string",
            "enum": [
              "active",
              "inactive"
            ],
            "example": "active"
          }
        }
      },
      "Product": {
        "type": "object",
        "required": [
          "_id",
          "shopId",
          "name",
          "sku",
          "unit",
          "costPrice",
          "sellingPrice",
          "taxRate",
          "hasVariants",
          "status",
          "lowStockThreshold",
          "createdBy",
          "updatedBy",
          "createdAt",
          "updatedAt"
        ],
        "properties": {
          "_id": {
            "type": "string",
            "example": "6722ea1b2c3d4e5f6a7b8c00"
          },
          "shopId": {
            "type": "string",
            "example": "6721ea1b2c3d4e5f6a7b8c91"
          },
          "name": {
            "type": "string",
            "example": "iPhone 15 Pro"
          },
          "sku": {
            "type": "string",
            "example": "IPHONE15P"
          },
          "barcode": {
            "type": "string",
            "nullable": true,
            "example": "195949000000"
          },
          "category": {
            "type": "string",
            "nullable": true,
            "example": "Smartphones"
          },
          "brand": {
            "type": "string",
            "nullable": true,
            "example": "Apple"
          },
          "description": {
            "type": "string",
            "nullable": true,
            "example": "Apple iPhone 15 Pro with A17 Pro chip and Titanium build"
          },
          "unit": {
            "type": "string",
            "enum": [
              "pcs",
              "box",
              "kg",
              "g",
              "l",
              "ml",
              "pair",
              "set"
            ],
            "example": "pcs"
          },
          "costPrice": {
            "type": "integer",
            "minimum": 0,
            "description": "Cost price in paise (₹1.00 = 100 paise)",
            "example": 11000000
          },
          "sellingPrice": {
            "type": "integer",
            "minimum": 0,
            "description": "Selling price in paise (₹1.00 = 100 paise)",
            "example": 12490000
          },
          "taxRate": {
            "type": "number",
            "minimum": 0,
            "maximum": 100,
            "example": 18
          },
          "hasVariants": {
            "type": "boolean",
            "example": true
          },
          "variants": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/ProductVariant"
            }
          },
          "status": {
            "type": "string",
            "enum": [
              "active",
              "inactive",
              "archived"
            ],
            "example": "active"
          },
          "lowStockThreshold": {
            "type": "integer",
            "minimum": 0,
            "example": 5
          },
          "createdBy": {
            "type": "string",
            "example": "6721ea1b2c3d4e5f6a7b8c90"
          },
          "updatedBy": {
            "type": "string",
            "example": "6721ea1b2c3d4e5f6a7b8c90"
          },
          "createdAt": {
            "type": "string",
            "format": "date-time"
          },
          "updatedAt": {
            "type": "string",
            "format": "date-time"
          }
        }
      },
      "VariantInput": {
        "type": "object",
        "required": [
          "name",
          "sellingPrice"
        ],
        "properties": {
          "name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 150,
            "example": "Natural Titanium 256GB"
          },
          "sku": {
            "type": "string",
            "maxLength": 50,
            "example": "IPHONE15P-256-TI"
          },
          "barcode": {
            "type": "string",
            "maxLength": 100,
            "example": "195949012345"
          },
          "costPrice": {
            "type": "integer",
            "minimum": 0,
            "default": 0,
            "description": "Cost price in paise (₹1.00 = 100 paise)",
            "example": 11000000
          },
          "sellingPrice": {
            "type": "integer",
            "minimum": 0,
            "description": "Selling price in paise (₹1.00 = 100 paise)",
            "example": 12490000
          },
          "attributes": {
            "type": "object",
            "additionalProperties": {
              "type": "string"
            },
            "example": {
              "Color": "Natural Titanium",
              "Storage": "256GB"
            }
          },
          "status": {
            "type": "string",
            "enum": [
              "active",
              "inactive"
            ],
            "default": "active"
          },
          "openingQuantity": {
            "type": "integer",
            "minimum": 0,
            "default": 0,
            "description": "Initial opening stock for this specific variant",
            "example": 10
          }
        }
      },
      "CreateProductRequest": {
        "type": "object",
        "required": [
          "name"
        ],
        "properties": {
          "name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200,
            "example": "iPhone 15 Pro"
          },
          "sku": {
            "type": "string",
            "maxLength": 50,
            "description": "Optional uppercase SKU. If omitted, a unique SKU is auto-generated.",
            "example": "IPHONE15P"
          },
          "barcode": {
            "type": "string",
            "maxLength": 100,
            "example": "195949000000"
          },
          "category": {
            "type": "string",
            "maxLength": 100,
            "example": "Smartphones"
          },
          "brand": {
            "type": "string",
            "maxLength": 100,
            "example": "Apple"
          },
          "description": {
            "type": "string",
            "maxLength": 1000,
            "example": "Apple iPhone 15 Pro Titanium"
          },
          "unit": {
            "type": "string",
            "enum": [
              "pcs",
              "box",
              "kg",
              "g",
              "l",
              "ml",
              "pair",
              "set"
            ],
            "default": "pcs"
          },
          "costPrice": {
            "type": "integer",
            "minimum": 0,
            "default": 0,
            "description": "Cost price in paise (₹1.00 = 100 paise)",
            "example": 11000000
          },
          "sellingPrice": {
            "type": "integer",
            "minimum": 0,
            "description": "Selling price in paise. Required if hasVariants is false. If hasVariants is true and omitted, defaults to minimum variant price.",
            "example": 12490000
          },
          "taxRate": {
            "type": "number",
            "minimum": 0,
            "maximum": 100,
            "default": 0,
            "example": 18
          },
          "hasVariants": {
            "type": "boolean",
            "default": false,
            "example": true
          },
          "variants": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/VariantInput"
            },
            "description": "Required if hasVariants is true (minimum 1 variant)"
          },
          "lowStockThreshold": {
            "type": "integer",
            "minimum": 0,
            "default": 5,
            "example": 5
          },
          "openingQuantity": {
            "type": "integer",
            "minimum": 0,
            "default": 0,
            "description": "Initial opening stock for non-variant products (ignored if hasVariants is true)",
            "example": 25
          }
        }
      },
      "UpdateProductRequest": {
        "type": "object",
        "description": "Product metadata update payload. At least one field must be provided.",
        "properties": {
          "name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200,
            "example": "iPhone 15 Pro Max"
          },
          "sku": {
            "type": "string",
            "maxLength": 50,
            "example": "IPHONE15PM"
          },
          "barcode": {
            "type": "string",
            "maxLength": 100,
            "nullable": true,
            "example": "195949111222"
          },
          "category": {
            "type": "string",
            "maxLength": 100,
            "nullable": true,
            "example": "Flagship Smartphones"
          },
          "brand": {
            "type": "string",
            "maxLength": 100,
            "nullable": true,
            "example": "Apple Inc."
          },
          "description": {
            "type": "string",
            "maxLength": 1000,
            "nullable": true,
            "example": "Updated description"
          },
          "unit": {
            "type": "string",
            "enum": [
              "pcs",
              "box",
              "kg",
              "g",
              "l",
              "ml",
              "pair",
              "set"
            ],
            "example": "pcs"
          },
          "costPrice": {
            "type": "integer",
            "minimum": 0,
            "description": "Cost price in paise",
            "example": 12000000
          },
          "sellingPrice": {
            "type": "integer",
            "minimum": 0,
            "description": "Selling price in paise",
            "example": 13990000
          },
          "taxRate": {
            "type": "number",
            "minimum": 0,
            "maximum": 100,
            "example": 18
          },
          "status": {
            "type": "string",
            "enum": [
              "active",
              "inactive"
            ],
            "example": "active"
          },
          "lowStockThreshold": {
            "type": "integer",
            "minimum": 0,
            "example": 8
          }
        }
      },
      "AddVariantRequest": {
        "$ref": "#/components/schemas/VariantInput"
      },
      "UpdateVariantRequest": {
        "type": "object",
        "description": "Variant metadata update payload. At least one field must be provided.",
        "properties": {
          "name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 150,
            "example": "Black Titanium 512GB"
          },
          "sku": {
            "type": "string",
            "maxLength": 50,
            "example": "IPHONE15P-512-BK"
          },
          "barcode": {
            "type": "string",
            "maxLength": 100,
            "nullable": true,
            "example": "195949333444"
          },
          "costPrice": {
            "type": "integer",
            "minimum": 0,
            "description": "Cost price in paise",
            "example": 13000000
          },
          "sellingPrice": {
            "type": "integer",
            "minimum": 0,
            "description": "Selling price in paise",
            "example": 14990000
          },
          "attributes": {
            "type": "object",
            "additionalProperties": {
              "type": "string"
            },
            "example": {
              "Color": "Black Titanium",
              "Storage": "512GB"
            }
          },
          "status": {
            "type": "string",
            "enum": [
              "active",
              "inactive"
            ],
            "example": "active"
          }
        }
      },
      "ProductResponse": {
        "type": "object",
        "properties": {
          "success": {
            "type": "boolean",
            "example": true
          },
          "message": {
            "type": "string",
            "example": "Product created successfully"
          },
          "data": {
            "$ref": "#/components/schemas/Product"
          }
        }
      },
      "ProductListResponse": {
        "type": "object",
        "properties": {
          "success": {
            "type": "boolean",
            "example": true
          },
          "data": {
            "type": "object",
            "properties": {
              "products": {
                "type": "array",
                "items": {
                  "$ref": "#/components/schemas/Product"
                }
              },
              "total": {
                "type": "integer",
                "example": 42
              },
              "page": {
                "type": "integer",
                "example": 1
              },
              "limit": {
                "type": "integer",
                "example": 20
              },
              "totalPages": {
                "type": "integer",
                "example": 3
              }
            }
          }
        }
      },
      "ProductInventorySnapshot": {
        "type": "object",
        "properties": {
          "variantId": {
            "type": "string",
            "nullable": true,
            "example": "6722ea1b2c3d4e5f6a7b8c01"
          },
          "quantityOnHand": {
            "type": "integer",
            "example": 25
          },
          "reservedQuantity": {
            "type": "integer",
            "example": 3
          },
          "availableQuantity": {
            "type": "integer",
            "example": 22
          }
        }
      },
      "ProductDetailResponse": {
        "type": "object",
        "properties": {
          "success": {
            "type": "boolean",
            "example": true
          },
          "data": {
            "type": "object",
            "properties": {
              "product": {
                "$ref": "#/components/schemas/Product"
              },
              "inventory": {
                "type": "array",
                "items": {
                  "$ref": "#/components/schemas/ProductInventorySnapshot"
                }
              }
            }
          }
        }
      },
      "EnrichedInventoryItem": {
        "type": "object",
        "properties": {
          "_id": {
            "type": "string",
            "example": "6723fa1b2c3d4e5f6a7b8d00"
          },
          "shopId": {
            "type": "string",
            "example": "6721ea1b2c3d4e5f6a7b8c91"
          },
          "productId": {
            "type": "string",
            "example": "6722ea1b2c3d4e5f6a7b8c00"
          },
          "variantId": {
            "type": "string",
            "nullable": true,
            "example": "6722ea1b2c3d4e5f6a7b8c01"
          },
          "quantityOnHand": {
            "type": "integer",
            "example": 25
          },
          "reservedQuantity": {
            "type": "integer",
            "example": 3
          },
          "availableQuantity": {
            "type": "integer",
            "example": 22
          },
          "location": {
            "type": "string",
            "example": "Rack A-2, Shelf 3"
          },
          "product": {
            "type": "object",
            "properties": {
              "_id": {
                "type": "string",
                "example": "6722ea1b2c3d4e5f6a7b8c00"
              },
              "name": {
                "type": "string",
                "example": "iPhone 15 Pro"
              },
              "sku": {
                "type": "string",
                "example": "IPHONE15P"
              },
              "barcode": {
                "type": "string",
                "nullable": true,
                "example": "195949000000"
              },
              "category": {
                "type": "string",
                "nullable": true,
                "example": "Smartphones"
              },
              "brand": {
                "type": "string",
                "nullable": true,
                "example": "Apple"
              },
              "unit": {
                "type": "string",
                "example": "pcs"
              },
              "status": {
                "type": "string",
                "example": "active"
              },
              "lowStockThreshold": {
                "type": "integer",
                "example": 5
              },
              "hasVariants": {
                "type": "boolean",
                "example": true
              }
            }
          },
          "variant": {
            "type": "object",
            "nullable": true,
            "properties": {
              "_id": {
                "type": "string",
                "example": "6722ea1b2c3d4e5f6a7b8c01"
              },
              "name": {
                "type": "string",
                "example": "Natural Titanium 256GB"
              },
              "sku": {
                "type": "string",
                "example": "IPHONE15P-V1"
              },
              "barcode": {
                "type": "string",
                "nullable": true,
                "example": "195949012345"
              },
              "status": {
                "type": "string",
                "example": "active"
              },
              "attributes": {
                "type": "object",
                "additionalProperties": {
                  "type": "string"
                },
                "example": {
                  "Color": "Natural Titanium",
                  "Storage": "256GB"
                }
              }
            }
          },
          "updatedBy": {
            "type": "string",
            "example": "6721ea1b2c3d4e5f6a7b8c90"
          },
          "createdAt": {
            "type": "string",
            "format": "date-time"
          },
          "updatedAt": {
            "type": "string",
            "format": "date-time"
          }
        }
      },
      "InventoryListResponse": {
        "type": "object",
        "properties": {
          "success": {
            "type": "boolean",
            "example": true
          },
          "data": {
            "type": "object",
            "properties": {
              "items": {
                "type": "array",
                "items": {
                  "$ref": "#/components/schemas/EnrichedInventoryItem"
                }
              },
              "total": {
                "type": "integer",
                "example": 35
              },
              "page": {
                "type": "integer",
                "example": 1
              },
              "limit": {
                "type": "integer",
                "example": 50
              },
              "totalPages": {
                "type": "integer",
                "example": 1
              }
            }
          }
        }
      },
      "ProductInventoryDetailsResponse": {
        "type": "object",
        "properties": {
          "success": {
            "type": "boolean",
            "example": true
          },
          "data": {
            "type": "object",
            "properties": {
              "product": {
                "type": "object",
                "properties": {
                  "_id": {
                    "type": "string",
                    "example": "6722ea1b2c3d4e5f6a7b8c00"
                  },
                  "name": {
                    "type": "string",
                    "example": "iPhone 15 Pro"
                  },
                  "sku": {
                    "type": "string",
                    "example": "IPHONE15P"
                  },
                  "barcode": {
                    "type": "string",
                    "nullable": true,
                    "example": "195949000000"
                  },
                  "category": {
                    "type": "string",
                    "nullable": true,
                    "example": "Smartphones"
                  },
                  "brand": {
                    "type": "string",
                    "nullable": true,
                    "example": "Apple"
                  },
                  "unit": {
                    "type": "string",
                    "example": "pcs"
                  },
                  "status": {
                    "type": "string",
                    "example": "active"
                  },
                  "lowStockThreshold": {
                    "type": "integer",
                    "example": 5
                  },
                  "hasVariants": {
                    "type": "boolean",
                    "example": true
                  }
                }
              },
              "inventory": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "_id": {
                      "type": "string",
                      "example": "6723fa1b2c3d4e5f6a7b8d00"
                    },
                    "variantId": {
                      "type": "string",
                      "nullable": true,
                      "example": "6722ea1b2c3d4e5f6a7b8c01"
                    },
                    "variantName": {
                      "type": "string",
                      "example": "Natural Titanium 256GB"
                    },
                    "variantSku": {
                      "type": "string",
                      "example": "IPHONE15P-V1"
                    },
                    "quantityOnHand": {
                      "type": "integer",
                      "example": 25
                    },
                    "reservedQuantity": {
                      "type": "integer",
                      "example": 3
                    },
                    "availableQuantity": {
                      "type": "integer",
                      "example": 22
                    },
                    "location": {
                      "type": "string",
                      "nullable": true,
                      "example": "Counter Display"
                    },
                    "updatedAt": {
                      "type": "string",
                      "format": "date-time"
                    }
                  }
                }
              }
            }
          }
        }
      },
      "AdjustStockRequest": {
        "type": "object",
        "required": [
          "productId",
          "type",
          "quantity"
        ],
        "properties": {
          "productId": {
            "type": "string",
            "pattern": "^[0-9a-fA-F]{24}$",
            "example": "6722ea1b2c3d4e5f6a7b8c00"
          },
          "variantId": {
            "type": "string",
            "pattern": "^[0-9a-fA-F]{24}$",
            "nullable": true,
            "description": "Required if product has variants. Forbidden if product does not have variants.",
            "example": "6722ea1b2c3d4e5f6a7b8c01"
          },
          "type": {
            "type": "string",
            "enum": [
              "adjustment_in",
              "adjustment_out"
            ],
            "description": "Strictly adjustment_in (inbound intake) or adjustment_out (outbound depletion)",
            "example": "adjustment_in"
          },
          "quantity": {
            "type": "integer",
            "minimum": 1,
            "description": "Adjustment quantity (must be a positive integer)",
            "example": 10
          },
          "reference": {
            "type": "string",
            "maxLength": 100,
            "description": "Optional reference ID or document number",
            "example": "STOCK-AUDIT-2026-NOV"
          },
          "note": {
            "type": "string",
            "maxLength": 500,
            "description": "Optional human-readable audit reason or explanation",
            "example": "Received supplementary shipment from distributor"
          }
        }
      },
      "StockMovement": {
        "type": "object",
        "required": [
          "_id",
          "shopId",
          "productId",
          "type",
          "quantity",
          "quantityBefore",
          "quantityAfter",
          "performedBy",
          "createdAt"
        ],
        "properties": {
          "_id": {
            "type": "string",
            "example": "6724aa1b2c3d4e5f6a7b8e01"
          },
          "shopId": {
            "type": "string",
            "example": "6721ea1b2c3d4e5f6a7b8c91"
          },
          "productId": {
            "oneOf": [
              {
                "type": "string",
                "example": "6722ea1b2c3d4e5f6a7b8c00"
              },
              {
                "type": "object",
                "properties": {
                  "_id": {
                    "type": "string",
                    "example": "6722ea1b2c3d4e5f6a7b8c00"
                  },
                  "name": {
                    "type": "string",
                    "example": "iPhone 15 Pro"
                  },
                  "sku": {
                    "type": "string",
                    "example": "IPHONE15P"
                  }
                }
              }
            ]
          },
          "variantId": {
            "type": "string",
            "nullable": true,
            "example": "6722ea1b2c3d4e5f6a7b8c01"
          },
          "type": {
            "type": "string",
            "enum": [
              "opening",
              "purchase",
              "adjustment_in",
              "adjustment_out",
              "sale",
              "return_in",
              "return_out",
              "transfer_in",
              "transfer_out"
            ],
            "example": "adjustment_in"
          },
          "quantity": {
            "type": "integer",
            "description": "Signed quantity delta (+ for additions, - for deductions)",
            "example": 10
          },
          "quantityBefore": {
            "type": "integer",
            "minimum": 0,
            "example": 15
          },
          "quantityAfter": {
            "type": "integer",
            "minimum": 0,
            "example": 25
          },
          "reference": {
            "type": "string",
            "nullable": true,
            "example": "STOCK-AUDIT-2026-NOV"
          },
          "note": {
            "type": "string",
            "nullable": true,
            "example": "Received supplementary shipment"
          },
          "performedBy": {
            "oneOf": [
              {
                "type": "string",
                "example": "6721ea1b2c3d4e5f6a7b8c90"
              },
              {
                "type": "object",
                "properties": {
                  "_id": {
                    "type": "string",
                    "example": "6721ea1b2c3d4e5f6a7b8c90"
                  },
                  "fullName": {
                    "type": "string",
                    "example": "Muhammed Sajid"
                  }
                }
              }
            ]
          },
          "createdAt": {
            "type": "string",
            "format": "date-time"
          }
        }
      },
      "AdjustStockResponse": {
        "type": "object",
        "properties": {
          "success": {
            "type": "boolean",
            "example": true
          },
          "message": {
            "type": "string",
            "example": "Stock adjusted successfully"
          },
          "data": {
            "type": "object",
            "properties": {
              "inventory": {
                "type": "object",
                "properties": {
                  "_id": {
                    "type": "string",
                    "example": "6723fa1b2c3d4e5f6a7b8d00"
                  },
                  "shopId": {
                    "type": "string",
                    "example": "6721ea1b2c3d4e5f6a7b8c91"
                  },
                  "productId": {
                    "type": "string",
                    "example": "6722ea1b2c3d4e5f6a7b8c00"
                  },
                  "variantId": {
                    "type": "string",
                    "nullable": true,
                    "example": "6722ea1b2c3d4e5f6a7b8c01"
                  },
                  "quantityOnHand": {
                    "type": "integer",
                    "example": 25
                  },
                  "reservedQuantity": {
                    "type": "integer",
                    "example": 3
                  },
                  "location": {
                    "type": "string",
                    "nullable": true,
                    "example": "Counter Display"
                  },
                  "updatedBy": {
                    "type": "string",
                    "example": "6721ea1b2c3d4e5f6a7b8c90"
                  },
                  "createdAt": {
                    "type": "string",
                    "format": "date-time"
                  },
                  "updatedAt": {
                    "type": "string",
                    "format": "date-time"
                  }
                }
              },
              "movement": {
                "$ref": "#/components/schemas/StockMovement"
              }
            }
          }
        }
      },
      "StockMovementListResponse": {
        "type": "object",
        "properties": {
          "success": {
            "type": "boolean",
            "example": true
          },
          "data": {
            "type": "object",
            "properties": {
              "movements": {
                "type": "array",
                "items": {
                  "$ref": "#/components/schemas/StockMovement"
                }
              },
              "total": {
                "type": "integer",
                "example": 120
              },
              "page": {
                "type": "integer",
                "example": 1
              },
              "limit": {
                "type": "integer",
                "example": 50
              },
              "totalPages": {
                "type": "integer",
                "example": 3
              }
            }
          }
        }
      },
      "LowStockAlertItem": {
        "type": "object",
        "properties": {
          "inventoryId": {
            "type": "string",
            "example": "6723fa1b2c3d4e5f6a7b8d00"
          },
          "productId": {
            "type": "string",
            "example": "6722ea1b2c3d4e5f6a7b8c00"
          },
          "productName": {
            "type": "string",
            "example": "iPhone 15 Pro"
          },
          "productSku": {
            "type": "string",
            "example": "IPHONE15P"
          },
          "variantId": {
            "type": "string",
            "nullable": true,
            "example": "6722ea1b2c3d4e5f6a7b8c01"
          },
          "variantName": {
            "type": "string",
            "example": "Natural Titanium 256GB"
          },
          "variantSku": {
            "type": "string",
            "example": "IPHONE15P-V1"
          },
          "quantityOnHand": {
            "type": "integer",
            "example": 4
          },
          "reservedQuantity": {
            "type": "integer",
            "example": 1
          },
          "availableQuantity": {
            "type": "integer",
            "example": 3
          },
          "lowStockThreshold": {
            "type": "integer",
            "example": 5
          },
          "deficit": {
            "type": "integer",
            "description": "Calculated deficit = max(0, lowStockThreshold - availableQuantity)",
            "example": 2
          }
        }
      },
      "LowStockAlertsResponse": {
        "type": "object",
        "properties": {
          "success": {
            "type": "boolean",
            "example": true
          },
          "data": {
            "type": "object",
            "properties": {
              "alerts": {
                "type": "array",
                "items": {
                  "$ref": "#/components/schemas/LowStockAlertItem"
                }
              },
              "total": {
                "type": "integer",
                "example": 8
              },
              "page": {
                "type": "integer",
                "example": 1
              },
              "limit": {
                "type": "integer",
                "example": 50
              },
              "totalPages": {
                "type": "integer",
                "example": 1
              }
            }
          }
        }
      },
      "SupplierInput": {
        "type": "object",
        "required": [
          "name"
        ],
        "properties": {
          "name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 150,
            "example": "Kerala Mobile Distributors Pvt Ltd"
          },
          "phone": {
            "type": "string",
            "maxLength": 20,
            "example": "+919876543210"
          },
          "email": {
            "type": "string",
            "format": "email",
            "maxLength": 150,
            "example": "sales@keralamobiles.com"
          },
          "address": {
            "type": "string",
            "maxLength": 500,
            "example": "MG Road, Ernakulam, Kerala 682016"
          },
          "gstNumber": {
            "type": "string",
            "pattern": "^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$",
            "maxLength": 20,
            "description": "Standard 15-character Indian Goods and Services Tax Identification Number (GSTIN)",
            "example": "32ABCDE1234F1Z5"
          },
          "notes": {
            "type": "string",
            "maxLength": 1000,
            "example": "Official Apple & Samsung wholesale distributor in Kerala"
          }
        }
      },
      "UpdateSupplierInput": {
        "type": "object",
        "description": "At least one field must be provided for update. Optional text fields accept null to clear the stored value; omitted fields remain unchanged. Empty or whitespace-only strings are rejected with HTTP 400.",
        "properties": {
          "name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 150,
            "example": "Kerala Mobile Distributors Pvt Ltd"
          },
          "phone": {
            "type": "string",
            "nullable": true,
            "minLength": 1,
            "maxLength": 20,
            "description": "Send null to clear the stored phone number.",
            "example": "+919876543210"
          },
          "email": {
            "type": "string",
            "format": "email",
            "nullable": true,
            "minLength": 1,
            "maxLength": 150,
            "description": "Send null to clear the stored email address.",
            "example": "sales@keralamobiles.com"
          },
          "address": {
            "type": "string",
            "nullable": true,
            "minLength": 1,
            "maxLength": 500,
            "description": "Send null to clear the stored address.",
            "example": "MG Road, Ernakulam, Kerala 682016"
          },
          "gstNumber": {
            "type": "string",
            "nullable": true,
            "pattern": "^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$",
            "minLength": 1,
            "maxLength": 20,
            "description": "Send null to clear the stored GSTIN.",
            "example": "32ABCDE1234F1Z5"
          },
          "notes": {
            "type": "string",
            "nullable": true,
            "minLength": 1,
            "maxLength": 1000,
            "description": "Send null to clear the stored notes.",
            "example": "Updated credit terms to Net 30"
          },
          "status": {
            "type": "string",
            "enum": [
              "active",
              "inactive"
            ],
            "example": "active"
          }
        }
      },
      "SupplierResponse": {
        "type": "object",
        "properties": {
          "success": {
            "type": "boolean",
            "example": true
          },
          "data": {
            "type": "object",
            "properties": {
              "_id": {
                "type": "string",
                "example": "6725ea1b2c3d4e5f6a7b8c01"
              },
              "shopId": {
                "type": "string",
                "example": "6720ea1b2c3d4e5f6a7b8c99"
              },
              "name": {
                "type": "string",
                "example": "Kerala Mobile Distributors Pvt Ltd"
              },
              "phone": {
                "type": "string",
                "example": "+919876543210"
              },
              "email": {
                "type": "string",
                "example": "sales@keralamobiles.com"
              },
              "address": {
                "type": "string",
                "example": "MG Road, Ernakulam, Kerala 682016"
              },
              "gstNumber": {
                "type": "string",
                "example": "32ABCDE1234F1Z5"
              },
              "notes": {
                "type": "string",
                "example": "Official Apple & Samsung distributor"
              },
              "status": {
                "type": "string",
                "enum": [
                  "active",
                  "inactive"
                ],
                "example": "active"
              },
              "createdBy": {
                "type": "string",
                "example": "6721ea1b2c3d4e5f6a7b8c90"
              },
              "updatedBy": {
                "type": "string",
                "example": "6721ea1b2c3d4e5f6a7b8c90"
              },
              "createdAt": {
                "type": "string",
                "format": "date-time",
                "example": "2026-11-20T10:00:00.000Z"
              },
              "updatedAt": {
                "type": "string",
                "format": "date-time",
                "example": "2026-11-20T10:00:00.000Z"
              }
            }
          },
          "message": {
            "type": "string",
            "example": "Supplier created successfully"
          }
        }
      },
      "SupplierListResponse": {
        "type": "object",
        "properties": {
          "success": {
            "type": "boolean",
            "example": true
          },
          "data": {
            "type": "object",
            "properties": {
              "suppliers": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "_id": {
                      "type": "string",
                      "example": "6725ea1b2c3d4e5f6a7b8c01"
                    },
                    "shopId": {
                      "type": "string",
                      "example": "6720ea1b2c3d4e5f6a7b8c99"
                    },
                    "name": {
                      "type": "string",
                      "example": "Kerala Mobile Distributors Pvt Ltd"
                    },
                    "phone": {
                      "type": "string",
                      "example": "+919876543210"
                    },
                    "email": {
                      "type": "string",
                      "example": "sales@keralamobiles.com"
                    },
                    "address": {
                      "type": "string",
                      "example": "MG Road, Ernakulam, Kerala 682016"
                    },
                    "gstNumber": {
                      "type": "string",
                      "example": "32ABCDE1234F1Z5"
                    },
                    "status": {
                      "type": "string",
                      "enum": [
                        "active",
                        "inactive"
                      ],
                      "example": "active"
                    },
                    "createdAt": {
                      "type": "string",
                      "format": "date-time"
                    },
                    "updatedAt": {
                      "type": "string",
                      "format": "date-time"
                    }
                  }
                }
              },
              "total": {
                "type": "integer",
                "example": 15
              },
              "page": {
                "type": "integer",
                "example": 1
              },
              "limit": {
                "type": "integer",
                "example": 50
              },
              "totalPages": {
                "type": "integer",
                "example": 1
              }
            }
          }
        }
      },
      "PurchaseItemInput": {
        "type": "object",
        "required": [
          "productId",
          "orderedQuantity",
          "unitCostPaise"
        ],
        "properties": {
          "productId": {
            "type": "string",
            "pattern": "^[0-9a-fA-F]{24}$",
            "description": "24-character Product ID",
            "example": "6722ea1b2c3d4e5f6a7b8c00"
          },
          "variantId": {
            "type": "string",
            "pattern": "^[0-9a-fA-F]{24}$",
            "nullable": true,
            "description": "24-character Variant ID (required if product has variants, null if non-variant)",
            "example": "6722ea1b2c3d4e5f6a7b8c01"
          },
          "orderedQuantity": {
            "type": "integer",
            "minimum": 1,
            "maximum": 1000000,
            "description": "Ordered quantity (positive integer)",
            "example": 10
          },
          "unitCostPaise": {
            "type": "integer",
            "minimum": 0,
            "maximum": 1000000000,
            "description": "Cost per unit in integer paise (₹110,000.00 = 11,000,000 paise)",
            "example": 11000000
          },
          "taxRatePct": {
            "type": "number",
            "minimum": 0,
            "maximum": 100,
            "default": 0,
            "description": "Tax percentage applied to this line item (e.g. 18 for 18% GST)",
            "example": 18
          },
          "discountPaise": {
            "type": "integer",
            "minimum": 0,
            "default": 0,
            "description": "Total discount for this line item in paise. Cannot exceed (orderedQuantity * unitCostPaise)",
            "example": 1000000
          }
        }
      },
      "CreatePurchaseInput": {
        "type": "object",
        "properties": {
          "supplierId": {
            "type": "string",
            "pattern": "^[0-9a-fA-F]{24}$",
            "nullable": true,
            "description": "Optional Supplier ID. Must belong to active supplier in this shop.",
            "example": "6725ea1b2c3d4e5f6a7b8c01"
          },
          "invoiceNumber": {
            "type": "string",
            "maxLength": 100,
            "example": "INV-2026-8812"
          },
          "purchaseDate": {
            "type": "string",
            "format": "date-time",
            "example": "2026-11-20T10:00:00.000Z"
          },
          "taxMode": {
            "type": "string",
            "enum": [
              "exclusive",
              "inclusive"
            ],
            "default": "exclusive",
            "description": "Tax calculation mode: 'exclusive' adds tax onto discounted subtotal; 'inclusive' extracts tax from discounted total.",
            "example": "exclusive"
          },
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/PurchaseItemInput"
            },
            "default": []
          },
          "notes": {
            "type": "string",
            "maxLength": 1000,
            "example": "Pre-order consignment for Onam festival sale"
          }
        }
      },
      "UpdatePurchaseInput": {
        "type": "object",
        "description": "At least one field must be provided. Allowed only while purchase is in 'draft' status and unpaid. Optional text fields accept null to clear the stored value; omitted fields remain unchanged. Empty or whitespace-only strings are rejected with HTTP 400. Setting supplierId to null clears both the supplier link and cached supplierName.",
        "properties": {
          "supplierId": {
            "type": "string",
            "pattern": "^[0-9a-fA-F]{24}$",
            "nullable": true,
            "description": "Send null to clear the supplier link and cached supplierName.",
            "example": "6725ea1b2c3d4e5f6a7b8c01"
          },
          "invoiceNumber": {
            "type": "string",
            "nullable": true,
            "minLength": 1,
            "maxLength": 100,
            "description": "Send null to clear the stored invoice number.",
            "example": "INV-2026-8812-REV1"
          },
          "purchaseDate": {
            "type": "string",
            "format": "date-time",
            "example": "2026-11-20T10:00:00.000Z"
          },
          "taxMode": {
            "type": "string",
            "enum": [
              "exclusive",
              "inclusive"
            ],
            "example": "exclusive"
          },
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/PurchaseItemInput"
            }
          },
          "notes": {
            "type": "string",
            "nullable": true,
            "minLength": 1,
            "maxLength": 1000,
            "description": "Send null to clear the stored notes.",
            "example": "Revised quantity after vendor confirmation"
          }
        }
      },
      "PurchaseItemResponse": {
        "type": "object",
        "properties": {
          "_id": {
            "type": "string",
            "example": "6726ea1b2c3d4e5f6a7b8c11"
          },
          "productId": {
            "type": "string",
            "example": "6722ea1b2c3d4e5f6a7b8c00"
          },
          "variantId": {
            "type": "string",
            "nullable": true,
            "example": "6722ea1b2c3d4e5f6a7b8c01"
          },
          "productName": {
            "type": "string",
            "example": "iPhone 15 Pro"
          },
          "variantName": {
            "type": "string",
            "example": "Natural Titanium 256GB"
          },
          "sku": {
            "type": "string",
            "example": "IPHONE15P-V1"
          },
          "orderedQuantity": {
            "type": "integer",
            "example": 10
          },
          "receivedQuantity": {
            "type": "integer",
            "example": 0
          },
          "unitCostPaise": {
            "type": "integer",
            "example": 11000000
          },
          "taxRatePct": {
            "type": "number",
            "example": 18
          },
          "discountPaise": {
            "type": "integer",
            "example": 1000000
          },
          "lineSubtotalPaise": {
            "type": "integer",
            "example": 109000000
          },
          "lineTaxPaise": {
            "type": "integer",
            "example": 19620000
          },
          "lineTotalPaise": {
            "type": "integer",
            "example": 128620000
          }
        }
      },
      "PurchasePaymentResponse": {
        "type": "object",
        "properties": {
          "status": {
            "type": "string",
            "enum": [
              "unpaid",
              "paid",
              "partial"
            ],
            "example": "unpaid"
          },
          "method": {
            "type": "string",
            "enum": [
              "cash",
              "upi",
              "bank_transfer",
              "other"
            ],
            "example": "bank_transfer"
          },
          "paidAmountPaise": {
            "type": "integer",
            "example": 128620000
          },
          "paymentDate": {
            "type": "string",
            "format": "date-time",
            "example": "2026-11-20T12:00:00.000Z"
          },
          "paymentReference": {
            "type": "string",
            "example": "NEFT-HDFC-9921448"
          },
          "recordedBy": {
            "type": "string",
            "example": "6721ea1b2c3d4e5f6a7b8c90"
          },
          "recordedAt": {
            "type": "string",
            "format": "date-time",
            "example": "2026-11-20T12:00:00.000Z"
          }
        }
      },
      "AttachmentItemResponse": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "example": "6727ea1b2c3d4e5f6a7b8c22"
          },
          "originalName": {
            "type": "string",
            "example": "tax_invoice_2026_001.pdf"
          },
          "contentType": {
            "type": "string",
            "example": "application/pdf"
          },
          "sizeBytes": {
            "type": "integer",
            "example": 245800
          },
          "category": {
            "type": "string",
            "enum": [
              "invoice",
              "bill",
              "delivery_document",
              "other"
            ],
            "example": "invoice"
          },
          "status": {
            "type": "string",
            "enum": [
              "active",
              "deleting"
            ],
            "example": "active"
          },
          "uploadedBy": {
            "type": "string",
            "example": "6721ea1b2c3d4e5f6a7b8c90"
          },
          "uploadedAt": {
            "type": "string",
            "format": "date-time",
            "example": "2026-11-20T11:00:00.000Z"
          }
        }
      },
      "PurchaseResponse": {
        "type": "object",
        "properties": {
          "success": {
            "type": "boolean",
            "example": true
          },
          "data": {
            "type": "object",
            "properties": {
              "_id": {
                "type": "string",
                "example": "6728ea1b2c3d4e5f6a7b8c33"
              },
              "shopId": {
                "type": "string",
                "example": "6720ea1b2c3d4e5f6a7b8c99"
              },
              "supplierId": {
                "type": "string",
                "nullable": true,
                "example": "6725ea1b2c3d4e5f6a7b8c01"
              },
              "supplierName": {
                "type": "string",
                "description": "Cached supplier name. Omitted after the purchase is updated to have no supplier.",
                "example": "Kerala Mobile Distributors Pvt Ltd"
              },
              "invoiceNumber": {
                "type": "string",
                "example": "INV-2026-8812"
              },
              "purchaseDate": {
                "type": "string",
                "format": "date-time",
                "example": "2026-11-20T10:00:00.000Z"
              },
              "taxMode": {
                "type": "string",
                "enum": [
                  "exclusive",
                  "inclusive"
                ],
                "example": "exclusive"
              },
              "status": {
                "type": "string",
                "enum": [
                  "draft",
                  "confirmed",
                  "partially_received",
                  "received",
                  "cancelled"
                ],
                "example": "draft"
              },
              "items": {
                "type": "array",
                "items": {
                  "$ref": "#/components/schemas/PurchaseItemResponse"
                }
              },
              "payment": {
                "$ref": "#/components/schemas/PurchasePaymentResponse"
              },
              "attachments": {
                "type": "array",
                "items": {
                  "$ref": "#/components/schemas/AttachmentItemResponse"
                }
              },
              "subtotalPaise": {
                "type": "integer",
                "example": 110000000
              },
              "totalDiscountPaise": {
                "type": "integer",
                "example": 1000000
              },
              "totalTaxPaise": {
                "type": "integer",
                "example": 19620000
              },
              "grandTotalPaise": {
                "type": "integer",
                "example": 128620000
              },
              "notes": {
                "type": "string",
                "example": "Pre-order consignment for Onam festival sale"
              },
              "createdBy": {
                "type": "string",
                "example": "6721ea1b2c3d4e5f6a7b8c90"
              },
              "updatedBy": {
                "type": "string",
                "example": "6721ea1b2c3d4e5f6a7b8c90"
              },
              "createdAt": {
                "type": "string",
                "format": "date-time",
                "example": "2026-11-20T10:00:00.000Z"
              },
              "updatedAt": {
                "type": "string",
                "format": "date-time",
                "example": "2026-11-20T10:00:00.000Z"
              }
            }
          },
          "message": {
            "type": "string",
            "example": "Purchase created successfully"
          }
        }
      },
      "PurchaseListResponse": {
        "type": "object",
        "properties": {
          "success": {
            "type": "boolean",
            "example": true
          },
          "data": {
            "type": "object",
            "properties": {
              "purchases": {
                "type": "array",
                "items": {
                  "$ref": "#/components/schemas/PurchaseResponse/properties/data"
                }
              },
              "total": {
                "type": "integer",
                "example": 25
              },
              "page": {
                "type": "integer",
                "example": 1
              },
              "limit": {
                "type": "integer",
                "example": 50
              },
              "totalPages": {
                "type": "integer",
                "example": 1
              }
            }
          }
        }
      },
      "PayPurchaseInput": {
        "type": "object",
        "required": [
          "method"
        ],
        "properties": {
          "method": {
            "type": "string",
            "enum": [
              "cash",
              "upi",
              "bank_transfer",
              "other"
            ],
            "example": "bank_transfer"
          },
          "paymentDate": {
            "type": "string",
            "format": "date-time",
            "example": "2026-11-20T12:00:00.000Z"
          },
          "paymentReference": {
            "type": "string",
            "maxLength": 200,
            "example": "NEFT-HDFC-9921448"
          }
        }
      },
      "ReceivePurchaseItemInput": {
        "type": "object",
        "required": [
          "purchaseItemId",
          "quantity"
        ],
        "properties": {
          "purchaseItemId": {
            "type": "string",
            "pattern": "^[0-9a-fA-F]{24}$",
            "description": "24-character Purchase Line Item ID from purchase.items",
            "example": "6726ea1b2c3d4e5f6a7b8c11"
          },
          "quantity": {
            "type": "integer",
            "minimum": 1,
            "maximum": 1000000,
            "description": "Quantity to receive in this batch (positive integer). Total received cannot exceed orderedQuantity.",
            "example": 5
          }
        }
      },
      "ReceivePurchaseInput": {
        "type": "object",
        "required": [
          "idempotencyKey",
          "items"
        ],
        "properties": {
          "idempotencyKey": {
            "type": "string",
            "format": "uuid",
            "description": "Unique UUID v4 to guarantee exactly-once stock receiving semantics. Retrying with identical key and items safely replays the receipt without duplicating inventory increments.",
            "example": "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11"
          },
          "items": {
            "type": "array",
            "minItems": 1,
            "items": {
              "$ref": "#/components/schemas/ReceivePurchaseItemInput"
            }
          },
          "notes": {
            "type": "string",
            "maxLength": 500,
            "example": "First consignment delivered in good condition"
          }
        }
      },
      "ReceiptItemResponse": {
        "type": "object",
        "properties": {
          "purchaseItemId": {
            "type": "string",
            "example": "6726ea1b2c3d4e5f6a7b8c11"
          },
          "productId": {
            "type": "string",
            "example": "6722ea1b2c3d4e5f6a7b8c00"
          },
          "variantId": {
            "type": "string",
            "nullable": true,
            "example": "6722ea1b2c3d4e5f6a7b8c01"
          },
          "productName": {
            "type": "string",
            "example": "iPhone 15 Pro"
          },
          "variantName": {
            "type": "string",
            "example": "Natural Titanium 256GB"
          },
          "sku": {
            "type": "string",
            "example": "IPHONE15P-V1"
          },
          "quantity": {
            "type": "integer",
            "example": 5
          }
        }
      },
      "ReceiptResponse": {
        "type": "object",
        "properties": {
          "success": {
            "type": "boolean",
            "example": true
          },
          "data": {
            "type": "object",
            "properties": {
              "_id": {
                "type": "string",
                "example": "6729ea1b2c3d4e5f6a7b8c44"
              },
              "shopId": {
                "type": "string",
                "example": "6720ea1b2c3d4e5f6a7b8c99"
              },
              "purchaseId": {
                "type": "string",
                "example": "6728ea1b2c3d4e5f6a7b8c33"
              },
              "idempotencyKey": {
                "type": "string",
                "format": "uuid",
                "example": "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11"
              },
              "items": {
                "type": "array",
                "items": {
                  "$ref": "#/components/schemas/ReceiptItemResponse"
                }
              },
              "notes": {
                "type": "string",
                "example": "First consignment delivered in good condition"
              },
              "receivedBy": {
                "type": "string",
                "example": "6721ea1b2c3d4e5f6a7b8c90"
              },
              "receivedAt": {
                "type": "string",
                "format": "date-time",
                "example": "2026-11-20T14:30:00.000Z"
              },
              "createdAt": {
                "type": "string",
                "format": "date-time"
              },
              "updatedAt": {
                "type": "string",
                "format": "date-time"
              }
            }
          },
          "message": {
            "type": "string",
            "example": "Stock received successfully"
          }
        }
      },
      "ReceiptListResponse": {
        "type": "object",
        "properties": {
          "success": {
            "type": "boolean",
            "example": true
          },
          "data": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/ReceiptResponse/properties/data"
            }
          }
        }
      },
      "AttachmentUploadResponse": {
        "type": "object",
        "properties": {
          "success": {
            "type": "boolean",
            "example": true
          },
          "data": {
            "$ref": "#/components/schemas/AttachmentItemResponse"
          },
          "message": {
            "type": "string",
            "example": "Attachment uploaded successfully"
          }
        }
      },
      "AttachmentListResponse": {
        "type": "object",
        "properties": {
          "success": {
            "type": "boolean",
            "example": true
          },
          "data": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/AttachmentItemResponse"
            }
          }
        }
      },
      "AttachmentDownloadResponse": {
        "type": "object",
        "properties": {
          "success": {
            "type": "boolean",
            "example": true
          },
          "data": {
            "type": "object",
            "properties": {
              "downloadUrl": {
                "type": "string",
                "format": "uri",
                "description": "Presigned GET URL with 60-second expiration. Directs client directly to Cloudflare R2 private bucket.",
                "example": "https://smartdukaan-dev.r2.cloudflarestorage.com/shops/6720ea1b2c3d4e5f6a7b8c99/purchases/6728ea1b2c3d4e5f6a7b8c33/attachments/uuid.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Expires=60"
              },
              "expiresInSeconds": {
                "type": "integer",
                "example": 60
              },
              "originalName": {
                "type": "string",
                "example": "tax_invoice_2026_001.pdf"
              },
              "contentType": {
                "type": "string",
                "example": "application/pdf"
              },
              "sizeBytes": {
                "type": "integer",
                "example": 245800
              }
            }
          }
        }
      },
      "AttachmentDeleteResponse": {
        "type": "object",
        "properties": {
          "success": {
            "type": "boolean",
            "example": true
          },
          "data": {
            "type": "object",
            "properties": {
              "success": {
                "type": "boolean",
                "example": true
              },
              "attachmentId": {
                "type": "string",
                "example": "6727ea1b2c3d4e5f6a7b8c22"
              }
            }
          },
          "message": {
            "type": "string",
            "example": "Attachment deleted successfully"
          }
        }
      }
    }
  }
};
