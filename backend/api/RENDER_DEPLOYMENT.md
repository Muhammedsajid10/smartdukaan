# SmartDukaan API — Render Staging Deployment Guide

This guide walks through deploying the SmartDukaan API backend (`backend/api`) to **Render** (as a Web Service) in a monorepo structure.

---

## 1. Architecture & Deployment Overview

```text
               ┌────────────────────────────────────────────────────────┐
               │                  Render Web Service                    │
               │   Node.js 20+ Runtime / Express REST API               │
               │   Root Directory: backend/api                          │
               │   Health Check: /api/v1/health                         │
               │   Swagger Docs: /api-docs                              │
               └───────────▲───────────────────────────────┬────────────┘
                           │                               │
            CORS / Credentials (sd_refresh cookie)         │ Mongoose
            Bearer JWT Access Token                        │ Connection
                           │                               │
        ┌──────────────────┴─────────────┐    ┌────────────▼──────────────┐
        │       Frontend (apps/web)      │    │    MongoDB Atlas Cluster  │
        │  Vercel / Netlify / Render     │    │  (Network Access Whitelist│
        │  https://app.smartdukaan.com   │    │   Render Outbound / 0.0.0.0)
        └────────────────────────────────┘    └───────────────────────────┘
```

---

## 2. Prerequisites

1. **MongoDB Atlas Database**:
   - Create a dedicated staging/production database (e.g. `smartdukaan-staging`).
   - Ensure Network Access allows traffic from Render:
     - Render does not have static outbound IPs on free/starter plans.
     - Add `0.0.0.0/0` (allow access from anywhere) in MongoDB Atlas Network Access with strong credentials.
   - Database user must have `readWrite` privileges.
2. **GitHub / GitLab Repository Connected to Render**:
   - Access to `smartdukaan-git`.
   - Deploy from `feature/auth-shop-management` (for staging) or `main` (for production).

---

## 3. Step-by-Step Render Web Service Setup

