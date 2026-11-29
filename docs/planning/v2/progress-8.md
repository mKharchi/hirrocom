# Iteration 8 Progress

## Completed

- Added `Product.stockQuantity` to the Prisma contract, generated contract files, and the `product_stock_quantity` migration. The migration initializes legacy products at zero stock and disables their sale availability.
- Added stock quantity to product DTOs, validation, create/update APIs, and the product-management form/table/card displays.
- Restricted commercial product API and SSR catalogue reads to active, available, positive-stock products.
- Added stock display and client-side quantity caps to the commercial catalogue, manager catalogue, and cart controls.
- Implemented transactional order stock reservation with conditional decrements, zero-stock auto-disablement, and `409` unavailable-product responses.
- Refactored cancellation to restore stock and write status history within one transaction, with automatic re-enablement only for products restored from zero.
- Added explicit remaining-stock maximums to order-form quantity controls and a regression test proving multi-unit reservations decrement stock correctly (5 → 2 → 0).
- Verified `npx tsc --noEmit` and `npm run lint` (one pre-existing unused-import warning).

## Verification Notes

- `npm run test` currently has one unrelated failing assertion in `tests/unit/order-export.test.ts`: the test expects a pre-Iteration-7 XLSX column index and receives the unit-price column after the product-reference column was added.
- `npm run test:integration` applies the stock migration successfully. Four baseline failures remain: two Iteration-7 reusable-identifier fixture assumptions in `auth-service.test.ts`, one missing `productReference` assertion in `order-service.test.ts`, and the pre-existing `markOrderReady()` preparer-authorization defect.
- Production build is blocked in the sandbox because Turbopack cannot create its local IPC socket; no application compile error was reported before that environment failure.
