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
