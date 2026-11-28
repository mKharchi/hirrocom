# Hirrocom V2 — Formalized Requirements & Multi-Iteration Pre-Plan

## 1. Overview & Objectives

Version 2 extends Hirrocom's internal order-management application (built on Next.js App Router, Prisma 8 ORM, PostgreSQL, and a 5-role permission model) with six confirmed functional pillars:

1. **Today vs. Earlier Orders Separation** across both admin/manager and commercial order boards.
2. **Universal Order Cancellation** at any active status (including `SHIPPED`), available to commercials on their own orders and managers on any order.
3. **Full User Management CRUD** (`SUPERADMIN`) and **Product Update/Delete** (`SUPERADMIN` and `PRODUCT_MANAGER`) using hybrid hard-delete / soft-archive preservation.
4. **Product Stock Quantity Tracking** with automatic zero-stock disabling, commercial catalog visibility filtering, and transactional stock reservation/restoration.
5. **Pre-Confirmation Order State (`PENDING`) & `Numéro de bon`** entry by `SUPERADMIN` or `ORDER_MANAGER` before an order becomes `CONFIRMED`.
6. **In-App Notifications** with a dedicated `Notification` model alerting superadmins on order creation and commercial cancellations, and alerting commercials when their orders change status.

---

## 2. Roles & Updated Capability Matrix

| Capability | SUPERADMIN | PRODUCT_MANAGER | ORDER_MANAGER | STOCK_MANAGER | COMMERCIAL |
|---|:---:|:---:|:---:|:---:|:---:|
| User CRUD (Create, List, Update, Delete/Archive — all 5 roles) | Yes | No | No | No | No |
| Product Create, Update (incl. `stockQuantity`), Delete/Archive | Yes | Yes | No | No | No |
| View disabled / out-of-stock products | Yes | Yes | Yes (admin list) | Yes | No |
| Create orders | Yes | No | Yes | No | Yes |
| Confirm `PENDING` orders & enter `Numéro de bon` | Yes | No | Yes | No | No |
| Advance orders (`CONFIRMED → PREPARING → READY → SHIPPED`) | Yes | No | Yes | Yes | No |
| Cancel orders at any active state (incl. `SHIPPED`) | Yes (any) | No | Yes (any) | Yes (any) | Yes (own only) |
| View all orders vs. own orders | All | None | All | All | Own only |
| Export orders (`.xlsx`) | Yes | No | Yes | No | No |
| Receive order-created & commercial-cancelled notifications | Yes | No | No | No | No |
| Receive order status-change notifications (own orders) | No | No | No | No | Yes |

---

## 3. Detailed Functional Requirements

### FR-1: Today's Orders vs. Earlier Orders Separation

- **Scope**: Applies to both `/admin/commandes` (`SUPERADMIN`, `ORDER_MANAGER`, `STOCK_MANAGER`) and `/commercial/commandes` (`COMMERCIAL`).
- **Day boundary**: Calendar day in Algeria time (`Africa/Algiers`, `UTC+1`). An order belongs to "Today" when its `createdAt` timestamp falls within the current `YYYY-MM-DD` day in `Africa/Algiers`.
- **Page layout**:
  - **First section (top)**: **"Commandes d'aujourd'hui"** showing today's matching orders sorted newest first (`createdAt DESC`), with a count badge and clear empty-state message when none exist.
  - **Second section (below)**: **"Commandes antérieures"** showing all orders created prior to today (`createdAt < startOfTodayAlgiers`), sorted newest first (`createdAt DESC`).
- **Filtering & pagination**:
  - Filters on `/admin/commandes` (`status`, `commercialId`, `search`, `wilaya`, `from`, `to`) apply consistently to both sections; `from`/`to` date filters align with `Africa/Algiers` boundaries.
  - Both sections support 30-second visible-tab TanStack Query polling and immediate mutation invalidation without losing active filters or modal state.
  - Earlier orders support independent cursor pagination (`Charger plus`) so a high volume of today's orders does not hide earlier orders.

### FR-2: Universal Order Cancellation (Including `SHIPPED`)

