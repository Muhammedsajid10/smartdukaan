# SmartDukaan API Backend

Production-ready, multi-tenant backend for **SmartDukaan** (Mobile Shop Management SaaS platform in Kerala, India).

Built with **Express.js**, **TypeScript**, **MongoDB / Mongoose**, and **JWT**.

---

## Architecture Overview

SmartDukaan is built from the ground up to support multiple independent mobile retail shops (tenants):

```text
backend/api/
├── src/
│   ├── config/
│   │   ├── database.ts          # MongoDB connection with sanitization
│   │   └── permissions.ts       # RBAC matrix for 5 roles
│   ├── controllers/
│   │   ├── auth.controller.ts   # Registration, Login, Refresh, Logout, Me
│   │   ├── health.controller.ts # Live system & DB status
│   │   └── shop.controller.ts   # Shop and employee management
│   ├── middleware/
│   │   ├── auth.middleware.ts      # Access token verification
│   │   ├── authorize.middleware.ts # Role & permission authorization
│   │   ├── tenant.middleware.ts    # Shop boundary & active membership check
│   │   ├── validate.middleware.ts  # Generic Zod validation
│   │   ├── error.middleware.ts     # Centralized error & 404 handlers
│   │   └── logger.middleware.ts    # Colorized request timing logger
│   ├── models/
│   │   ├── user.model.ts            # User profile (password excluded by default)
│   │   ├── shop.model.ts            # Shop / Store entity (INR, Asia/Kolkata)
│   │   ├── shop-membership.model.ts # Compound index {userId, shopId} + Role
│   │   └── session.model.ts         # Hashed refresh tokens with TTL
│   ├── routes/
│   │   ├── index.ts             # Root /api/v1 router
│   │   ├── auth.routes.ts       # Rate-limited auth routes
│   │   ├── health.routes.ts     # System health
│   │   └── shop.routes.ts       # Tenant-scoped shop endpoints
│   ├── services/
│   │   ├── auth.service.ts      # Authentication business logic & transactions
│   │   └── shop.service.ts      # Shop & member business logic
│   ├── types/
│   │   ├── api.ts               # Standard ApiResponse envelope
│   │   └── express.d.ts         # Express Request augmentation (req.user, req.shop, etc.)
│   ├── validators/
│   │   ├── auth.validator.ts    # Zod schemas for auth
│   │   └── shop.validator.ts    # Zod schemas for shops & members
│   └── server.ts                # App initialization & boot sequence
├── dist/                        # Compiled JavaScript output
├── POSTMAN.md                   # Complete API reference & payloads
├── .env.example                 # Safe environment variables template
├── tsconfig.json                # TypeScript configuration
└── package.json
```

---

## Role-Based Access Control (RBAC)

SmartDukaan enforces 5 predefined roles per shop:

| Permission | Owner | Admin | Manager | Cashier | Staff |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `shop:view` | ✅ | ✅ | ✅ | ✅ | ✅ |
| `shop:settings:update` | ✅ | ❌ | ❌ | ❌ | ❌ |
| `members:view` | ✅ | ✅ | ✅ | ❌ | ❌ |
| `members:add` | ✅ | ✅ | ❌ | ❌ | ❌ |
| `members:update` | ✅ | ✅ | ❌ | ❌ | ❌ |
| `members:remove` | ✅ | ✅ | ❌ | ❌ | ❌ |
| `pos:create` | ✅ | ✅ | ✅ | ✅ | ❌ |
| `inventory:view` | ✅ | ✅ | ✅ | ✅ | ✅ |
| `inventory:update` | ✅ | ✅ | ✅ | ❌ | ❌ |
| `reports:view` | ✅ | ✅ | ✅ | ❌ | ❌ |
| `expenses:create` | ✅ | ✅ | ✅ | ❌ | ❌ |
| `expenses:view` | ✅ | ✅ | ✅ | ✅ | ❌ |

---

## Tenant Isolation & Security

1. **Authentication First:** Access tokens are verified using `authenticate` middleware.
2. **Tenant Verification:** `requireShopAccess` extracts `shopId` from the route parameter, verifies the shop exists and is active, and verifies that the authenticated user possesses an **active membership** in that shop.
3. **Permission Enforcement:** `authorize('<permission>')` ensures the user's role in that specific shop permits the requested action.
4. **Data Scoping:** Every future domain resource (e.g. products, sales, customers) requires a `shopId` attribute and queries must be filtered by `req.shop._id`.

---

## Environment Configuration

Create a `.env` file in `backend/api/` (refer to `.env.example`):

```ini
PORT=5000
NODE_ENV=development
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net/?retryWrites=true&w=majority&appName=SmartDukaan
FRONTEND_URL=http://localhost:5173

# JWT Configuration
JWT_ACCESS_SECRET=your-secure-access-token-secret-min-32-chars
JWT_REFRESH_SECRET=your-secure-refresh-token-secret-min-32-chars
JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=7d

# Limits
MAX_SHOPS_PER_USER=3
```

---

## Development & Build Commands

```bash
# Navigate to backend API directory
cd backend/api

# Run development server with live reload
npm run dev

# Compile TypeScript to JavaScript (dist/)
npm run build

# Start compiled production server
npm start

# Run automated tests
npm test
```

---

## Testing with Postman

See [`POSTMAN.md`](./POSTMAN.md) for full request/response payloads, headers, and a step-by-step test workflow.
