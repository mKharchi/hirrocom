# Iteration 11 Progress — In-App Notifications & `toastify-js` Alerts

Plan reference: [iteration-11.md](./iteration-11.md)

---

## Step 1 — Data Model, Contract, Migration & Channel Architecture (`Completed`)

### What was done
1. **Prisma 8 Contract (`src/prisma/contract.prisma`)**:
   - Added `NotificationType` enum (`ORDER_CREATED`, `ORDER_CANCELLED`, `ORDER_STATUS_CHANGED`).
   - Added `Notification` model with `recipientId` (`User`, `onDelete: Cascade`), nullable `actorId` (`User`, `onDelete: SetNull`), nullable `orderId` (`Order`, `onDelete: Cascade`), `type`, `title`, `message`, `isRead` (`default(false)`), `readAt`, `createdAt`, and indexes on `(recipientId, isRead, createdAt)`, `(recipientId, createdAt)`, and `(orderId)`.
   - Added reverse relations `notificationsReceived` and `notificationsActed` on `User`, and `notifications` on `Order`.
   - Regenerated `src/prisma/contract.json` and `src/prisma/contract.d.ts` via `npm run contract:emit` (storage hash `24286339be510300016a9adbb1aebf2b77513dbb8c4af5d64baaa182b17132fb`).
2. **Database Migration (`migrations/app/20261203T0829_iteration_11_notifications`)**:
   - Planned from `d8fb5e8` to `2428633` (9 operations: create `Notification` table with `Notification_type_check_e371fcf6`, 5 indexes, and 3 foreign keys).
   - Applied migration to the configured database (`localhost:5434/mydb`).
3. **Notification Domain Types & Channel Boundary**:
   - Created `src/lib/notifications/types.ts` (`NOTIFICATION_TYPES`, `NotificationType`, `NotificationActorSummary`, `SafeNotification`, `SerializedNotification`, `NotificationListResponse`).
   - Created `src/lib/notifications/channels.ts` (`NotificationChannel`, `ACTIVE_NOTIFICATION_CHANNELS`, `NotificationChannelAdapter`, `registerNotificationChannelAdapter`, `getRegisteredExternalChannels`, `dispatchExternalNotificationChannels`) as the extensible boundary for future Telegram / WhatsApp adapters while keeping only `in_app` active.

### Verification
- `npm run contract:emit` — passed (`storageHash: 24286339be510300016a9adbb1aebf2b77513dbb8c4af5d64baaa182b17132fb`).
- `npx prisma db migrate` — applied `20261203T0829_iteration_11_notifications` (9 operations).
- `npx prisma migration status` — `@contract @db` aligned (`Up to date`).
- `npx prisma migration check --space app` — passed.
- `npx tsc --noEmit --pretty false` — passed.
- `npm run lint` — passed.

### Next step
- **Step 2**: Notification domain service, validation, permissions, and unit tests.

---

## Step 2 — Notification Domain Service, Validation, Permissions & Unit Tests (`Completed`)

### What was done
1. **Permissions (`src/lib/auth/permissions.ts`)**:
   - Added `NOTIFICATION_RECIPIENTS` (`SUPERADMIN`, `COMMERCIAL`) and `canReceiveNotifications(user)`.
2. **Query Validation (`src/lib/notifications/validation.ts`)**:
   - Added `listNotificationsQuerySchema` and `parseNotificationFilters(searchParams)` supporting `unreadOnly` (`"true"` / `"false"`), `limit` (`1..100`), and `cursor` (positive integer), dropping blank params cleanly.
3. **Notification Domain Service (`src/lib/notifications/service.ts`)**:
   - Implemented French message builders using `STATUS_META` labels:
     - `buildOrderCreatedContent` (supports both `SUPERADMIN` order alerts and assigned-`COMMERCIAL` manager-created order alerts)
     - `buildOrderCancelledByCommercialContent` (pre-shipment `CANCELLED` and post-shipment `CANCELLED_AFTER_SHIPMENT`)
     - `buildOrderStatusChangedContent` (all transitions + exchange reconfirmation notice)
   - Implemented transactional emission helpers:
     - `notifyActiveSuperadmins(client, params)` (active `SUPERADMIN`s only, optional actor exclusion)
     - `notifyOrderCommercial(client, params)` (active `COMMERCIAL` owner only, actor exclusion)
   - Implemented recipient-scoped reads & mutations:
     - `listNotifications(recipientId, options)` (`unreadOnly`, cursor pagination, `unreadCount` aggregate)
     - `markNotificationRead(recipientId, notificationId)` (idempotent for already-read rows, returns `not_found` when missing or owned by another user)
     - `markAllNotificationsRead(recipientId)` (returns `{ updatedCount }`)