- **Cancellable states**: Any non-cancelled order — `PENDING`, `CONFIRMED`, `PREPARING`, `READY`, and `SHIPPED` (plus `DELIVERED` if present) — may be transitioned to `CANCELLED`.
- **Terminal state**: Once `CANCELLED`, an order cannot be cancelled again (`409 Conflict`) and cannot transition to any other state.
- **Authorization**:
  - `SUPERADMIN`, `ORDER_MANAGER`, `STOCK_MANAGER`: may cancel any non-cancelled order at any status (including `PENDING` and `SHIPPED`) via `PATCH /api/v1/orders/:id/cancel` or `PATCH /api/v1/orders/:id/status`.
  - `COMMERCIAL`: may cancel **only their own orders** (`order.commercialId === user.id`) at **any** non-cancelled status (including `SHIPPED`) via `PATCH /api/v1/orders/:id/cancel`. Accessing or cancelling another commercial's order returns `404` / `403`.
  - `PRODUCT_MANAGER`: denied (`403`).
- **UI**:
  - `/commercial/commandes` adds an **"Annuler"** button (in table rows, mobile cards, and order detail modal) with a confirmation dialog for all non-cancelled orders.
  - `/admin/commandes` enables **"Annuler"** across all non-cancelled statuses, including `PENDING` and `SHIPPED`.
- **Concurrency & audit**:
  - Uses compare-and-set (`WHERE id = ? AND status = previousStatus`) inside a database transaction, records an `OrderStatusHistory` entry (`actorId`, `previousStatus`, `nextStatus: "CANCELLED"`), and triggers stock restoration (FR-4).

### FR-3: User Management CRUD & Product Update / Delete

#### FR-3A: User Management (`SUPERADMIN` only)
- **Create (`POST /api/v1/users`)**: Superadmin can create users across all 5 roles (`SUPERADMIN`, `PRODUCT_MANAGER`, `ORDER_MANAGER`, `STOCK_MANAGER`, `COMMERCIAL`), enforcing unique normalized `username` (`3–64` characters) and password (`>= 12` characters).
- **Update (`PATCH /api/v1/users/[id]`)**:
  - Superadmin can edit a user's `name`, `username` (`409` on duplicate), `role` (any of the 5 roles), and optionally reset `password` (when provided, `>= 12` characters and re-hashed with Argon2id).
  - **Self & last-superadmin guards**: A superadmin cannot demote the last active `SUPERADMIN` (`409`).
  - **Session hygiene**: Changing a user's `role` or `password` invalidates all active `Session` rows for that user.
- **Delete / Archive (`DELETE /api/v1/users/[id]`) — Hybrid Model**:
  - **Guards**: A superadmin cannot delete themselves (`400`/`409`) and cannot delete the last active `SUPERADMIN` (`409`).
  - **Hybrid resolution**:
    - If the user has **no** historical references in `Order.commercialId`, `Order.preparedById`, or `OrderStatusHistory.actorId`: **hard-delete** the user record (clearing nullable `Product.createdById` / `User.createdById` references if any, and deleting `Session` rows).
    - If the user **is** linked to historical orders or status-history records: **soft-archive** (`isActive = false`, `archivedAt = now()`), preserving all foreign-key audit trails and order ownership names.
  - **Archived user behavior**:
    - Immediately deletes all active `Session` rows.
    - Blocks login (`401`) and rejects session lookups (`401`).
    - Hides archived users from default active user listings (with optional archive visibility/badge) and excludes archived commercials from order-creation owner selectors (`GET /api/v1/users/commercials` and `resolveOrderCommercialId`).

#### FR-3B: Product Management (`SUPERADMIN` & `PRODUCT_MANAGER`)
- **Update (`PATCH /api/v1/products/[id]`)**:
  - Updates `name`, `price`, `pictureUrl`, `isAvailable`, and `stockQuantity` (rejects archived products with `404`/`409`).
- **Delete / Archive (`DELETE /api/v1/products/[id]`) — Hybrid Model**:
  - If the product has **never** been referenced by an `OrderItem`: **hard-delete** the product record.
  - If the product **is** referenced by historical `OrderItem` rows: **soft-archive** (`archivedAt = now()`, `isAvailable = false`, `stockQuantity = 0`), preserving historical order snapshots and FK integrity.
  - **Archived product behavior**: Excluded from active product listings (`GET /api/v1/products`), excluded from `/commercial`, and rejected during order creation.
  - **UI**: `/admin/produits` exposes edit and delete actions with confirmation modals across both desktop tables and mobile cards.

