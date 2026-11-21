# Iteration 3 — Order Creation, Preparation, and Shipment Handoff

## Summary

Build the order workflow described in [docs/functionalities.md](../functionalities.md) and [docs/cahier-charge.md](../cahier-charge.md):

- A commercial builds a cart from the available catalog, enters the real client's information, and submits the order once the client has confirmed it by phone/in person.
- Order creation locks in product names and unit prices as a historical snapshot and computes the total server-side.
- Any commercial can pick up a confirmed order from a shared queue and start preparing it (packing the box).
- The commercial marks the order ready once packed.
- At the end of the day, an admin marks all ready orders as picked up by the shipment company in one bulk action (or one at a time).
- Admin retains full visibility into every order, with filters, and can cancel an order before it ships.
- A commercial can cancel only their own order, and only before preparation starts.

Order status, delivery confirmation, and XLS export remain possible future iterations unless explicitly pulled into this one (see "Assumptions").

## Order status flow

```
CONFIRMED → PREPARING → READY → SHIPPED
     ↓            ↓
 CANCELLED   CANCELLED   (admin only once preparation has started)
```

- **CONFIRMED**: order just created; client has already agreed to it, so there is no separate draft/pending state.
- **PREPARING**: a commercial has claimed the order and is packing the box.
- **READY**: the box is packed and waiting for the shipment company.
- **SHIPPED**: the shipment company has picked it up (admin-triggered, individually or in bulk, at end of day).
- **CANCELLED**: terminal; allowed from `CONFIRMED` (the owning commercial or an admin) or from `PREPARING`/`READY` (admin only).

## Backend & Data Changes

- Update the `OrderStatus` enum in `src/prisma/contract.prisma`:
  - Remove `PENDING` (orders are created already confirmed by the client).
  - Add `PREPARING` and `READY`.
  - Keep `DELIVERED` in the enum for forward compatibility, but it is unused by this iteration's flow.
  - Final set: `CONFIRMED`, `PREPARING`, `READY`, `SHIPPED`, `DELIVERED`, `CANCELLED`.
  - Change `Order.status` default from `PENDING` to `CONFIRMED`.
- Add `productName: String` to `OrderItem`, captured at creation time, so historical lines stay accurate if a product is renamed later (price snapshot already exists via `unitPrice`).
- Add `preparedById: Int?` (nullable relation to `User`) on `Order`, set when a commercial claims it for preparation. Enables "who is preparing this" visibility for admins.
- Run a new migration for the enum change, the new default, and the two new columns. No existing order rows exist yet, so this is a safe, non-destructive change.
- Add an order service layer: `src/lib/orders/service.ts`, `validation.ts`, `types.ts`, mirroring the existing product service structure.
- Order creation and status transitions run inside a single database transaction:
  - Creation: validate every requested product is `isAvailable`, re-read its current `price` and `name`, compute line totals and the order total server-side (never trust client-submitted totals), insert `Order` + `OrderItem[]` together.
  - Transition: use a conditional update (`WHERE id = ? AND status = '<expected previous status>'`) so two commercials cannot both claim the same order, and a stale client cannot apply an outdated transition. A `0`-row update means the order already moved; return `409`.

## REST API & Authorization

- `POST /api/v1/orders` — Commercial only.
  - Body: `{ items: [{ productId, quantity }], customerName, customerPhone, wilaya, commune }`.
  - Validates: at least one item, integer quantity > 0 per item, no duplicate `productId`, every product exists and `isAvailable`.
  - Computes unit prices/snapshot names and the total from current product data; ignores any client-sent price/total.
  - Creates the order as `CONFIRMED` with `commercialId` set to the authenticated user.
  - Returns `201` with the created order (including items), or `422` for validation failures, `409` if a referenced product became unavailable between catalog load and submit.
- `GET /api/v1/orders` — Authenticated.
  - Commercial: returns only their own orders (`commercialId = self`).
  - Admin: returns all orders.
  - Query params: `status`, `commercial` (admin only), `search` (client name/phone), `wilaya`, `limit`, `cursor`.
- `GET /api/v1/orders/:id` — Authenticated.
  - Commercial: `404` unless the order is their own.
  - Admin: any order.
  - Returns full detail: items with snapshot name/price/quantity, client info, total, status, commercial, prepared-by, timestamps.