### Step 1: Create a New Web Service
1. Log in to [Render Dashboard](https://dashboard.render.com/).
2. Click **New +** > **Web Service**.
3. Select your repository: `smartdukaan-git`.

### Step 2: Configure Service Details

| Setting | Value | Explanation |
| :--- | :--- | :--- |
| **Name** | `smartdukaan-api-staging` | Service name in Render |
| **Region** | `Singapore (ap-southeast-1)` or `Frankfurt` | Choose the region closest to Kerala / users |
| **Branch** | `feature/auth-shop-management` (staging) or `main` | Branch to auto-deploy |
| **Root Directory** | `backend/api` | **CRITICAL for Monorepo**: Tells Render to run commands inside `backend/api` |
| **Runtime** | `Node` | Node.js environment |
| **Build Command** | `npm install && npm run build` | Installs dependencies and executes TypeScript compiler (`tsc`) |
| **Start Command** | `node dist/server.js` | Runs compiled JavaScript server directly |
| **Plan** | Free / Starter ($7/mo) | Free spins down after 15m inactivity; Starter stays online |

> [!IMPORTANT]
> If you omit **Root Directory: `backend/api`**, Render will try to build from the repository root and fail.

---

## 4. Environment Variables Configuration

In Render Dashboard, go to **Environment** tab and add the following keys:

| Environment Variable | Recommended Staging Value | Description |
| :--- | :--- | :--- |
| `NODE_ENV` | `production` | Enables production optimizations, secure cookies, and disables stack traces |
| `PORT` | *(Leave empty)* | Render automatically injects `PORT`. The server code reads `process.env.PORT` |
| `MONGODB_URI` | `mongodb+srv://<user>:<password>@cluster0.mongodb.net/smartdukaan-staging?retryWrites=true&w=majority` | Dedicated MongoDB Atlas staging connection string |
| `FRONTEND_URL` | `https://smartdukaan-web.vercel.app` | Allowed CORS origin (must match frontend exact origin, no trailing slash) |
| `JWT_ACCESS_SECRET` | *(64-char random hex)* | Secret used to sign short-lived access tokens (15m) |
| `JWT_REFRESH_SECRET` | *(64-char random hex distinct from access)* | Secret used to sign long-lived refresh tokens (7d) |
| `JWT_ACCESS_EXPIRES_IN` | `15m` | Lifetime of access token |
| `JWT_REFRESH_EXPIRES_IN` | `7d` | Lifetime of refresh token |
| `MAX_SHOPS_PER_USER` | `3` | Maximum shops a single user can create |

### Generating Secure Secrets
Generate cryptographically strong secrets in terminal:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```
Run this twice: once for `JWT_ACCESS_SECRET` and once for `JWT_REFRESH_SECRET`.

---

## 5. Health Check Configuration

Render supports zero-downtime deploys by verifying a health check URL before switching traffic:

1. In Render Dashboard, go to **Settings** > **Health Check Path**.
2. Enter: `/api/v1/health`
3. Click **Save Changes**.

Render will poll `GET /api/v1/health` and verify HTTP `200` response before completing the deployment.

---

## 6. Critical Cross-Origin Cookie & CORS Setup

SmartDukaan uses `HttpOnly` cookies (`sd_refresh`) for refresh tokens. When the frontend and backend are hosted on different domains in staging, browser cookie policies apply:

### Scenario A: Different Domains (Default Staging Setup)
- Frontend: `https://smartdukaan.vercel.app`
- Backend: `https://smartdukaan-api.onrender.com`

**Requirements:**
1. **CORS with Credentials**: The backend already configures `cors({ origin: process.env.FRONTEND_URL, credentials: true })`.
2. **Cookie Attributes in Production (`NODE_ENV=production`)**:
   - `secure: true` (mandatory for HTTPS)
   - `sameSite: 'none'` (cross-site requests between vercel.app and onrender.com require `none` to send cookies)
   - `httpOnly: true` (prevents JavaScript/XSS access)
3. **Frontend Axios Setup**: Must include `withCredentials: true` on all requests.

### Scenario B: Custom Subdomains (Production Recommended)
- Frontend: `https://app.smartdukaan.com`
- Backend: `https://api.smartdukaan.com`

When sharing the parent domain (`.smartdukaan.com`):
- `sameSite: 'lax'` or `'strict'` can be used if `domain: '.smartdukaan.com'` is configured on the cookie.
- Provides highest browser privacy compatibility and resistance to third-party cookie blocking.

---

## 7. Render Build & Verification Commands

To verify the build locally before deploying to Render:

```bash
# Navigate to backend api
cd backend/api

# 1. Clean install
npm ci

# 2. Compile TypeScript
npm run build

# 3. Check dist output
ls dist/server.js

# 4. Run test suite against test database
npm test
```

---

## 8. Post-Deployment Verification Checklist

Once Render reports **Service is live**:

1. **Verify Health Check:**
   ```bash
   curl -i https://smartdukaan-api-staging.onrender.com/api/v1/health
   ```
   **Expected Response (HTTP 200):**
   ```json
   {
     "success": true,
     "message": "SmartDukaan API is running",
     "timestamp": "2026-10-30T...",
     "uptime": 12.34
   }
   ```

2. **Verify Interactive Swagger UI:**
   Open in browser:
   `https://smartdukaan-api-staging.onrender.com/api-docs`
   Confirm that all 14 endpoints and schemas are rendered cleanly.

3. **Verify OpenAPI Raw JSON:**
   ```bash
   curl -s https://smartdukaan-api-staging.onrender.com/api-docs.json | head -n 20
   ```

4. **Verify User Registration & Tenant Shop Initialization:**
   ```bash
   curl -i -X POST https://smartdukaan-api-staging.onrender.com/api/v1/auth/register \
     -H "Content-Type: application/json" \
     -d '{"name":"Deployment Test","email":"staging-test@smartdukaan.local","password":"SecurePassword123!","shopName":"Staging Mart"}'
   ```
   Verify HTTP 201 response and `Set-Cookie: sd_refresh=...; HttpOnly; Secure` in headers.

---

## 9. Render Free Tier Caveats & Monitoring

- **Spin-down Behavior:** The Render free plan spins down services after 15 minutes of inactivity. When a new request arrives, it may take 30 to 50 seconds to boot (cold start). For active staging QA by Nishana, consider upgrading to Starter ($7/month) or using a free ping tool (like UptimeRobot) calling `/api/v1/health` every 10 minutes.
- **Log Streaming:** Real-time application logs can be monitored under the **Logs** tab in Render Dashboard.
- **Rollback:** Render preserves past successful deploys. If a deployment fails, use the **Rollback** button in the **Deploys** tab.
