# SmartDukaan â€” Frontend Integration & Handover Specification

**Target Audience:** Nishana (Lead Frontend Engineer) & Web Engineering Team
**Frontend Application:** `apps/web` (React + TypeScript + Vite)
**Backend API Service:** `backend/api` (Express + TypeScript + MongoDB Atlas)
**API Version:** `v1` (`http://localhost:5000/api/v1`)
**Interactive API Documentation (Swagger UI):** `http://localhost:5000/api-docs`
**OpenAPI Specification:** `backend/api/openapi.json` or `http://localhost:5000/api-docs.json`

---

## 1. Completed Backend Features

The backend has completed Phase 1 (Core Infrastructure) and Phase 2 (Authentication, Multi-Tenant Shop Management, and Role-Based Access Control). All endpoints are fully implemented, verified, and secured:

1. **Centralized Infrastructure & Security:**
   - CORS configured for authorized frontend origin with credential support.
   - Security headers enforced via Helmet (with Content Security Policy configured for development docs).
   - Standardized API response envelope for all successes and errors.
   - Comprehensive request validation via Joi.
   - Rate limiting on public and sensitive endpoints.

2. **Authentication & Session Lifecycle:**
   - Dual-token security architecture: short-lived access tokens (15 minutes) and long-lived refresh tokens (7 days).
   - Refresh tokens stored exclusively in `HttpOnly`, `SameSite=strict` (or `None` in cross-origin staging), `Secure` cookies (`sd_refresh`).
   - Atomic refresh token rotation with automated token replay detection (compromised tokens trigger revocation of all user sessions).
   - Password hashing via bcrypt with minimum 8 characters, requiring uppercase, lowercase, numbers, and special characters.

3. **Multi-Tenancy & Shop Scoping:**
   - Strict tenant isolation: every tenant resource is scoped under `/api/v1/shops/:shopId/*`.
   - New user registration automatically provisions the user's initial shop and assigns them as the `owner`.
   - Users can create and belong to multiple shops (configurable limit: `MAX_SHOPS_PER_USER=3`).
   - Shop context switching supported via active shop selection in API queries.

4. **Role-Based Access Control (RBAC):**
   - Five distinct roles: `owner`, `admin`, `manager`, `cashier`, `staff`.
   - Dynamic permission verification on every tenant request (`shop:view`, `shop:update`, `shop:delete`, `member:view`, `member:add`, `member:update`, `member:remove`, etc.).
   - Critical business invariants enforced: users cannot remove or demote themselves, and a shop can never be left without at least one active owner.

---

## 2. Frontend Developer Responsibilities

As the lead frontend engineer for `apps/web`, your core responsibilities for this integration are:

1. **API Client & Transport Architecture:**
   - Configure a centralized HTTP client pointed to the backend base URL (`/api/v1`).
   - Enable cross-origin credentials (`withCredentials: true` or `credentials: 'include'`) on every request to transmit authentication cookies.
   - Implement an automated response interceptor to intercept HTTP 401 errors, execute silent refresh token requests, queue concurrent calls, and retry original requests seamlessly.

2. **In-Memory State & Token Management:**
   - Hold the short-lived JWT access token in memory (within application state/context). **Never store the access token in `localStorage`, `sessionStorage`, or non-HttpOnly client cookies.**
   - Persist non-sensitive user preferences (e.g., active `shopId`) in local storage to maintain UI context across reloads.
   - Implement an application bootstrap routine that attempts a silent token refresh upon page load to restore active sessions without requiring re-login.

3. **Routing & Authentication Guards:**
   - Implement public route handling (landing, login, registration).
   - Implement authenticated route guards (redirecting unauthenticated users to `/login`).
   - Implement tenant-aware route wrappers ensuring a valid active shop is selected before loading protected shop views.

4. **Role-Driven User Interface:**
   - Render navigation links, action buttons, and management controls conditionally based on the user's role in the currently selected shop.
   - Gracefully handle HTTP 403 Forbidden responses with user-friendly permission notices.

5. **Form Validation & User Feedback:**
   - Mirror backend validation rules in client forms (email formats, password strength requirements, required fields) to provide immediate user feedback.
   - Consume standardized backend error responses (`errors` array) and map them directly to form fields or toast notifications.

---

## 3. Available API Endpoints & Swagger Reference

