# Iteration 9 Progress

## Completed

- Added the `PENDING` order workflow, manager confirmation, and status history.
- Split admin and commercial order listings into Algiers-day and earlier-order sections.
- Added stock reservation and retained existing status-transition behavior.
- Iteration 9.5 replaced `bonNumber` with optional multiline `notes`, including
  the order APIs, manager/admin and commercial views, search, and XLSX export.
- Added a migration that renames the database column, preserving existing
  bon-number values as notes.

## Verification

The original Iteration 9 verification is historical. The updated Iteration 9.5
changes require a fresh validation run; database-backed integration and E2E
checks require `TEST_DATABASE_URL`.

# Iteration 10 Progress

## Completed

### Step 1 — Cancellation backend
- All non-CANCELLED statuses (PENDING, CONFIRMED, PREPARING, READY, SHIPPED, DELIVERED) can now transition to CANCELLED.
- CANCELLED remains terminal.
- Managers (SUPERADMIN, ORDER_MANAGER, STOCK_MANAGER) can cancel any order; COMMERCIALs can cancel only their own orders.
- Stock released only for pre-shipment statuses (PENDING, CONFIRMED, PREPARING, READY).
- SHIPPED/DELIVERED cancellations do not restock; returned items require the exchange workflow.
- Database transaction, compare-and-set, and status-history audit in place.
- `/cancel` route accepts COMMERCIAL actors; `/status` delegates CANCELLED to `cancelOrder`.

### Step 2 — Exchange backend
- `POST /api/v1/orders/:id/exchange` route for SHIPPED and DELIVERED orders.
- `exchangeOrder()` service: validates returned quantities, active/in-stock replacements, rewrites order lines, recalculates totals, conditionally restocks sellable returns, reserves replacement stock transactionally, resets order to PENDING with `preparedById: null`, records `OrderExchange` audit event and status-history entry.
- `OrderExchange` model and migration in place.
- `exchangeOrderSchema` validation with duplicate-product, sellability, and empty-exchange guards.
- Permissions: SUPERADMIN and ORDER_MANAGER only.

### Step 3 — Cancellation & exchange UI
- Shared `CANCELLABLE_STATUSES` covers all non-CANCELLED statuses.
- Admin desktop rows, mobile cards, and detail modal: Annuler button for all cancellable statuses; Échanger button for SHIPPED/DELIVERED (manager roles only).
- Exchange form modal: return quantities table with sellable input per line; replacement products section (dynamic rows with product ID + quantity); live validation and error display.
- Exchange history block in admin detail modal showing previous/next status, old/new totals, returned items (with sellable count), and replacement items.
- Commercial cancel dialog and row/card/modal cancel buttons: unchanged, complete.
- Commercial exchange history component `ExchangeHistory`: wired — `includeExchanges: true` now passed for all commercial list queries (SSR + API route). "À reconfirmer" badge shows on PENDING orders with exchanges.

### Step 4 — Today/earlier presentation
- Admin: independent `todayQuery`/`earlierQuery` infinite queries; shared filter params; earlier-only pagination cursor; 30 s polling; empty states.
- Commercial: same structure; newest-first sort; earlier-only "Charger plus"; 30 s polling.
- `getAlgiersDayBoundary` shared boundary helper.

### Step 5 — Tests
- Fixed two stale integration tests that encoded old cancellation rules (PREPARING commercial cancel now allowed; SHIPPED cancellation now allowed).
- Expanded admin cancellation test to cover PENDING, CONFIRMED, PREPARING, READY, SHIPPED, DELIVERED.
- Added 11 exchange integration tests: SHIPPED exchange, DELIVERED exchange, forbidden COMMERCIAL role, conflict for wrong statuses, quantity-exceeded conflict, unavailable replacement products, partial sellable restock, atomic stock rollback, audit event and history snapshots, repeated exchanges, explicit reconfirmation requirement, SHIPPED cancellation no-restock guard.
- Added unit tests for `CANCELLABLE_STATUSES`, `STATUS_META`, and `exchangeOrderSchema`.

