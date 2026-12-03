# Iteration 11 — In-App Notifications & `toastify-js` Alerts

## Summary

Complete Hirrocom V2 by implementing **Iteration 11 (V2.5)**: persistent in-app notifications, an extensible notification channel interface (ready for future Telegram or WhatsApp integration without hardcoding external providers now), live `toastify-js` toast alerts, a `NotificationBell` popover inbox in `AdminNav` and `CommercialNav`, and `?orderId=` deep-linking into the order detail modals.

This iteration is executed step by step with progress recorded in `docs/planning/v2/iteration-11-progress.md` and an explicit user review stop after each step.

---

## Confirmed "When & Whom" Notification Matrix

| Order Event | Mutation / Entry Point | Transition | `NotificationType` | Recipient(s) ("Whom") | Actor Exclusion / Guard |
|---|---|---|---|---|---|
| **Order created** | `createOrder()` (`POST /api/v1/orders`) | `→ PENDING` | `ORDER_CREATED` | All active `SUPERADMIN`s (`isActive = true`), **plus** the assigned `COMMERCIAL` when created by a manager | Exclude `actorId` from `SUPERADMIN` list; notify assigned `COMMERCIAL` only when `owner.isActive && owner.role === "COMMERCIAL" && owner.id !== actorId` |
| **Order confirmed** | `confirmOrder()` (`PATCH .../confirm`, `.../status`) | `PENDING → CONFIRMED` | `ORDER_STATUS_CHANGED` | Owning `COMMERCIAL` (`order.commercialId`) | Only if owner is active `COMMERCIAL` & `actorId !== order.commercialId` |
| **Order claimed** | `claimOrder()` (`PATCH .../claim`, `.../status`) | `CONFIRMED → PREPARING` | `ORDER_STATUS_CHANGED` | Owning `COMMERCIAL` | Only if owner is active `COMMERCIAL` & `actorId !== order.commercialId` |
| **Order marked ready** | `markOrderReady()` (`PATCH .../ready`, `.../status`) | `PREPARING → READY` | `ORDER_STATUS_CHANGED` | Owning `COMMERCIAL` | Only if owner is active `COMMERCIAL` & `actorId !== order.commercialId` |
| **Order shipped (single)** | `shipOrder()` (`PATCH .../ship`, `.../status`) | `READY → SHIPPED` | `ORDER_STATUS_CHANGED` | Owning `COMMERCIAL` | Only if `actorId !== undefined`, owner is active `COMMERCIAL` & `actorId !== order.commercialId` |
| **Orders shipped (bulk)** | `shipAllReadyOrders()` (`POST /api/v1/orders/ship-ready`) | `READY → SHIPPED` | `ORDER_STATUS_CHANGED` | Each shipped order's owning `COMMERCIAL` | Only if `actorId !== undefined`, owner is active `COMMERCIAL` & `actorId !== order.commercialId` |
| **Commercial cancels (pre-shipment)** | `cancelOrder()` (`PATCH .../cancel`) | `PENDING`/`CONFIRMED`/`PREPARING`/`READY` `→ CANCELLED` | `ORDER_CANCELLED` | All active `SUPERADMIN`s (`isActive = true`) | Triggered when `actor.role === "COMMERCIAL"` |
| **Manager cancels (pre-shipment)** | `cancelOrder()` (`PATCH .../cancel`, `.../status`) | `PENDING`/`CONFIRMED`/`PREPARING`/`READY` `→ CANCELLED` | `ORDER_STATUS_CHANGED` | Owning `COMMERCIAL` | Triggered when manager acts; only if owner is active `COMMERCIAL` & `actorId !== order.commercialId` |
| **Commercial cancels after shipment** | `cancelAfterShipment()` (`PATCH .../cancel-after-shipment`) | `SHIPPED → CANCELLED_AFTER_SHIPMENT` | `ORDER_CANCELLED` | All active `SUPERADMIN`s (`isActive = true`) | Triggered when `actor.role === "COMMERCIAL"` |
| **Manager records post-shipment cancellation** | `cancelAfterShipment()` (`PATCH .../cancel-after-shipment`) | `SHIPPED → CANCELLED_AFTER_SHIPMENT` | `ORDER_STATUS_CHANGED` | Owning `COMMERCIAL` | Triggered when manager acts; only if owner is active `COMMERCIAL` & `actorId !== order.commercialId` |
| **Carrier return received** | `receiveReturn()` (`POST .../receive-return`) | `CANCELLED_AFTER_SHIPMENT → RETURNED` | `ORDER_STATUS_CHANGED` | Owning `COMMERCIAL` | Only if owner is active `COMMERCIAL` & `actorId !== order.commercialId` |
| **Order exchanged** | `exchangeOrder()` (`POST .../exchange`) | `SHIPPED`/`DELIVERED → PENDING` | `ORDER_STATUS_CHANGED` | Owning `COMMERCIAL` (not `SUPERADMIN`s) | Only if owner is active `COMMERCIAL` & `actorId !== order.commercialId` |
| **Notes edited** | `editNotes()` (`PATCH .../notes`) | No status change | *(None)* | *(None)* | Not a status transition |