### FR-4: Product Stock Quantity & Zero-Stock Auto-Disable

- **Data model**: `Product` adds `stockQuantity Int @default(0)` (non-negative integer `>= 0`).
- **Product setup**:
  - `SUPERADMIN` and `PRODUCT_MANAGER` set/edit `stockQuantity` on product creation and update.
  - **Zero-stock auto-disable**: Whenever `stockQuantity === 0` (at creation, manual edit, or after order deduction), `isAvailable` is automatically forced to `false`. Attempting to set `isAvailable = true` while `stockQuantity === 0` is rejected (`422`).
- **Commercial catalog visibility**:
  - Disabled or zero-stock products (`!isAvailable || stockQuantity <= 0 || archivedAt !== null`) MUST NOT be shown to `COMMERCIAL` users (enforced on `/commercial` SSR page and in `GET /api/v1/products` when `user.role === "COMMERCIAL"`).
  - `/admin/produits` continues displaying disabled/zero-stock products with stock indicators so managers can restock them.
- **Transactional stock deduction & restoration**:
  - **Deduction on order creation**: Inside the `createOrder()` transaction, verify every requested product is active (`archivedAt === null`), `isAvailable === true`, and `stockQuantity >= item.quantity`. Atomically decrement `stockQuantity` (`stockQuantity - item.quantity`). If `stockQuantity` reaches `0`, automatically set `isAvailable = false` in the same transaction. If any product lacks stock or is unavailable, abort the transaction and return `409 Conflict` with affected `productIds`.
  - **Restoration on cancellation**: When an order transitions to `CANCELLED`, inside the same transaction atomically increment `Product.stockQuantity += item.quantity` for each non-archived item. If a product's stock was `0` prior to restoration and is now `> 0` (and not archived), automatically restore `isAvailable = true`.
  - **Cart & UI guardrails**: Display remaining `stockQuantity` on product cards and enforce quantity caps in `CommercialCatalog` and `ManagerOrderCreateDialog`.

### FR-5: Pre-Confirmation State (`PENDING`) & `Numéro de bon`

- **Order status workflow**:
  - Add `PENDING` (French label: **"En attente"**) to `OrderStatus` and set it as the default initial status on order creation:
    ```text
    PENDING ──(SUPERADMIN / ORDER_MANAGER + mandatory Numéro de bon)──► CONFIRMED ──► PREPARING ──► READY ──► SHIPPED
       │                                                                   │             │           │         │
       └───────────────────────────────────(Cancel at any time)────────────┴─────────────┴───────────┴─────────┴──► CANCELLED
    ```
- **New field on `Order`**:
  - `bonNumber String?` (French UI and XLSX label: **"N° de bon"** / **"Numéro de bon"**).
  - Validated as a trimmed non-empty string (`1–64` characters) upon confirmation.
- **Confirmation transition (`PENDING → CONFIRMED`)**:
  - Endpoint: `PATCH /api/v1/orders/:id/confirm` (and `PATCH /api/v1/orders/:id/status` with `{ status: "CONFIRMED", bonNumber }`).
  - **Authorization**: Strictly `SUPERADMIN` and `ORDER_MANAGER`. `STOCK_MANAGER` and `COMMERCIAL` receive `403`.
  - **Behavior**:
    - Requires a non-empty `bonNumber` (`422` if missing/blank).
    - Uses compare-and-set (`WHERE id = ? AND status = 'PENDING'`); stale/concurrent confirmation returns `409`.
    - Sets `status = "CONFIRMED"` and `bonNumber`, and records an `OrderStatusHistory` entry (`PENDING → CONFIRMED`).
  - **Manager-created orders**: Orders created via `ManagerOrderCreateDialog` start as `PENDING` by default, with an **optional** `Numéro de bon` field at creation: if provided, the order is created directly as `CONFIRMED` with `bonNumber` recorded.
  - **Downstream enforcement**: `PREPARING`, `READY`, and `SHIPPED` remain unreachable from `PENDING` (`409`), and bulk `ship-ready` continues targeting only `READY` orders.
- **Visibility & export**:
  - `bonNumber` appears on `/admin/commandes` (table, cards, detail modal), `/commercial/commandes` (table, cards, detail modal), search filtering (`search`), and as a `"N° de bon"` column in `GET /api/v1/orders/export`.
  - `SUPERADMIN` and `ORDER_MANAGER` can edit `bonNumber` on confirmed/active orders from the detail modal if a correction is needed.

