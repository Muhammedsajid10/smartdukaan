# SmartDukaan

**Multi-tenant mobile shop management software** built with React, TypeScript, Node.js, Express, and MongoDB.

> **Status: In active development.** The repository includes a React demo interface and backend APIs for authentication, shops, members, products, and inventory. The complete end-to-end POS and purchase workflows are not yet represented as production-ready integrations.

## Overview

SmartDukaan is designed to help mobile-phone and accessories shops manage everyday counter operations in one place. The product aims to bring billing, inventory, purchases, recharges, customer credit, expenses, and daily closing into a consistent workflow, with role-based access for shop teams.

The architecture is intended to support multiple shops while keeping each shop's data isolated.

## Features and implementation status

| Area | Current status |
| --- | --- |
| Dashboard and POS / sales screens | React demo interface |
| Purchases, recharge, customer credit, expenses, daily closing, reports | React demo modules; full backend integration pending verification |
| AI-assisted inventory entry | Frontend parsing/demo workflow; not advertised as a production AI service |
| Authentication and session management | Express API implementation |
| Shop and member management | Express API implementation |
| Role-based permissions and shop access checks | Backend middleware and permission configuration |
| Product catalog and product variants | Express API routes and handlers |
| Inventory listing, manual adjustments, low-stock alerts, movement history | Express API routes and handlers |

**Demo-data note:** The frontend currently uses in-memory demo business data for several workflows. Sales, stock, and dues shown in the demo are not necessarily persisted to MongoDB and may reset on refresh or sign-out. Do not use the demo to manage real shop transactions.

## Tech stack

| Layer | Technologies |
| --- | --- |
| Web app | React 19, TypeScript, Vite, Tailwind CSS, React Router, Radix UI |
| API | Node.js, Express 5, TypeScript |
| Database | MongoDB, Mongoose |
| Security | JWT, bcrypt, Helmet, CORS, request rate limiting, Zod validation |
| API documentation | Swagger / OpenAPI |
| Testing | Vitest, Supertest (backend tooling) |

## Architecture

```mermaid
flowchart TD
    U[Shop owner / team member] --> W[React + TypeScript web app]
    W -->|Planned / ongoing API integration| A[Express API]
    A --> AUTH[Authentication and role checks]
    AUTH --> TENANT[Shop-scoped authorization]
    TENANT --> DB[(MongoDB)]
    W --> DEMO[In-memory demo data for some screens]
```

### Backend request pattern

Shop-specific endpoints follow the pattern `/api/v1/shops/:shopId/*`. Authenticated requests use shop membership and role permissions to control access to shop resources.

Selected API groups:

- `/api/v1/auth/*` — authentication and session lifecycle
- `/api/v1/shops/*` — shop and member management
- `/api/v1/shops/:shopId/products/*` — product catalog and variants
- `/api/v1/shops/:shopId/inventory/*` — inventory, adjustments, alerts, and movements

See [backend API documentation](backend/api/README.md) and [frontend integration specification](backend/api/FRONTEND_INTEGRATION.md) for implementation details. Documentation may describe planned integrations as well as completed functionality; check the source and tests for current behavior.

## Repository structure

```text
smartdukaan/
├── apps/
│   └── web/          # React + TypeScript frontend
├── backend/
│   └── api/          # Express + TypeScript + MongoDB backend
└── README.md
```

## Run locally

### Prerequisites

- Node.js and npm
- MongoDB connection for backend features
- Backend environment variables configured for your local environment

### Frontend

```bash
cd apps/web
npm install
npm run dev
```

### Backend

```bash
cd backend/api
npm install
npm run dev
```

The API development server is configured through the backend's environment settings. Refer to the backend README for required variables and authentication setup. **Never commit real credentials or database connection strings.**

### Build and tests

```bash
# Frontend
cd apps/web
npm run build

# Backend (from backend/api)
npm run build
npm test
```

These commands are available in the respective package scripts; their results have not been independently verified as part of this documentation update.

## Roadmap

- [ ] Connect remaining frontend workflows to persistent, shop-scoped APIs
- [ ] Complete and validate POS sales and payment flows
- [ ] Complete purchase receiving and supplier workflows
- [ ] Integrate customer credit, recharge, expenses, and daily closing
- [ ] Add comprehensive integration tests and production deployment checks
- [ ] Improve variant-level stock visibility and inventory UX

## Why this project?

SmartDukaan explores a real retail software problem: helping a small mobile shop manage fast-moving stock, sales, services, and customer balances without switching between disconnected records. It is also a practical full-stack engineering project covering tenant isolation, permissions, data modeling, API design, and operational workflows.

## Project status and access

This is a **private, in-development repository**. No public demo or production deployment is claimed here. Screenshots and a public portfolio case study can be shared separately when ready, without exposing private source code or customer information.
