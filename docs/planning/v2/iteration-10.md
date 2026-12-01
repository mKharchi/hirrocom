# Iteration 10 Implementation Plan

## Problem

Iteration 10 must complete universal order cancellation and make today/earlier
order separation consistent across admin and commercial boards. It must also
let staff handle a return-and-replacement exchange after an order has shipped
or been delivered without creating a different order or losing the original
order history.

## Decisions

- An exchange applies to an existing `SHIPPED` or `DELIVERED` order and keeps
  the same order ID, customer, commercial owner, and original creation date.
- Exchanges are repeatable after the order is shipped or delivered again.
  `CANCELLED` remains terminal and cannot be exchanged.
- Only `SUPERADMIN` and `ORDER_MANAGER` can execute an exchange. Commercials
  can view exchange history for their orders but cannot change order contents.
- Record every exchange as an immutable audit event, including the previous
  status and item snapshots, returned/replacement quantities, actor, timestamp,
  and old/new totals.
- Returned units enter available stock only after a manager confirms they are
  sellable. Unapproved or unsellable returns are not added to available stock.
- Replacement items must be active and in stock. Reserve their quantities
  transactionally when the exchange is recorded, consistent with ordinary
  order creation.
- Recalculate the order total from the retained and replacement lines and
  record both totals in the exchange history. Hirrocom does not settle refunds
  or collect price differences; those remain an external process.
- Cancelling an order that has not shipped releases its reserved stock once.
  Cancelling a shipped or delivered order does not itself put products back in
  stock; returned units follow the same inspection and sellability process as
  an exchange.

## Approach

1. Repair cancellation authorization and transitions.
   - Allow all non-cancelled statuses, including `PENDING`, `SHIPPED`, and
     `DELIVERED`, to transition to `CANCELLED`.
   - Keep `CANCELLED` terminal.
   - Permit only `SUPERADMIN`, `ORDER_MANAGER`, and `STOCK_MANAGER` to cancel
     any order.
   - Permit `COMMERCIAL` users to cancel only their own orders.
   - Preserve a database transaction, status compare-and-set, status-history
     audit, and one-time stock release for orders that have not shipped.
   - Do not automatically restock shipped/delivered orders on cancellation;
     physically returned items require manager inspection before being added
     back to available stock.
   - Update `/cancel` and `/status` routes so commercials can use the dedicated
     cancellation route.

2. Add the same-order exchange workflow.
   - Add an authorized exchange operation, for example
     `POST /api/v1/orders/:id/exchange`, for `SHIPPED` and `DELIVERED` orders.
   - Accept partial or full return quantities and replacement products while
     retaining all unaffected order lines.
   - Validate that returned quantities do not exceed the quantities on the
     current order and that replacement products are active and have sufficient
     stock.
   - Require the manager to record which returned quantities are sellable.
     In one transaction, add only those sellable quantities back to stock,
     reserve replacement quantities, update the order lines and totals, and
     record the exchange event. A stock conflict must leave the order and
     inventory unchanged.
   - Keep the existing order ID and original `createdAt`; do not create a
     second order. Set the order back to `PENDING`, clear `preparedById`, and
     append a status-history entry from `SHIPPED` or `DELIVERED` to `PENDING`.
   - Require the normal explicit `PENDING → CONFIRMED` action before the
     exchanged order can proceed through `PREPARING → READY → SHIPPED`.
   - Preserve the old and new line snapshots and totals so repeated exchanges
     remain auditable even though the current order lines change.

3. Extend cancellation and exchange UI.
   - Update the shared cancellable-status set to every non-cancelled status.
   - Add `Annuler` actions to admin desktop and mobile rows/cards/detail modals
     for all eligible statuses.
   - Add a commercial cancellation dialog and cancel buttons to commercial
     desktop rows, mobile cards, and detail modals.
   - Add a manager-only `Échanger` action for shipped/delivered orders. The
     exchange form must show current lines, allow returned quantities and
     replacement products, and capture the sellability decision for returns.
   - Show exchange history, including prior lines and totals, in order details;
     commercials may view this history for their own orders.
   - Clearly indicate when an older order has a recent exchange and is pending
     reconfirmation, without changing its original creation date or order ID.
   - Refresh both today/earlier sections after cancellation or exchange without
     changing active filters or losing the relevant detail view.

4. Complete today/earlier presentation.
   - Keep the existing `Africa/Algiers` boundary helper as the shared day
     calculation.
   - Add clear today and earlier sections to the commercial board, including
     empty states and newest-first sorting.
   - Use independent today and earlier TanStack infinite queries on the admin
     board.
   - Preserve status/commercial/search/wilaya/from/to filters across both
     queries.
   - Keep 30-second visible-tab polling only, with mutation invalidation for
     both sections.
   - Make the earlier cursor the only pagination control for earlier orders.

5. Add and repair tests.
   - Unit test the full cancellable-status set, status metadata, exchange
     validation, and exchange-history serialization.
   - Integration test pending, confirmed, preparing, ready, shipped, and
     delivered cancellation; commercial ownership; cross-commercial denial;
     compare-and-set conflicts; stock release; and status history.
   - Integration test same-ID exchanges from both `SHIPPED` and `DELIVERED`,
     partial returns, sellable vs. unsellable returns, replacement stock
     conflicts/atomicity, total recalculation, repeated exchanges, reset to
     `PENDING`, and explicit reconfirmation.
   - E2E test cancellation in admin and commercial views, including
     pending/shipped and modal behavior.
   - E2E test the manager exchange form, retained order ID, pending status,
     reconfirmation, and commercial read-only exchange history.
   - E2E test today/earlier ordering, filters, independent earlier loading, and
     no today-list change during earlier pagination.

6. Verify the iteration.
   - Run lint, unit tests, integration tests, order/full E2E tests, and
     production build.
   - Record completion, failures, and verification status in
     `docs/planning/v2/progress.md`.