- `PATCH /api/v1/orders/:id/claim` — Commercial only. `CONFIRMED → PREPARING`, sets `preparedById` to self. `409` if not currently `CONFIRMED`.
- `PATCH /api/v1/orders/:id/ready` — Commercial only, and only the one who claimed it (`preparedById = self`). `PREPARING → READY`. `409`/`403` otherwise.
- `PATCH /api/v1/orders/:id/cancel` — `CONFIRMED → CANCELLED`: owning commercial or admin. `PREPARING`/`READY → CANCELLED`: admin only.
- `PATCH /api/v1/orders/:id/ship` — Admin only. `READY → SHIPPED`.
- `POST /api/v1/orders/ship-ready` — Admin only. Bulk end-of-day action: moves every `READY` order to `SHIPPED` in one transaction; returns the count and list of shipped order IDs.
- `GET /api/v1/orders/export` — Admin only. Accepts the same filters as `GET /api/v1/orders` (`status`, `commercial`, `search`, `wilaya`, date range) and streams back an `.xlsx` file of the matching orders (one row per order: id, date, client name/phone/wilaya/commune, commercial, preparer, total, status; a second sheet or expanded rows for line items is a nice-to-have, not required).

All transition endpoints reuse the existing `requireCurrentUser`/`requireAdmin` guards and centralize the conditional-update logic in the order service, matching the project's existing pattern of no client-side-only authorization.

## UI

- `/commercial`:
  - Catalog gains "Add to cart" per available product with a quantity stepper.
  - A persistent cart panel/drawer: line items, quantities (editable), remove, running subtotal/total.
  - "Passer la commande" opens the client form: full name, phone, wilaya, commune — all required — then submits `POST /api/v1/orders`.
  - Confirmation view after submission, then redirect to the commercial's order list.
- `/commercial/commandes` (new): the commercial's own orders.
  - List with status badge, client name, total, date; filter by status.
  - Order detail: items, client info, total, and the relevant action button depending on status (`Préparer`, `Marquer prête`, `Annuler` while `CONFIRMED`).
  - A shared "File d'attente" view of all `CONFIRMED` orders (not just the viewer's own) so any commercial can claim one with `Préparer`.
- `/admin/commandes` (new):
  - Table of all orders: client, commercial, preparer, total, status, date.
  - Filters: status, commercial, date range, client name/phone, wilaya.
  - Detail view mirrors the commercial's, plus admin actions: `Annuler` (any pre-ship status) and `Expédier` on `READY` orders.
  - "Expédier toutes les commandes prêtes" bulk button invoking `POST /api/v1/orders/ship-ready`, with a confirmation step and a summary of how many orders were shipped.
  - "Exporter (XLS)" button that calls `GET /api/v1/orders/export` with the currently applied filters and downloads the resulting file.
  - Top nav extended with a third link alongside `Utilisateurs` and `Catalogue Produits`.

## Testing & Verification

- Unit tests: order validation schema (items, quantities, client fields), total/line computation, status-transition legality matrix.
- Integration tests: order creation with price/name snapshotting, rejection of unavailable products, duplicate-claim race returning `409`, role-scoped listing (commercial sees only their own, admin sees all), cancel permissions per status/role, bulk ship-ready, export respects the same filters as the list endpoint.
- Playwright E2E: full happy path — commercial builds a cart, submits an order with client info, claims it, marks it ready; admin sees it in `READY`, ships it (individually and via bulk), then exports the filtered order list; a second commercial is denied preparing an order already claimed by someone else; a commercial is denied accessing another commercial's order detail.

## Assumptions

Confirmed:

1. **Order creation = confirmation.** The client's confirmation happens by phone/in person before the commercial submits the order; there is no separate "draft" or "pending client confirmation" state in the app.
2. **Shared preparation queue — confirmed.** Any commercial, not only the order's creator, can claim and prepare a `CONFIRMED` order.
3. **Admin owns the shipment handoff — confirmed.** Marking orders `SHIPPED` (individually or in bulk) is an admin-only action.
4. **No delivery/returned tracking yet.** `SHIPPED` is the last state this iteration produces; `DELIVERED` stays in the enum for a future iteration but is not reachable yet.
5. **Wilaya/commune stay free text**, consistent with the current `Order` model; a reference dropdown list is a possible future enhancement, not required now.
6. **XLS/XLSX export — confirmed in scope for iteration 3.** `GET /api/v1/orders/export` (admin only) and the admin UI export button are included, not deferred.

## Dependencies to add

- An `.xlsx` writer such as `exceljs` (streams well and supports column formatting) for the export endpoint. To be confirmed/chosen during implementation; no package is added yet by this planning step.

## Next step

All assumptions above are confirmed. Implementation can proceed in this order: schema/migration → order service + validation → API routes (including export) → commercial cart/order UI → admin order console + bulk ship action + export button → tests.
