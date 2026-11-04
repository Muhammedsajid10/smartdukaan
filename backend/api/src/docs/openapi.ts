export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'SmartDukaan API',
    version: '1.0.0',
    description: `
# SmartDukaan API Documentation (Phase 1 & Phase 2)

SmartDukaan is a multi-tenant mobile retail shop management and POS SaaS application tailored for mobile shops in Kerala, India.

## Authentication Overview
- **Access Tokens:** Short-lived JWTs (15 minutes). Sent in the \`Authorization\` header as \`Bearer <token>\`.
- **Refresh Tokens:** Long-lived (7 days). Distributed automatically via \`HttpOnly\`, \`SameSite=strict\`, secure cookies named \`sd_refresh\`.
- **Token Rotation:** Every \`POST /api/v1/auth/refresh\` consumes the old refresh token and issues a new one.
- **Replay Detection:** If an old refresh token is reused, all active sessions for that user are immediately invalidated.

## Multi-Tenant Architecture
- Every user belongs to one or more shops via a **ShopMembership**.
- Accessing any shop-scoped route (\`/api/v1/shops/:shopId/*\`) requires:
  1. Valid Bearer JWT.
  2. Active membership in the target \`shopId\` (enforced by \`requireShopAccess\`).
  3. Requisite role permissions (enforced by \`authorize(permission)\`).

## Role Hierarchy
1. **owner** — Full operational, administrative, and ownership permissions. Can update store settings, assign owners, and manage members.
2. **admin** — Operational management and employee administration (cannot demote/remove owners or update critical shop settings).
3. **manager** — Day-to-day shop management, view members, manage POS, inventory, reports, and expenses.
4. **cashier** — POS billing, view inventory, record expenses.
5. **staff** — View inventory and basic operational data.
    `,
    contact: {
      name: 'SmartDukaan Engineering Team',
      email: 'dev@smartdukaan.com',
    },
  },
  servers: [
    {
      url: 'http://localhost:5000/api/v1',
      description: 'Local Development Server',
    },
    {
      url: 'https://smartdukaan-b8fp.onrender.com/api/v1',
      description: 'Staging / Production Server (Render)',
    },
  ],
  tags: [
    { name: 'Health', description: 'System health and database connectivity' },
    { name: 'Authentication', description: 'User registration, login, token refresh, and session lifecycle' },
    { name: 'Shop Management', description: 'Multi-tenant store creation, configuration, and tenant-scoped details' },
    { name: 'Member Management', description: 'Shop employee memberships, role assignments, and permissions' },
  ],
  paths: {
    '/health': {
      get: {
        tags: ['Health'],
        summary: 'System & Database Health Check',
        description: 'Returns real-time server status, environment, timestamp, and Mongoose connection state.',
        responses: {
          '200': {
            description: 'API is running and database state is reported.',
            content: {
              'application/json': {
                schema: {
                  $ref: '#/components/schemas/HealthResponse',
                },
              },
            },
          },
        },
      },
    },
    '/auth/register': {
      post: {
        tags: ['Authentication'],
        summary: 'Register User & Initial Store',
        description: `
Creates a new User account, generates an initial Shop with unique slug, and assigns the user as **owner** atomically via a MongoDB transaction.
Also generates a session, sets the \`sd_refresh\` HttpOnly cookie, and returns the access token.

*Rate-limited: 20 requests per 15 minutes.*
        `,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                $ref: '#/components/schemas/RegisterRequest',
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'User, store, and owner membership successfully created.',
            headers: {
              'Set-Cookie': {
                description: 'HttpOnly refresh token cookie: \`sd_refresh=<token>; Path=/api/v1/auth; HttpOnly; SameSite=Strict; Max-Age=604800\`',
                schema: { type: 'string' },
              },
            },
            content: {
              'application/json': {
                schema: {
                  $ref: '#/components/schemas/AuthResponse',
                },
              },
            },
          },
          '400': {
            description: 'Validation failed (malformed email, password < 8 chars, missing fields).',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '409': {
            description: 'Duplicate email: an account with this email address already exists.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '429': {
            description: 'Too many requests, rate limit exceeded.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Authentication'],
        summary: 'User Login',
        description: `
Authenticates user credentials using constant-time bcrypt comparison. Returns user profile, active accessible stores, and access token. Sets \`sd_refresh\` HttpOnly cookie.

*Rate-limited: 20 requests per 15 minutes.*
        `,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                $ref: '#/components/schemas/LoginRequest',
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Successfully authenticated.',
            headers: {
              'Set-Cookie': {
                description: 'HttpOnly refresh token cookie: \`sd_refresh=<token>; Path=/api/v1/auth; HttpOnly; SameSite=Strict\`',
                schema: { type: 'string' },
              },
            },
            content: {
              'application/json': {
                schema: {
                  $ref: '#/components/schemas/LoginResponse',
                },
              },
            },
          },
          '400': {
            description: 'Validation failed.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '401': {
            description: 'Invalid email or password.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '429': {
            description: 'Too many requests.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/auth/refresh': {
      post: {
        tags: ['Authentication'],
        summary: 'Refresh Access Token (Token Rotation)',
        description: `
Exchanges a valid refresh token for a newly minted access token and rotated refresh token.
Token can be passed via the \`sd_refresh\` cookie (standard web flow) or via JSON body \`{ "refreshToken": "..." }\` (non-browser client fallback).
If an already-revoked refresh token is re-submitted, automatic replay protection invalidates all active sessions for that user.
        `,
        requestBody: {
          required: false,
          content: {
            'application/json': {
              schema: {
                $ref: '#/components/schemas/RefreshRequest',
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Token successfully rotated.',
            headers: {
              'Set-Cookie': {
                description: 'New rotated refresh token cookie',
                schema: { type: 'string' },
              },
            },
            content: {
              'application/json': {
                schema: {
                  $ref: '#/components/schemas/TokenResponse',
                },
              },
            },
          },
          '401': {
            description: 'Invalid, expired, missing, or reused refresh token.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/auth/logout': {
      post: {
        tags: ['Authentication'],
        summary: 'Logout & Session Revocation',
        description: `
Invalidates the current session in the database and clears the \`sd_refresh\` cookie.
        `,
        requestBody: {
          required: false,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  refreshToken: { type: 'string', description: 'Optional if cookie is present' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Successfully logged out.',
            headers: {
              'Set-Cookie': {
                description: 'Clears \`sd_refresh\` cookie',
                schema: { type: 'string' },
              },
            },
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    message: { type: 'string', example: 'Logged out successfully' },
                    data: { type: 'null', example: null },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/auth/me': {
      get: {
        tags: ['Authentication'],
        summary: 'Get Current Authenticated Profile & Stores',
        description: 'Returns the currently authenticated user profile and all active stores they hold membership in.',
        security: [{ BearerAuth: [] }],
        responses: {
          '200': {
            description: 'Authenticated user profile and active memberships.',
            content: {
              'application/json': {
                schema: {
                  $ref: '#/components/schemas/MeResponse',
                },
              },
            },
          },
          '401': {
            description: 'Unauthenticated or expired token.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/shops': {
      get: {
        tags: ['Shop Management'],
        summary: 'List Accessible Stores',
        description: 'Returns all shops where the authenticated user has an active membership.',
        security: [{ BearerAuth: [] }],
        responses: {
          '200': {
            description: 'List of accessible shops with assigned roles.',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    data: {
                      type: 'array',
                      items: {
                        $ref: '#/components/schemas/UserShopItem',
                      },
                    },
                  },
                },
              },
            },
          },
          '401': {
            description: 'Unauthenticated.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
        },
      },
      post: {
        tags: ['Shop Management'],
        summary: 'Create Additional Store',
        description: `
Creates an additional shop under the authenticated user. Automatically generates a unique slug and assigns the user as **owner**.
Enforces the maximum store limit (\`MAX_SHOPS_PER_USER\`, default 3).
        `,
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                $ref: '#/components/schemas/CreateShopRequest',
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Shop created successfully.',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    message: { type: 'string', example: 'Shop created successfully' },
                    data: { $ref: '#/components/schemas/Shop' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Validation failed.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '401': {
            description: 'Unauthenticated.',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '403': {
            description: 'Shop limit exceeded (user already owns maximum allowed stores).',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/shops/{shopId}': {
      get: {
        tags: ['Shop Management'],
        summary: 'Get Store Details',
        description: `
Returns store metadata.
*Permission required:* \`shop:view\` (all roles).
*Tenant check:* Caller must be an active member of this shop.
        `,
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'shopId',
            in: 'path',
            required: true,
            description: '24-character hexadecimal MongoDB ObjectId of the shop',
            schema: { type: 'string', pattern: '^[0-9a-fA-F]{24}$' },
          },
        ],
        responses: {
          '200': {
            description: 'Shop details.',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    data: { $ref: '#/components/schemas/Shop' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Invalid shop identifier format.',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
            },
          },
          '401': {
            description: 'Unauthenticated.',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
            },
          },
          '403': {
            description: 'Access denied (caller is not a member of this shop).',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
            },
          },
          '404': {
            description: 'Shop not found or inactive.',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
            },
          },
        },
      },
      patch: {
        tags: ['Shop Management'],
        summary: 'Update Store Settings',
        description: `
Updates shop profile settings.
*Permission required:* \`shop:settings:update\` (owner only).
*Tenant check:* Caller must be an active member of this shop.
        `,
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'shopId',
            in: 'path',
            required: true,
            schema: { type: 'string', pattern: '^[0-9a-fA-F]{24}$' },
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                $ref: '#/components/schemas/UpdateShopRequest',
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Shop updated successfully.',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    message: { type: 'string', example: 'Shop updated successfully' },
                    data: { $ref: '#/components/schemas/Shop' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Validation failed.',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
            },
          },
          '403': {
            description: 'Permission denied: only an owner can update store settings.',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
            },
          },
          '404': {
            description: 'Shop not found.',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
            },
          },
        },
      },
    },
    '/shops/{shopId}/members': {
      get: {
        tags: ['Member Management'],
        summary: 'List Store Members',
        description: `
Lists all employees and their roles in the shop.
*Permission required:* \`members:view\` (owner, admin, manager).
*Tenant check:* Caller must be an active member of this shop.
        `,
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'shopId',
            in: 'path',
            required: true,
            schema: { type: 'string', pattern: '^[0-9a-fA-F]{24}$' },
          },
        ],
        responses: {
          '200': {
            description: 'List of shop members.',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    data: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/MemberItem' },
                    },
                  },
                },
              },
            },
          },
          '403': {
            description: 'Permission denied (cashier, staff cannot view member list).',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
            },
          },
        },
      },
      post: {
        tags: ['Member Management'],
        summary: 'Add / Enroll Member',
        description: `
Enrolls an existing registered user into the shop with an assigned role.
*Permission required:* \`members:add\` (owner, admin).
*Privilege Escalation Rule:* Only an \`owner\` can assign the \`owner\` role. Admins attempting to assign owner role receive \`403 Forbidden\`.
        `,
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'shopId',
            in: 'path',
            required: true,
            schema: { type: 'string', pattern: '^[0-9a-fA-F]{24}$' },
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                $ref: '#/components/schemas/AddMemberRequest',
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Member added successfully.',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    message: { type: 'string', example: 'Member added successfully' },
                    data: { $ref: '#/components/schemas/ShopMembership' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Validation failed.',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
            },
          },
          '403': {
            description: 'Forbidden: caller lacks \`members:add\` or non-owner tried to assign owner role.',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
            },
          },
          '404': {
            description: 'User with requested email not found (ask them to register first).',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
            },
          },
          '409': {
            description: 'User is already an active member of this shop.',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
            },
          },
        },
      },
    },
    '/shops/{shopId}/members/{memberId}': {
      patch: {
        tags: ['Member Management'],
        summary: 'Update Member Role or Status',
        description: `
Updates an employee's role or status (active/suspended).
*Permission required:* \`members:update\` (owner, admin).
*Defensive Rules:*
- Users cannot modify their own membership.
- Only an owner can modify another owner.
- Only an owner can promote a user to owner.
- Cannot demote the last active owner.
        `,
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'shopId',
            in: 'path',
            required: true,
            schema: { type: 'string', pattern: '^[0-9a-fA-F]{24}$' },
          },
          {
            name: 'memberId',
            in: 'path',
            required: true,
            description: '24-character hexadecimal ObjectId of the ShopMembership',
            schema: { type: 'string', pattern: '^[0-9a-fA-F]{24}$' },
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                $ref: '#/components/schemas/UpdateMemberRequest',
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Member updated successfully.',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    message: { type: 'string', example: 'Member updated successfully' },
                    data: { $ref: '#/components/schemas/ShopMembership' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Cannot modify own membership, member not found, or cannot demote last active owner.',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
            },
          },
          '403': {
            description: 'Forbidden: only an owner can modify or promote to owner.',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
            },
          },
        },
      },
      delete: {
        tags: ['Member Management'],
        summary: 'Remove Member',
        description: `
Removes an employee from the shop (marks membership status as \`removed\`).
*Permission required:* \`members:remove\` (owner, admin).
*Defensive Rules:*
- Users cannot remove themselves from the shop.
- Only an owner can remove an owner.
- Cannot remove the last active owner of the shop.
        `,
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'shopId',
            in: 'path',
            required: true,
            schema: { type: 'string', pattern: '^[0-9a-fA-F]{24}$' },
          },
          {
            name: 'memberId',
            in: 'path',
            required: true,
            schema: { type: 'string', pattern: '^[0-9a-fA-F]{24}$' },
          },
        ],
        responses: {
          '200': {
            description: 'Member removed successfully.',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    message: { type: 'string', example: 'Member removed successfully' },
                    data: { type: 'null', example: null },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Cannot remove yourself, member not found, or cannot remove last active owner.',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
            },
          },
          '403': {
            description: 'Forbidden: only an owner can remove an owner.',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
            },
          },
        },
      },
    },
  },
  components: {
    securitySchemes: {
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Provide your JWT access token as \`Bearer <token>\`',
      },
      CookieAuth: {
        type: 'apiKey',
        in: 'cookie',
        name: 'sd_refresh',
        description: 'HttpOnly cookie containing the active session refresh token',
      },
    },
    schemas: {
      ErrorResponse: {
        type: 'object',
        required: ['success', 'error'],
        properties: {
          success: { type: 'boolean', example: false },
          error: { type: 'string', example: 'Invalid email or password' },
          message: { type: 'string', example: 'Detailed error info (development only)' },
        },
      },
      HealthResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          message: { type: 'string', example: 'SmartDukaan API is running' },
          data: {
            type: 'object',
            properties: {
              database: {
                type: 'string',
                enum: ['connected', 'disconnected', 'connecting', 'disconnecting', 'unknown'],
                example: 'connected',
              },
              environment: { type: 'string', example: 'development' },
              timestamp: { type: 'string', format: 'date-time', example: '2026-10-30T10:00:00.000Z' },
            },
          },
        },
      },
      User: {
        type: 'object',
        properties: {
          _id: { type: 'string', example: '6721ea1b2c3d4e5f6a7b8c90' },
          fullName: { type: 'string', example: 'Muhammed Sajid' },
          email: { type: 'string', format: 'email', example: 'sajid@smartdukaan.com' },
          phone: { type: 'string', example: '9876543210' },
          status: { type: 'string', enum: ['active', 'suspended'], example: 'active' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      Shop: {
        type: 'object',
        properties: {
          _id: { type: 'string', example: '6721ea1b2c3d4e5f6a7b8c91' },
          name: { type: 'string', example: 'Smart Mobiles Calicut' },
          slug: { type: 'string', example: 'smart-mobiles-calicut-a1b2c3' },
          phone: { type: 'string', example: '9847112233' },
          email: { type: 'string', format: 'email', example: 'calicut@smartdukaan.com' },
          address: { type: 'string', example: 'Mavoor Road, Kozhikode, Kerala 673004' },
          currency: { type: 'string', example: 'INR' },
          timezone: { type: 'string', example: 'Asia/Kolkata' },
          status: { type: 'string', enum: ['active', 'suspended', 'closed'], example: 'active' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      ShopMembership: {
        type: 'object',
        properties: {
          _id: { type: 'string', example: '6721ea1b2c3d4e5f6a7b8c92' },
          userId: { type: 'string', example: '6721ea1b2c3d4e5f6a7b8c90' },
          shopId: { type: 'string', example: '6721ea1b2c3d4e5f6a7b8c91' },
          role: {
            type: 'string',
            enum: ['owner', 'admin', 'manager', 'cashier', 'staff'],
            example: 'owner',
          },
          status: {
            type: 'string',
            enum: ['active', 'suspended', 'removed'],
            example: 'active',
          },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      UserShopItem: {
        type: 'object',
        properties: {
          shop: { $ref: '#/components/schemas/Shop' },
          role: {
            type: 'string',
            enum: ['owner', 'admin', 'manager', 'cashier', 'staff'],
            example: 'owner',
          },
          membershipId: { type: 'string', example: '6721ea1b2c3d4e5f6a7b8c92' },
        },
      },
      MemberItem: {
        type: 'object',
        properties: {
          _id: { type: 'string', example: '6721ea1b2c3d4e5f6a7b8c92' },
          shopId: { type: 'string', example: '6721ea1b2c3d4e5f6a7b8c91' },
          role: {
            type: 'string',
            enum: ['owner', 'admin', 'manager', 'cashier', 'staff'],
            example: 'cashier',
          },
          status: {
            type: 'string',
            enum: ['active', 'suspended', 'removed'],
            example: 'active',
          },
          userId: {
            type: 'object',
            properties: {
              _id: { type: 'string', example: '6721ea1b2c3d4e5f6a7b8c95' },
              fullName: { type: 'string', example: 'Nishana Employee' },
              email: { type: 'string', format: 'email', example: 'nishana@smartdukaan.com' },
              phone: { type: 'string', example: '9847000111' },
              status: { type: 'string', example: 'active' },
            },
          },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      RegisterRequest: {
        type: 'object',
        required: ['fullName', 'email', 'password', 'shopName'],
        properties: {
          fullName: { type: 'string', minLength: 2, maxLength: 100, example: 'Muhammed Sajid' },
          email: { type: 'string', format: 'email', example: 'sajid@smartdukaan.com' },
          phone: { type: 'string', example: '9876543210' },
          password: { type: 'string', minLength: 8, maxLength: 128, example: 'K3ralaMobile!2026' },
          shopName: { type: 'string', minLength: 2, maxLength: 100, example: 'Smart Mobiles Calicut' },
        },
      },
      LoginRequest: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email', example: 'sajid@smartdukaan.com' },
          password: { type: 'string', example: 'K3ralaMobile!2026' },
        },
      },
      RefreshRequest: {
        type: 'object',
        properties: {
          refreshToken: {
            type: 'string',
            description: 'Optional if browser supplies the \`sd_refresh\` cookie',
            example: 'a7c92b84...64-bytes-hex...',
          },
        },
      },
      CreateShopRequest: {
        type: 'object',
        required: ['name'],
        properties: {
          name: { type: 'string', minLength: 2, maxLength: 100, example: 'Smart Mobiles Kochi' },
          phone: { type: 'string', example: '9847223344' },
          email: { type: 'string', format: 'email', example: 'kochi@smartdukaan.com' },
          address: { type: 'string', example: 'MG Road, Kochi, Kerala 682016' },
          currency: { type: 'string', length: 3, default: 'INR', example: 'INR' },
          timezone: { type: 'string', default: 'Asia/Kolkata', example: 'Asia/Kolkata' },
        },
      },
      UpdateShopRequest: {
        type: 'object',
        properties: {
          name: { type: 'string', minLength: 2, maxLength: 100, example: 'Smart Mobiles Mega Store' },
          phone: { type: 'string', example: '9847111222' },
          email: { type: 'string', format: 'email', example: 'contact@smartdukaan.com' },
          address: { type: 'string', example: 'Mavoor Road, Kozhikode, Kerala' },
          currency: { type: 'string', length: 3, example: 'INR' },
          timezone: { type: 'string', example: 'Asia/Kolkata' },
        },
      },
      AddMemberRequest: {
        type: 'object',
        required: ['email', 'role'],
        properties: {
          email: { type: 'string', format: 'email', example: 'staff1@smartdukaan.com' },
          role: {
            type: 'string',
            enum: ['owner', 'admin', 'manager', 'cashier', 'staff'],
            example: 'cashier',
          },
        },
      },
      UpdateMemberRequest: {
        type: 'object',
        properties: {
          role: {
            type: 'string',
            enum: ['owner', 'admin', 'manager', 'cashier', 'staff'],
            example: 'manager',
          },
          status: {
            type: 'string',
            enum: ['active', 'suspended'],
            example: 'active',
          },
        },
      },
      AuthResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          message: { type: 'string', example: 'Registration successful' },
          data: {
            type: 'object',
            properties: {
              user: { $ref: '#/components/schemas/User' },
              shop: { $ref: '#/components/schemas/Shop' },
              accessToken: { type: 'string', example: 'eyJhbGciOiJIUzI1NiIsIn...' },
            },
          },
        },
      },
      LoginResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          data: {
            type: 'object',
            properties: {
              user: { $ref: '#/components/schemas/User' },
              shops: {
                type: 'array',
                items: { $ref: '#/components/schemas/UserShopItem' },
              },
              accessToken: { type: 'string', example: 'eyJhbGciOiJIUzI1NiIsIn...' },
            },
          },
        },
      },
      TokenResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          data: {
            type: 'object',
            properties: {
              accessToken: { type: 'string', example: 'eyJhbGciOiJIUzI1NiIsIn...' },
            },
          },
        },
      },
      MeResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          data: {
            type: 'object',
            properties: {
              user: { $ref: '#/components/schemas/User' },
              shops: {
                type: 'array',
                items: { $ref: '#/components/schemas/UserShopItem' },
              },
            },
          },
        },
      },
    },
  },
};
