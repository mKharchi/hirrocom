# Iteration 8 — Product Stock Quantity & Inventory-Aware Ordering

## Summary

Implement V2 stock tracking across product management, catalogues, order creation, and cancellation.

Existing products will be migrated to `stockQuantity = 0` and forced unavailable until explicitly restocked by a product manager or superadmin.

## Key Changes

- Add non-negative `Product.stockQuantity Int @default(0)` with migration, generated contract updates, and an inventory-supporting index.
- Extend product DTOs, validation, create/update forms, admin tables, and mobile cards with stock quantity.
- Enforce availability rules:
  - Stock `0` always forces `isAvailable = false`.
  - Enabling a zero-stock product returns `422`.
  - Archived products remain unavailable.
  - Commercial catalogue queries and SSR only return active, available, positive-stock products.
- Display remaining stock in commercial and manager catalogues.
- Replace the fixed cart limit with per-product limits:
  - Cart quantities cannot exceed current `stockQuantity`.
  - Quantity controls and add buttons become disabled at the stock limit.
  - Existing cart lines are revalidated when product data refreshes.
- Make order creation transactional:
  - Aggregate duplicate product lines before reservation.
  - Atomically decrement each product only when sufficient stock exists.
  - Return `409` with affected product IDs when stock is unavailable.
  - Automatically disable products reaching zero stock.
  - Create order lines using the authoritative product reference, name, and price.
- Refactor cancellation so stock restoration and `OrderStatusHistory` are committed in the same transaction.
  - Restore quantities for cancelled orders.
  - Re-enable non-archived products whose stock becomes positive.
  - Preserve current cancellation permissions and statuses; universal cancellation expansion remains Iteration 10.
  - Compare-and-set guards prevent duplicate restoration after concurrent cancellation.

## Interfaces and Types

- `SafeProduct` gains `stockQuantity`.
- `createProductSchema` and `updateProductSchema` accept non-negative integer `stockQuantity`.
- Product API responses expose stock quantity.
- `GET /api/v1/products` forces `availableOnly: true` for `COMMERCIAL` users.
- `CreateOrderResult` keeps the `unavailable_products` conflict shape and reports stock failures through `productIds`.
- Cart helpers gain stock-aware quantity normalization/capping while retaining reusable product-ID cart semantics.

## Test Plan

- Unit tests for stock validation, zero-stock availability rules, and stock-aware cart limits.
- Integration tests for:
  - Product creation/update with stock.
  - Zero-stock auto-disable and rejected re-enabling.
  - Commercial filtering of unavailable, zero-stock, and archived products.
  - Successful atomic stock deduction.
  - Insufficient-stock rollback with no partial order or deduction.
  - Automatic disablement when stock reaches zero.
  - Cancellation restoration and automatic re-enabling.
  - Concurrent create/cancel operations not double-deducting or restoring stock.
- E2E tests for:
  - Restocking and stock display in admin UI.
  - Quantity caps in commercial and manager order carts.
  - Products disappearing from the commercial catalogue at zero stock.
  - Stock conflict messaging preserving the current cart/form.
- Run `npm run lint`, `npm run test`, `npm run test:integration`, `npm run test:e2e`, and `npm run build`.

## Assumptions

- Iteration 7’s reusable identifier migration is applied first; Iteration 8 adds a follow-up migration.
- Existing products are initialized with `stockQuantity = 0` and `isAvailable = false`.
- Stock reservation occurs when an order is created, including manager-created orders.
- Stock restoration applies to every order status currently accepted by the existing cancellation workflow.
- No stock adjustment history or dedicated inventory ledger is added in this iteration.