The interactive Swagger UI is available at `http://localhost:5000/api-docs` when running the backend locally. You can also import `backend/api/openapi.json` into Postman, Insomnia, or code-generation tools (e.g., Orval, OpenAPI Generator).

### Standard Response Envelope Format

All endpoints return JSON wrapped in a consistent envelope:

- **Success Envelope:**
  - `success`: `true` (boolean)
  - `message`: Human-readable confirmation (string)
  - `data`: Payload containing requested entity or list (object or array)

- **Error Envelope:**
  - `success`: `false` (boolean)
  - `message`: High-level error summary (string)
  - `errors`: Detailed field-level validation or domain issues (array of objects with `field` and `message`)

### Endpoint Directory

| Category | Method | Endpoint Path | Access Level | Description |
| :--- | :--- | :--- | :--- | :--- |
| **System** | `GET` | `/api/v1/health` | Public | Service health check, uptime, and system timestamp. |
| **Auth** | `POST` | `/api/v1/auth/register` | Public | Register new user and initialize first shop as owner. Sets `sd_refresh` cookie. |
| **Auth** | `POST` | `/api/v1/auth/login` | Public | Authenticate credentials. Returns access token; sets `sd_refresh` cookie. |
| **Auth** | `POST` | `/api/v1/auth/refresh` | Cookie (`sd_refresh`) | Rotates refresh token and returns a fresh access token. |
| **Auth** | `POST` | `/api/v1/auth/logout` | Cookie (`sd_refresh`) | Revokes active session and clears the `sd_refresh` cookie. |
| **Auth** | `GET` | `/api/v1/auth/me` | Bearer Token | Retrieves current user profile, active status, and shop memberships. |
| **Shops** | `GET` | `/api/v1/shops` | Bearer Token | Lists all shops where the authenticated user holds an active membership. |
| **Shops** | `POST` | `/api/v1/shops` | Bearer Token | Creates an additional shop (enforcing maximum shop limit per user). |
| **Shops** | `GET` | `/api/v1/shops/:shopId` | Active Member | Retrieves detailed shop metadata and operational settings. |
| **Shops** | `PATCH` | `/api/v1/shops/:shopId` | `owner`, `admin` | Updates shop metadata (name, address, phone, GSTIN, currency, timezone). |
| **Members** | `GET` | `/api/v1/shops/:shopId/members` | `member:view` | Lists all members associated with the shop and their active roles. |
| **Members** | `POST` | `/api/v1/shops/:shopId/members` | `member:add` | Adds an existing user by email to the shop with a specified role. |
| **Members** | `PATCH` | `/api/v1/shops/:shopId/members/:userId` | `member:update` | Updates a member's role (enforces self-modification & last-owner rules). |
| **Members** | `DELETE` | `/api/v1/shops/:shopId/members/:userId` | `member:remove` | Removes a member from the shop (enforces self-removal & last-owner rules). |

---

## 4. Stage-by-Stage Integration Tasks

Integration should be executed sequentially across five well-defined stages:

```text
â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”     â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”     â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”     â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
â”‚    Stage 1     â”‚     â”‚    Stage 2     â”‚     â”‚    Stage 3     â”‚     â”‚    Stage 4     â”‚
â”‚  Client Setup  â”‚ â”€â”€â–º â”‚ Authentication â”‚ â”€â”€â–º â”‚ Shop Context   â”‚ â”€â”€â–º â”‚  Members/RBAC  â”‚
â”‚  & Diagnostics â”‚     â”‚   & Session    â”‚     â”‚ & Multi-Tenant â”‚     â”‚   Management   â”‚
â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜     â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜     â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜     â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
```

### Stage 1: API Client, Environment Configuration & Health Diagnostics
- Configure frontend environment variables (`VITE_API_BASE_URL=http://localhost:5000/api/v1`).
- Set up the centralized HTTP client with credentials enabled and timeout policies.
- Establish standardized response unwrapping and global error dispatching.
- Implement an initial connectivity test against `GET /api/v1/health`.