4. **Unit Tests**:
   - Added `canReceiveNotifications` assertions to `tests/unit/permissions.test.ts`.
   - Created `tests/unit/notifications.test.ts` covering query validation, French message builders across all 9 order statuses + exchanges, and channel dispatcher behavior (`in_app` active, unconfigured adapters skipped).

### Verification
- `npx tsc --noEmit --pretty false` — passed (`0` errors).
- `npm run lint` — passed (`0` errors).
- `npm test` — passed (`9` test files, `88` tests passed).

### Next step
- **Step 3**: Wire transactional notification triggers into all order lifecycle mutations and add integration tests.

---

## Step 3 — Wire Transactional Notification Triggers into Order Mutations (`Completed`)

### What was done
1. **Transactional Notification Triggers (`src/lib/orders/service.ts` & `src/app/api/v1/orders/route.ts`)**:
   - Added `actorId` parameter (defaulting to `commercialId`) to `createOrder()` and passed `user.id` from `POST /api/v1/orders`:
     - Emits `ORDER_CREATED` to all active `SUPERADMIN`s (`excludeActor: true`).
     - Emits `ORDER_CREATED` (`"Nouvelle commande attribuée #id"`) to the assigned active `COMMERCIAL` when created by a manager (`actorId !== commercialId`).
   - Wrapped `claimOrder`, `markOrderReady`, and `shipOrder` in `db.transaction` alongside `confirmOrder`, `shipAllReadyOrders` (also updated its `OrderStatusHistory` insert to use `tx`), `receiveReturn`, and `exchangeOrder`:
     - Emits `ORDER_STATUS_CHANGED` to the owning active `COMMERCIAL` (when `actorId !== order.commercialId`).
     - Kept `exchangeOrder` scoped to the owning `COMMERCIAL` only (no `SUPERADMIN` alert) and `editNotes` silent.
   - Updated `cancelOrder` and `cancelAfterShipment`:
     - When `actor.role === "COMMERCIAL"`, emits `ORDER_CANCELLED` to all active `SUPERADMIN`s (distinguishing pre-shipment cancellation vs post-shipment client cancellation).
     - When cancelled by a manager, emits `ORDER_STATUS_CHANGED` to the owning active `COMMERCIAL`.
   - Added post-commit `dispatchCommittedNotifications` hook calling `dispatchExternalNotificationChannels` only after `db.transaction` succeeds.
2. **Cursor Pagination Fix (`src/lib/notifications/service.ts`)**:
   - Updated `listNotifications` ordering to `orderBy((n) => n.id.desc())` so `.cursor({ id })` pagination works cleanly under Prisma 8 without composite cursor errors.
3. **Integration Tests (`tests/integration/notification-service.test.ts` & `tests/integration/order-service.test.ts`)**:
   - Provisioned local test DB `hirrocom_test` and updated `cleanDatabase()` in `order-service.test.ts`.
   - Added 6 integration tests covering active/inactive `SUPERADMIN` targeting, manager-assigned `COMMERCIAL` creation alerts, stock-conflict rollback atomicity, full status progression + bulk `shipAllReadyOrders`, pre/post-shipment cancellations, carrier returns, exchanges (no `SUPERADMIN` alert), notes edit silence, `unreadOnly` & cursor pagination, cross-user `markNotificationRead` isolation, `markAllNotificationsRead`, and archived-actor username preservation.

### Verification
- `npx tsc --noEmit --pretty false` — passed (`0` errors).
- `npm run lint` — passed (`0` errors).
- `npm test` — passed (`9` test files, `88` tests passed).
- `npm run test:integration` — passed (`4` test files, `70` tests passed, including `6` new tests in `notification-service.test.ts`).

### Next step
- **Step 4**: Expose `/api/v1/notifications` REST endpoints and add TanStack Query keys/hooks.

---

## Step 4 — Notification REST API Endpoints & TanStack Query Layer (`Completed`)

### What was done
1. **REST API Routes (`src/app/api/v1/notifications/**`)**:
   - `GET /api/v1/notifications` (`src/app/api/v1/notifications/route.ts`): authenticates via `requireCurrentUser()`, validates `unreadOnly`, `limit`, and `cursor` with `parseNotificationFilters`, and returns `{ data, unreadCount, nextCursor }` scoped strictly to `recipientId = user.id`.
   - `PATCH /api/v1/notifications/[id]/read` (`src/app/api/v1/notifications/[id]/read/route.ts`): validates positive integer `id` (`400`), calls `markNotificationRead(user.id, numericId)`, and returns `404` when missing or owned by another user or `200 { data }`.
   - `POST /api/v1/notifications/read-all` (`src/app/api/v1/notifications/read-all/route.ts`): marks all unread notifications for the authenticated user as read and returns `{ data: { updatedCount } }`.
