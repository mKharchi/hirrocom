# Iteration 10 Implementation Plan

## Problem

Iteration 10 must complete universal order cancellation and make today/earlier order separation consistent across admin and commercial boards.

## Approach

1. Repair cancellation authorization and transitions.
   - Allow all non-cancelled statuses, including `PENDING`, `SHIPPED`, and `DELIVERED`, to transition to `CANCELLED`.
   - Keep `CANCELLED` terminal.
   - Permit only `SUPERADMIN`, `ORDER_MANAGER`, and `STOCK_MANAGER` to cancel any order.
   - Permit `COMMERCIAL` users to cancel only their own orders.
   - Preserve a database transaction, status compare-and-set, status-history audit, and one-time stock restoration.
   - Update `/cancel` and `/status` routes so commercials can use the dedicated cancellation route.

2. Extend cancellation UI.
   - Update the shared cancellable-status set to every non-cancelled status.
   - Add `Annuler` actions to admin desktop and mobile rows/cards/detail modals for all eligible statuses.
   - Add a commercial cancellation dialog and cancel buttons to commercial desktop rows, mobile cards, and detail modals.
   - Refresh both today/earlier sections after cancellation without changing active filters or clearing the open modal.

3. Complete today/earlier presentation.
   - Keep the existing `Africa/Algiers` boundary helper as the shared day calculation.
   - Add clear today and earlier sections to the commercial board, including empty states and newest-first sorting.
   - Use independent today and earlier TanStack infinite queries on the admin board.
   - Preserve status/commercial/search/wilaya/from/to filters across both queries.
   - Keep 30-second visible-tab polling only, with mutation invalidation for both sections.
   - Make the earlier cursor the only pagination control for earlier orders.

4. Add and repair tests.
   - Unit test the full cancellable-status set and status metadata.
   - Integration test pending, confirmed, preparing, ready, shipped, and delivered cancellation; commercial ownership; cross-commercial denial; compare-and-set conflicts; stock restoration; and status history.
   - E2E test cancellation in admin and commercial views, including pending/shipped and modal behavior.
   - E2E test today/earlier ordering, filters, independent earlier loading, and no today-list change during earlier pagination.

5. Verify the iteration.
   - Run lint, unit tests, integration tests, order/full E2E tests, and production build.
   - Record completion, failures, and verification status in `docs/planning/v2/progress.md`.