### Stage 2: Authentication & Session Management
- Build the User Registration view (`POST /api/v1/auth/register`) capturing name, email, phone, password, and initial shop name.
- Build the Login view (`POST /api/v1/auth/login`) storing the returned access token in application memory.
- Implement silent session restoration: during initial app load, trigger `POST /api/v1/auth/refresh` to check for an existing `sd_refresh` cookie and fetch the user profile via `GET /api/v1/auth/me`.
- Implement automatic 401 handling with request queueing to prevent duplicate refresh calls when multiple requests fail simultaneously.
- Build the Logout trigger (`POST /api/v1/auth/logout`) which clears the client-side state and resets the user to the login screen.

### Stage 3: Multi-Tenant Shop Switching & Profile Management
- Retrieve user shops via `GET /api/v1/shops` upon successful authentication.
- Implement a global Shop Switcher component in the top navigation bar.
- Store the currently selected `activeShopId` in state and local storage.
- Build the "Create Additional Shop" modal (`POST /api/v1/shops`) with handling for the maximum shop limit (HTTP 400).
- Build the Shop Settings management view (`GET /api/v1/shops/:shopId` and `PATCH /api/v1/shops/:shopId`) visible to owners and admins.

### Stage 4: Role-Based Access Control & Team Management
- Build the Team/Members management page (`GET /api/v1/shops/:shopId/members`).
- Implement the "Add Team Member" modal (`POST /api/v1/shops/:shopId/members`) allowing email input and role selection (`admin`, `manager`, `cashier`, `staff`).
- Implement role change dropdown (`PATCH /api/v1/shops/:shopId/members/:userId`).
- Implement member removal with confirmation dialog (`DELETE /api/v1/shops/:shopId/members/:userId`).
- Implement UI-level role guards: disable or hide actions if the current user lacks the required permission in the active shop.

---

## 5. Expected Deliverables for Each Stage

| Stage | Expected Frontend Deliverables |
| :--- | :--- |
| **Stage 1: Client Setup** | - HTTP client configuration file with credentials enabled.<br>- Centralized API response and error types matching OpenAPI spec.<br>- Working health-check diagnostic verification in development. |
| **Stage 2: Authentication** | - Registration page with client-side validation.<br>- Login page with error messaging.<br>- Authentication context/store maintaining user profile and in-memory access token.<br>- HTTP 401 interceptor with silent refresh queue.<br>- Functional logout handling. |
| **Stage 3: Shop Management** | - Header shop selector showing all active memberships.<br>- Shop creation modal supporting name, address, phone, GSTIN.<br>- Shop settings view restricted to authorized roles.<br>- Local persistence of selected shop ID. |
| **Stage 4: Team & RBAC** | - Member list table displaying name, email, role, and joined date.<br>- Add member modal with role selection.<br>- Role edit action with proper restriction handling.<br>- Member removal workflow with confirmation.<br>- Permission-based UI element visibility. |

---

## 6. Authentication and Multi-Tenant Security Requirements

Adherence to these security specifications is mandatory for production approval:

1. **Token Storage Safety:**
   - **Do not write access tokens to `localStorage` or `sessionStorage`:** These storages are accessible to any third-party script running on the page, leaving the application vulnerable to XSS attacks. Keep access tokens exclusively in JavaScript memory.
   - The refresh token is managed exclusively by the browser via the `sd_refresh` HttpOnly cookie. Frontend code does not read or manipulate this cookie directly.

2. **Cross-Origin Cookie Delivery:**
   - Every API request must send credentials (`withCredentials: true`). Failing to include this setting causes the browser to omit the `sd_refresh` cookie, breaking token refresh and logout.

3. **Silent Token Refresh Race Conditions:**
   - Multiple network calls made at the same time on an expired access token will all return HTTP 401.
   - The frontend client must execute only **one** refresh request, queueing the remaining requests until the refresh completes, and then retrying the queue with the new access token.
   - Calling `/api/v1/auth/refresh` concurrently with stale tokens will trigger backend replay detection and invalidate all user sessions.

4. **Tenant Scoping Discipline:**
   - Never hardcode shop IDs or store tenant-specific data in global shared state without scoping by `shopId`.
   - Always ensure API requests targeting tenant resources pass the active `shopId` in the URL path (`/api/v1/shops/:shopId/*`).

5. **Self-Modification & Last Owner Invariants:**
   - The backend explicitly forbids users from modifying their own role or removing themselves via the member management endpoints (returns HTTP 400).
   - A shop must always retain at least one active owner. Attempting to demote or remove the sole owner returns HTTP 400.
   - The UI should disable the edit/delete controls for the logged-in user's own row in the member list and display an informational note explaining that owner reassignment requires another owner.