2. **TanStack Query Layer (`src/lib/query/**`)**:
   - Extracted shared `ApiError` and `fetchJson` into `src/lib/query/fetch.ts` and updated `src/lib/query/orders.ts` to reuse it without duplicating fetch/error logic.
   - Added `notificationKeys` (`all`, `list`) in `src/lib/query/keys.ts` scoped by `userId` and `role`.
   - Created `src/lib/query/notifications.ts` with `buildNotificationParams`, `fetchNotifications`, `markNotificationReadRequest`, `markAllNotificationsReadRequest`, and `notificationsQueryOptions` (30-second visible-tab polling).
3. **Unit Tests (`tests/unit/notifications.test.ts`)**:
   - Added unit coverage for `notificationKeys` scoping and `buildNotificationParams`.

### Verification
- `npx tsc --noEmit --pretty false` — passed (`0` errors).
- `npm run lint` — passed (`0` errors).
- `npm test` — passed (`9` test files, `90` tests passed).

### Next step
- **Step 5**: Install `toastify-js`, build `NotificationBell` + toast watcher, integrate into `AdminNav` & `CommercialNav`, and wire `?orderId=` deep-linking.

---

## Step 5 — UI: `toastify-js` Alerts, `NotificationBell`, Nav Integration & Order Deep-Linking (`Completed`)

### What was done
1. **Package Installation (`package.json` & `package-lock.json`)**:
   - Installed `toastify-js` (`^1.12.0`) and `@types/toastify-js` (`^1.12.4`, installed with `--legacy-peer-deps` due to the existing `vitest@5.1.1` / `@types/node@20` optional peer constraint).
   - Imported `"toastify-js/src/toastify.css"` in `src/app/layout.tsx` before `./globals.css`.
2. **Notification UI & Toast Watcher (`src/app/components/notification-bell.tsx`)**:
   - Implemented `NotificationToastWatcher` (mounted once per nav shell) with per-user `sessionStorage` + in-memory `seenIds` deduplication so:
     - Historical unread notifications do not flood the screen on initial login,
     - Desktop + mobile nav markup never trigger duplicate toasts,
     - New unread notifications trigger a `toastify-js` toast popup (`duration: 6000`, `close: true`, `stopOnFocus: true`, `ariaLive: "polite"`), announce to a DOM live region ref, invalidate `orderKeys.all`, and on click mark read + navigate to the linked order.
   - Implemented `NotificationBell` popover with unread badge (`99+` cap), `"Tout marquer comme lu"`, unread highlighting, `Escape` / outside-click dismissal, and click-to-mark-read navigation.
   - Added `clearSeenNotificationsCache()` and called it in `src/app/components/logout-button.tsx` on logout.
3. **Nav Integration & Styling (`AdminNav`, `CommercialNav`, `globals.css`)**:
   - Added `NotificationToastWatcher` and `NotificationBell` to `src/app/admin/components/admin-nav.tsx` (rendered only when `canReceiveNotifications(user)` — `SUPERADMIN`) and `src/app/commercial/components/commercial-nav.tsx` (`COMMERCIAL`), covering both desktop and mobile headers.
   - Added `.notification-bell-*`, `.notification-popover*`, `.notification-item*`, and `.toastify.hirrocom-toast*` styles in `src/app/globals.css`.
4. **Order Deep-Linking (`?orderId=`)**:
   - Created `src/app/components/order-deep-link.tsx` (`OrderDeepLinkSync`) using `useSearchParams()`.
   - Integrated `<Suspense fallback={null}><OrderDeepLinkSync ... /></Suspense>` in `src/app/admin/commandes/orders-panel.tsx` and `src/app/commercial/commandes/orders-panel.tsx`, falling back to `GET /api/v1/orders/:id` when an order isn't on the active page and stripping `orderId` from the URL when closing the modal.
5. **Unit Tests (`tests/unit/notifications.test.ts`)**:
   - Added `getNotificationTargetHref` assertions for `SUPERADMIN` and `COMMERCIAL`.

### Verification
- `npx tsc --noEmit --pretty false` — passed (`0` errors).
- `npm run lint` — passed (`0` errors).
- `npm test` — passed (`9` test files, `91` tests passed).

### Next step
- **Step 6**: Add Playwright E2E coverage (`tests/e2e/notifications.spec.ts`), run the full verification suite (`prisma migration check`, `tsc`, `lint`, `test`, `test:integration`, `test:e2e`, `build`), and finalize docs.
