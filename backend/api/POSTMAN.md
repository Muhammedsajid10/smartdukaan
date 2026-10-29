# SmartDukaan API — Postman & API Reference

Base URL: `http://localhost:5000/api/v1`

---

## 1. Authentication Endpoints

### 1.1 Register User & Initial Shop
- **Method:** `POST`
- **URL:** `{{base_url}}/auth/register`
- **Headers:** `Content-Type: application/json`
- **Request Body:**
```json
{
  "fullName": "Sajid Alhijas",
  "email": "sajid@smartdukaan.test",
  "phone": "9876543210",
  "password": "SecurePassword123!",
  "shopName": "Smart Mobiles Calicut"
}
```
- **Response (201 Created):**
```json
{
  "success": true,
  "message": "Registration successful",
  "data": {
    "user": {
      "_id": "662f1a2b3c4d5e6f7a8b9c01",
      "fullName": "Sajid Alhijas",
      "email": "sajid@smartdukaan.test",
      "phone": "9876543210",
      "status": "active",
      "createdAt": "2026-10-29T10:00:00.000Z",
      "updatedAt": "2026-10-29T10:00:00.000Z"
    },
    "shop": {
      "_id": "662f1a2b3c4d5e6f7a8b9c02",
      "name": "Smart Mobiles Calicut",
      "slug": "smart-mobiles-calicut-a1b2c3",
      "currency": "INR",
      "timezone": "Asia/Kolkata",
      "status": "active",
      "createdAt": "2026-10-29T10:00:00.000Z",
      "updatedAt": "2026-10-29T10:00:00.000Z"
    },
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  }
}
```
*Note: An `HttpOnly` cookie named `sd_refresh` is also set automatically in the response.*

---

### 1.2 Login
- **Method:** `POST`
- **URL:** `{{base_url}}/auth/login`
- **Headers:** `Content-Type: application/json`
- **Request Body:**
```json
{
  "email": "sajid@smartdukaan.test",
  "password": "SecurePassword123!"
}
```
- **Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "user": {
      "_id": "662f1a2b3c4d5e6f7a8b9c01",
      "fullName": "Sajid Alhijas",
      "email": "sajid@smartdukaan.test",
      "status": "active"
    },
    "shops": [
      {
        "shop": {
          "_id": "662f1a2b3c4d5e6f7a8b9c02",
          "name": "Smart Mobiles Calicut",
          "slug": "smart-mobiles-calicut-a1b2c3"
        },
        "role": "owner",
        "membershipId": "662f1a2b3c4d5e6f7a8b9c03"
      }
    ],
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  }
}
```

---

### 1.3 Refresh Access Token
- **Method:** `POST`
- **URL:** `{{base_url}}/auth/refresh`
- **Headers:** `Content-Type: application/json`
- **Request Body (Optional if using Cookie):**
```json
{
  "refreshToken": "<raw_refresh_token_if_not_using_cookie>"
}
```
- **Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  }
}
```

---

### 1.4 Logout
- **Method:** `POST`
- **URL:** `{{base_url}}/auth/logout`
- **Headers:** `Authorization: Bearer {{access_token}}`
- **Request Body:** `{}`
- **Response (200 OK):**
```json
{
  "success": true,
  "message": "Logged out successfully",
  "data": null
}
```

---

### 1.5 Get Current Profile & Active Shops
- **Method:** `GET`
- **URL:** `{{base_url}}/auth/me`
- **Headers:** `Authorization: Bearer {{access_token}}`
- **Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "user": {
      "_id": "662f1a2b3c4d5e6f7a8b9c01",
      "fullName": "Sajid Alhijas",
      "email": "sajid@smartdukaan.test",
      "status": "active"
    },
    "shops": [
      {
        "shop": {
          "_id": "662f1a2b3c4d5e6f7a8b9c02",
          "name": "Smart Mobiles Calicut"
        },
        "role": "owner",
        "membershipId": "662f1a2b3c4d5e6f7a8b9c03"
      }
    ]
  }
}
```

---

## 2. Multi-Tenant Shop Management Endpoints

### 2.1 List Accessible Shops
- **Method:** `GET`
- **URL:** `{{base_url}}/shops`
- **Headers:** `Authorization: Bearer {{access_token}}`
- **Response (200 OK):**
```json
{
  "success": true,
  "data": [
    {
      "shop": {
        "_id": "662f1a2b3c4d5e6f7a8b9c02",
        "name": "Smart Mobiles Calicut",
        "slug": "smart-mobiles-calicut-a1b2c3",
        "currency": "INR",
        "timezone": "Asia/Kolkata",
        "status": "active"
      },
      "role": "owner",
      "membershipId": "662f1a2b3c4d5e6f7a8b9c03"
    }
  ]
}
```

---

### 2.2 Create Additional Shop
- **Method:** `POST`
- **URL:** `{{base_url}}/shops`
- **Headers:**
  - `Authorization: Bearer {{access_token}}`
  - `Content-Type: application/json`
- **Request Body:**
```json
{
  "name": "Smart Mobiles Kochi",
  "phone": "9847000000",
  "email": "kochi@smartdukaan.com",
  "address": "MG Road, Kochi, Kerala",
  "currency": "INR",
  "timezone": "Asia/Kolkata"
}
```
- **Response (201 Created):**
```json
{
  "success": true,
  "message": "Shop created successfully",
  "data": {
    "_id": "662f1a2b3c4d5e6f7a8b9c10",
    "name": "Smart Mobiles Kochi",
    "slug": "smart-mobiles-kochi-d4e5f6",
    "currency": "INR",
    "timezone": "Asia/Kolkata",
    "status": "active"
  }
}
```

---

### 2.3 Get Shop Details
- **Method:** `GET`
- **URL:** `{{base_url}}/shops/:shopId`
- **Headers:** `Authorization: Bearer {{access_token}}`
- **Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "_id": "662f1a2b3c4d5e6f7a8b9c02",
    "name": "Smart Mobiles Calicut",
    "slug": "smart-mobiles-calicut-a1b2c3",
    "currency": "INR",
    "timezone": "Asia/Kolkata",
    "status": "active"
  }
}
```