---

## 7. Testing and Acceptance Criteria

Your pull requests will be reviewed against the following acceptance criteria:

### Functional Criteria
- [ ] User can register a new account; initial shop is created automatically and user is logged in as `owner`.
- [ ] User can log in with valid credentials and receives appropriate error messaging on invalid credentials.
- [ ] Refreshing the browser page preserves the authenticated session seamlessly without showing a login prompt.
- [ ] User can log out; all in-memory tokens are purged, the cookie is invalidated, and the user is redirected to `/login`.
- [ ] Multi-shop users can switch between shops via the UI, and subsequent tenant API calls immediately reflect the newly selected shop.
- [ ] Authorized users can add an existing user to a shop by email; the user appears in the member list with their assigned role.
- [ ] Role changes and member deletions update the UI immediately upon successful response.

### Security & Error Handling Criteria
- [ ] No JWT access tokens or refresh tokens appear in `localStorage` or `sessionStorage` at any point during testing.
- [ ] Expired access tokens trigger a transparent background refresh without interrupting the user's workflow.
- [ ] Logging out in one tab invalidates the session across other tabs upon their next API interaction.
- [ ] Form submission errors display specific backend validation messages (e.g., duplicate email, invalid password structure).
- [ ] Unauthorized actions (HTTP 403) display clear permission denial messages rather than broken or blank UI screens.
- [ ] Actions attempting self-removal or last-owner removal show clear feedback explaining why the action was rejected.

---

## 8. GitHub Branch and Pull Request Workflow

Follow our standard Git collaboration conventions:

```text
main (protected)
 â””â”€â”€ feature/auth-shop-management (backend complete)
      â”œâ”€â”€ feature/frontend-client-setup (Stage 1)
      â”œâ”€â”€ feature/frontend-auth (Stage 2)
      â”œâ”€â”€ feature/frontend-shop-management (Stage 3)
      â””â”€â”€ feature/frontend-rbac (Stage 4)
```

1. **Branching Strategy:**
   - Create feature branches originating from `main` (or `feature/auth-shop-management` during staging integration).
   - Use descriptive branch names: `feature/frontend-auth-flow`, `feature/frontend-shop-context`, `feature/frontend-member-management`.

2. **Commit Message Format:**
   - Use conventional commit style:
     - `feat(web): configure centralized api client with credentials and error handling`
     - `feat(web): implement login and registration views with form validation`
     - `feat(web): add silent token refresh and session bootstrap`
     - `feat(web): implement multi-tenant shop switcher and shop settings`
     - `feat(web): add team member management and role-based action guards`

3. **Pull Request Requirements:**
   - Ensure `npm run lint` and `npm run build` inside `apps/web` pass with zero errors.
   - Provide a concise PR description detailing:
     - Implemented views and components.
     - Integration points with the backend.
     - Manual test verification steps.
     - Screenshots or short screen recordings of happy-path and error-state behaviors.
   - Target pull requests for review by the backend team before merging.

---

## 9. Pending Backend Modules (Future Roadmap)

For architectural planning, the following modules are slated for subsequent implementation phases. Frontend mockups or architectural designs should anticipate these upcoming capabilities:

1. **Phase 3: Inventory & Product Catalog:**
   - Products, variants, barcodes, accessories, categories, and stock level tracking.
2. **Phase 4: Point of Sale (POS) & Billing:**
   - Quick checkout, invoice generation, discount management, cash/UPI/split payments, thermal receipt printing.
3. **Phase 5: Purchases & Supplier Management:**
   - Purchase orders, supplier ledgers, stock intake, purchase invoice uploads.
4. **Phase 6: Mobile Shop Services:**
   - Mobile recharges, online money transfer logging, customer credit ledgers (Udhar), device repair intake and tracking, document printing job billing.
5. **Phase 7: Daily Closing, Reports & Analytics:**
   - Shift handovers, day closing registers, cash tallying, revenue/profit analytics, GST filing exports.

---

## 10. Direct Support & Communication

- For schema questions or endpoint clarification, check the Swagger UI at `/api-docs` or review `openapi.json`.
- For backend bug reports or contract adjustments, provide the exact endpoint, request payload, response status, and `errors` array received.