### FR-6: In-App Notifications

- **Data model (`NotificationType` & `Notification`)**:
  - `NotificationType` enum: `ORDER_CREATED`, `ORDER_CANCELLED`, `ORDER_STATUS_CHANGED`.
  - `Notification` model stores `id`, `recipientId` (`User`, `onDelete: Cascade`), `actorId` (nullable `User`, `onDelete: SetNull`), `orderId` (nullable `Order`, `onDelete: Cascade`), `type`, `title`, `message`, `isRead` (`Boolean @default(false)`), `readAt` (`DateTime?`), and `createdAt`.
  - Indexed on `(recipientId, isRead, createdAt)`, `(recipientId, createdAt)`, and `(orderId)`.
  - Per-recipient rows ensure each `SUPERADMIN` maintains independent unread/read state.
- **Notification triggers (emitted inside the same DB transaction as the order mutation)**:
  - **Order Created (`ORDER_CREATED`)**: Whenever a new order is created (`createOrder()`), create one notification per active `SUPERADMIN` (`isActive = true`, excluding the actor if a `SUPERADMIN` created the order themselves).
  - **Commercial Cancels an Order (`ORDER_CANCELLED`)**: Whenever a `COMMERCIAL` cancels an order (`cancelOrder()`), create one notification per active `SUPERADMIN` (`isActive = true`), including the order ID, commercial name, and previous status.
  - **Order Status Changed (`ORDER_STATUS_CHANGED`)**: Whenever a manager (`SUPERADMIN`, `ORDER_MANAGER`, `STOCK_MANAGER`) changes an order's status (`PENDING → CONFIRMED`, `CONFIRMED → PREPARING`, `PREPARING → READY`, `READY → SHIPPED` including bulk `shipAllReadyOrders()`, or manager-initiated `→ CANCELLED`), create a notification for the order's owning `COMMERCIAL` (`order.commercialId`, when active and `actorId !== order.commercialId`).
- **API endpoints (`/api/v1/notifications`)**:
  - `GET /api/v1/notifications?unreadOnly=&limit=&cursor=`: authenticated via `requireCurrentUser()`, strictly scoped to `recipientId = user.id`; returns `{ data, unreadCount, nextCursor }`.
  - `PATCH /api/v1/notifications/:id/read`: marks a single owned notification as read (`404` if missing or owned by another user).
  - `POST /api/v1/notifications/read-all`: marks all unread notifications for the authenticated user as read.
- **UI & polling**:
  - Add a `NotificationBell` component with unread badge count to `AdminNav` (`SUPERADMIN` desktop sidebar & mobile header) and `CommercialNav` (`COMMERCIAL` desktop topbar & mobile header).
  - Poll every 30 seconds on visible tabs via TanStack Query (`refetchInterval: 30_000`, `refetchIntervalInBackground: false`, `refetchOnWindowFocus: true`), using user/role-scoped query keys and clearing on logout via `clearQueryCache()`.
  - Clicking the bell opens a French notification panel with unread highlighting, timestamps, **"Tout marquer comme lu"**, and click-to-navigate + mark-as-read linking to `/admin/commandes` or `/commercial/commandes`.

---

## 4. Non-Functional & Verification Requirements

- **Database safety**: Every schema update requires `npm run contract:emit` and a versioned migration under `migrations/app/`. Migrations preserve existing V1 data (legacy orders retain their status with `bonNumber = null`; existing users default to `isActive = true`; existing products default to `archivedAt = null`).
- **Concurrency & atomicity**: Order creation, confirmation, cancellation, stock updates, and notification emissions run inside PostgreSQL transactions (`db.transaction`) with compare-and-set row guards so conflicted (`409`) operations never double-deduct/restore stock or emit phantom notifications.
- **Data isolation**: Notification queries and read mutations are strictly scoped to `recipientId = currentUser.id`; no user can read or mark another user's notifications.
- **Automated verification**: `npm run lint`, `npm run test`, `npm run test:integration` (`TEST_DATABASE_URL`), `npm run test:e2e`, and `npm run build` must pass after each iteration.

---

## 5. Multi-Iteration Pre-Plan