---

### 2.4 Update Shop Settings (Owner Only)
- **Method:** `PATCH`
- **URL:** `{{base_url}}/shops/:shopId`
- **Headers:**
  - `Authorization: Bearer {{access_token}}`
  - `Content-Type: application/json`
- **Request Body:**
```json
{
  "name": "Smart Mobiles Mega Store",
  "phone": "9847111222",
  "address": "Mavoor Road, Kozhikode"
}
```
- **Response (200 OK):**
```json
{
  "success": true,
  "message": "Shop updated successfully",
  "data": {
    "_id": "662f1a2b3c4d5e6f7a8b9c02",
    "name": "Smart Mobiles Mega Store",
    "phone": "9847111222",
    "address": "Mavoor Road, Kozhikode"
  }
}
```

---

### 2.5 List Shop Members
- **Method:** `GET`
- **URL:** `{{base_url}}/shops/:shopId/members`
- **Headers:** `Authorization: Bearer {{access_token}}`
- **Response (200 OK):**
```json
{
  "success": true,
  "data": [
    {
      "_id": "662f1a2b3c4d5e6f7a8b9c03",
      "shopId": "662f1a2b3c4d5e6f7a8b9c02",
      "role": "owner",
      "status": "active",
      "userId": {
        "_id": "662f1a2b3c4d5e6f7a8b9c01",
        "fullName": "Sajid Alhijas",
        "email": "sajid@smartdukaan.test"
      }
    }
  ]
}
```

---

### 2.6 Add Shop Member
- **Method:** `POST`
- **URL:** `{{base_url}}/shops/:shopId/members`
- **Headers:**
  - `Authorization: Bearer {{access_token}}`
  - `Content-Type: application/json`
- **Request Body:**
```json
{
  "email": "employee@smartdukaan.test",
  "role": "cashier"
}
```
*Note: Target user must already be registered. Role can be `admin`, `manager`, `cashier`, or `staff`.*
- **Response (201 Created):**
```json
{
  "success": true,
  "message": "Member added successfully",
  "data": {
    "_id": "662f1a2b3c4d5e6f7a8b9c20",
    "userId": "662f1a2b3c4d5e6f7a8b9c15",
    "shopId": "662f1a2b3c4d5e6f7a8b9c02",
    "role": "cashier",
    "status": "active"
  }
}
```

---

### 2.7 Update Member Role or Status
- **Method:** `PATCH`
- **URL:** `{{base_url}}/shops/:shopId/members/:memberId`
- **Headers:**
  - `Authorization: Bearer {{access_token}}`
  - `Content-Type: application/json`
- **Request Body:**
```json
{
  "role": "manager",
  "status": "active"
}
```
*Note: Attempting to demote the last active owner will return `400 Bad Request`.*
- **Response (200 OK):**
```json
{
  "success": true,
  "message": "Member updated successfully",
  "data": {
    "_id": "662f1a2b3c4d5e6f7a8b9c20",
    "role": "manager",
    "status": "active"
  }
}
```

---

### 2.8 Remove Shop Member
- **Method:** `DELETE`
- **URL:** `{{base_url}}/shops/:shopId/members/:memberId`
- **Headers:** `Authorization: Bearer {{access_token}}`
- **Response (200 OK):**
```json
{
  "success": true,
  "message": "Member removed successfully",
  "data": null
}
```

---

## 3. Recommended Postman Testing Workflow

1. **Step 1:** Call `POST /auth/register` with Owner details and Shop A name (`Mobile World`).
2. **Step 2:** Save `accessToken` into Postman environment variable `access_token`.
3. **Step 3:** Call `GET /auth/me` to verify user account & shop ownership.
4. **Step 4:** Register a second user (e.g. `cashier@smartdukaan.test`) with `POST /auth/register`.
5. **Step 5:** Using Owner's token, call `POST /shops/:shopId/members` to invite `cashier@smartdukaan.test` with role `cashier`.
6. **Step 6:** Log in as Cashier (`POST /auth/login`), grab Cashier's `accessToken`.
7. **Step 7:** As Cashier, attempt `PATCH /shops/:shopId` → verify `403 Forbidden` (`shop:settings:update` permission missing).
8. **Step 8:** Register Owner 2 with Shop B (`City Mobiles`). Have Owner 1 attempt `GET /shops/:shopB_Id` → verify `403 Forbidden` (Tenant isolation blocks cross-shop access).
9. **Step 9:** Call `POST /auth/logout` → attempt `POST /auth/refresh` → verify `401 Unauthorized` (Session revoked).