---

## Multi-Step Execution Plan

### Step 1 — Data Model, Contract, Migration & Channel Architecture
- Add `NotificationType` (`ORDER_CREATED`, `ORDER_CANCELLED`, `ORDER_STATUS_CHANGED`) and `Notification` to `src/prisma/contract.prisma` (with reverse relations on `User` and `Order` and indexes on `(recipientId, isRead, createdAt)`, `(recipientId, createdAt)`, and `(orderId)`).
- Run `npm run contract:emit` and create/apply the versioned migration under `migrations/app/`.
- Create `src/lib/notifications/types.ts` and `src/lib/notifications/channels.ts` (`in_app` active, future `telegram` / `whatsapp` channel adapter boundary without external provider dependencies).
- Create `docs/planning/v2/iteration-11-progress.md` and **STOP for user review**.

### Step 2 — Notification Domain Service, Validation, Permissions & Unit Tests
- Add `canReceiveNotifications(user)` in `src/lib/auth/permissions.ts` (`SUPERADMIN`, `COMMERCIAL`).
- Create `src/lib/notifications/validation.ts` (`listNotificationsQuerySchema`, `parseNotificationFilters`).
- Create `src/lib/notifications/service.ts` (French message builders, `notifyActiveSuperadmins`, `notifyOrderCommercial`, `listNotifications`, `markNotificationRead`, `markAllNotificationsRead`).
- Add `tests/unit/notifications.test.ts` and verify `tsc`, `eslint`, and `npm test`.
- Update `docs/planning/v2/iteration-11-progress.md` and **STOP for user review**.

### Step 3 — Wire Transactional Notification Triggers into Order Mutations
- Update `createOrder`, `confirmOrder`, `claimOrder`, `markOrderReady`, `shipOrder`, `shipAllReadyOrders` (fixing its `OrderStatusHistory` insert to use `tx`), `cancelOrder`, `cancelAfterShipment`, `receiveReturn`, and `exchangeOrder` in `src/lib/orders/service.ts`.
- Pass `user.id` as `actorId` to `createOrder` in `src/app/api/v1/orders/route.ts`.
- Ensure `cleanDatabase()` in integration/E2E tests cleans `Notification`.
- Create `tests/integration/notification-service.test.ts` and verify `tsc`, `eslint`, `npm test`, and `npm run test:integration`.
- Update `docs/planning/v2/iteration-11-progress.md` and **STOP for user review**.

### Step 4 — Notification REST API Endpoints & TanStack Query Layer
- Add `src/app/api/v1/notifications/route.ts` (`GET`), `src/app/api/v1/notifications/[id]/read/route.ts` (`PATCH`), and `src/app/api/v1/notifications/read-all/route.ts` (`POST`).
- Add `notificationKeys` in `src/lib/query/keys.ts` and `src/lib/query/notifications.ts` (30-second visible-tab polling).
- Verify `tsc`, `eslint`, and `npm test`.
- Update `docs/planning/v2/iteration-11-progress.md` and **STOP for user review**.

### Step 5 — UI: `toastify-js` Alerts, `NotificationBell`, Nav Integration & Order Deep-Linking
- Install `toastify-js` (and types).
- Create `src/app/components/notification-bell.tsx` with `NotificationBell` popover and a singleton `NotificationToastWatcher` (per-user `sessionStorage` deduplication so desktop + mobile nav bars never duplicate toasts and historical unread notifications do not spam on login).
- Integrate into `AdminNav` (`SUPERADMIN`), `CommercialNav` (`COMMERCIAL`), `LogoutButton` (clears seen-toast session state), and `globals.css`.
- Add `?orderId=` deep-linking in `src/app/admin/commandes/orders-panel.tsx` and `src/app/commercial/commandes/orders-panel.tsx` (wrapped in `<Suspense>`).
- Verify `tsc`, `eslint`, and `npm test`.
- Update `docs/planning/v2/iteration-11-progress.md` and **STOP for user review**.

### Step 6 — End-to-End Tests & Full Verification
- Add `tests/e2e/notifications.spec.ts` covering cross-role toast + bell notifications, click-to-mark-read + deep-link modal, `"Tout marquer comme lu"`, commercial/superadmin isolation, `404` cross-user guard, and mobile viewport layout.
- Run full verification (`prisma migration check --space app`, `tsc --noEmit`, `lint`, `test`, `test:integration`, `test:e2e`, `build`).
- Finalize `docs/planning/v2/iteration-11-progress.md` and `docs/planning/v2/progress.md`.