### Iteration 7 (V2.1) — Superadmin User CRUD & Product Update/Delete (Hybrid Archiving)
- **What it will do**:
  - Add soft-archive columns (`User.isActive`, `User.archivedAt`, `Product.archivedAt`) and migration so hybrid deletion works safely without violating foreign keys on historical orders or status history.
  - Upgrade `/admin/utilisateurs` and `/api/v1/users` so `SUPERADMIN` can create users across all 5 roles, update existing users (`name`, `username`, `role`, optional password reset with session revocation), and delete/archive users (with self-delete and last-superadmin protections, login blocking, and commercial-lookup exclusion).
  - Upgrade `/admin/produits` and `/api/v1/products/[id]` so `SUPERADMIN` and `PRODUCT_MANAGER` can delete/archive products (hard-delete when unordered, soft-archive when linked to `OrderItem`s) alongside full editing.

### Iteration 8 (V2.2) — Product Stock Quantity & Commercial Catalog Filtering
- **What it will do**:
  - Add `Product.stockQuantity` (schema + migration), creation/update validation, form inputs, and stock display in admin tables/cards.
  - Enforce zero-stock auto-disable (`stockQuantity === 0` sets `isAvailable = false` and blocks enabling while `0`), and filter disabled/zero-stock products out of the `COMMERCIAL` catalog (`/commercial` and `GET /api/v1/products` for commercials).
  - Display remaining stock and enforce quantity limits in order-creation carts (`CommercialCatalog` and `ManagerOrderCreateDialog`), and wire atomic stock deduction on order creation (`409` on insufficient stock) plus stock restoration on cancellation (auto-re-enabling `isAvailable = true` when recovering from `0`).

### Iteration 9 (V2.3) — Order Confirmation State (`En attente`) & `Numéro de bon`
- **What it will do**:
  - Reintroduce `PENDING` (`"En attente"`) as the default initial `OrderStatus` and add `bonNumber` (`Numéro de bon`) to `Order` (schema + migration).
  - Implement `PENDING → CONFIRMED` confirmation with mandatory `Numéro de bon` restricted to `SUPERADMIN` and `ORDER_MANAGER` (compare-and-set + `OrderStatusHistory` audit), plus optional `Numéro de bon` input during manager order creation and post-confirmation `bonNumber` editing.
  - Surface `"En attente"` badges and `Numéro de bon` in `/admin/commandes`, `/commercial/commandes`, search filters, and XLSX export (`buildOrdersWorkbook`), while keeping stock reservation/restoration consistent across `PENDING` and `CONFIRMED`.

### Iteration 10 (V2.4) — Universal Order Cancellation & Today vs. Earlier Orders Separation
- **What it will do**:
  - Allow cancellation across all active statuses including `SHIPPED` (`Expédiée`), and authorize `COMMERCIAL` users to cancel their own orders at any active status (alongside `SUPERADMIN`, `ORDER_MANAGER`, and `STOCK_MANAGER` for any order), with atomic stock restoration and audit logging.
  - Add cancel buttons and confirmation modals to `/commercial/commandes` and expose `"Annuler"` on `PENDING` and `SHIPPED` orders in `/admin/commandes`.
  - Split both `/admin/commandes` and `/commercial/commandes` (with `Africa/Algiers` day boundaries and bucketed/paginated API support) into **"Commandes d'aujourd'hui"** at the top and **"Commandes antérieures"** below, preserving filters and 30-second TanStack Query polling.

### Iteration 11 (V2.5) — In-App Notifications
- **What it will do**:
  - Define the `NotificationType` enum and `Notification` model in `src/prisma/contract.prisma` (with migration) for per-recipient unread/read tracking linked to `User` and `Order`.
  - Emit notifications transactionally on `ORDER_CREATED` (to active `SUPERADMIN`s), commercial `ORDER_CANCELLED` (to active `SUPERADMIN`s), and `ORDER_STATUS_CHANGED` (to the order's owning `COMMERCIAL`, including confirmation with `Numéro de bon`, preparation, ready, shipping/bulk-shipping, and manager cancellations).
  - Expose recipient-scoped `/api/v1/notifications` endpoints (list with unread count, mark one read, mark all read) and add a `NotificationBell` component with 30-second visible-tab TanStack Query polling into `AdminNav` and `CommercialNav`.