## Verification

Requires `TEST_DATABASE_URL` for database-backed integration tests. Run:

```
pnpm lint
pnpm test:unit
pnpm test:integration
pnpm test:e2e
pnpm build
```

# Iteration 10.5 Progress

## Completed

### Carrier-return lifecycle and data model

- Added the terminal statuses `CANCELLED_AFTER_SHIPMENT` (**Annulée après expédition**) and `RETURNED` (**Retournée**) across the domain types, metadata, filters, UI labels, and XLSX export labels.
- Added `OrderCarrierReturn`, its order/user relations, returned-item receipt snapshot, optional inspection note, and return history in the order read model.
- Implemented `SHIPPED → CANCELLED_AFTER_SHIPMENT` with a conditional transactional update, status-history audit, manager-or-owning-commercial authorization, and no immediate stock restoration.
- Implemented `CANCELLED_AFTER_SHIPMENT → RETURNED` with manager-only authorization, order-line quantity validation, one-time conditional receipt, sellable-only restocking, archived-product exclusion, receipt audit data, and status-history audit.
- Restricted ordinary `cancelOrder` to pre-shipment statuses (`PENDING`, `CONFIRMED`, `PREPARING`, `READY`). Shipped orders now require the dedicated post-shipment cancellation workflow; post-shipment and returned statuses remain terminal.

### API and UI

- Added `PATCH /api/v1/orders/:id/cancel-after-shipment` and `POST /api/v1/orders/:id/receive-return`, with 400/403/404/409/422 handling appropriate to the action.
- Added admin actions, confirmation dialogs, return-receipt review, per-line received/sellable quantity inputs, return history, new statuses, and filters.
- Added the commercial post-shipment **Annulation client** action, status filtering, and read-only carrier-return history. Commercials cannot receive returns or change inspection/stock decisions.
- Added accessible labels to the admin return-receipt quantity controls for browser-test coverage.

### Migration

- Created and applied `migrations/app/20261202T1513_iteration_10_5_carrier_returns_from_restore`.
- The migration advances the actually applied restore-state contract `239705f` to the Iteration 10.5 contract `d8fb5e8`; it creates `OrderCarrierReturn` and widens the `Order`, `OrderExchange`, and `OrderStatusHistory` status constraints.
- The empty interrupted migration directory `20261201T1435_restore_current_schema` was moved to the Recycle Bin, removing its missing-artifact integrity failure from the active migration graph.

### Test coverage

- Added carrier-return unit coverage for status metadata and return-receipt input validation.
- Added integration coverage for full status progression, ownership/role restrictions, no-restock cancellation, sellable-only restocking, zero-sellable returns, archived products, invalid quantities, duplicate receipts, and terminal ordinary-cancellation behavior.
- Added an E2E scenario for commercial cancellation, admin return receipt, partial restock, duplicate-receipt conflict, returned-status filtering, and commercial read-only receipt history.

## Verification

### Verified in the current continuation

- `npx prisma migration status`: the configured application database is at `d8fb5e8`, matching `@contract`.
- `npx prisma migration check --space app`: passed.
- `npx tsc --noEmit --pretty false`: passed.
- `npm test`: passed (`79` tests).
- `npm run lint`: passed.
- `git diff --check`: passed with no whitespace errors reported.

### Not currently verified / environment blockers

- `npm run test:integration` could not start in the current continuation because `TEST_DATABASE_URL` points to the missing local database `hirrocom_test`. A safe attempt to create it could not proceed because `psql` is not installed or available on PATH. A prior run before the interruption passed `64` integration tests, but that result is historical and must be re-run after the test database is provisioned.
- `npm run test:e2e` was launched before the interruption, but its final result was not received and is unknown. It must be rerun after `hirrocom_test` is available.
- The previous `npm run build` compiled the application and completed TypeScript, then failed with `spawn EPERM`. The production build is not currently verified; the standalone TypeScript check above passes.
