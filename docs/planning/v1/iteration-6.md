# Iteration 6 — Manager Order-Creation Catalogue Plan

## Purpose

Replace the current manager/superadmin order-creation modal’s compact product selector with a catalogue-and-cart workflow. The goal is to make manager-created orders use the same clear product-selection model as the commercial catalogue, while preserving server-side price, availability, and validation rules, and allowing a `SUPERADMIN` to take direct responsibility for orders they create without having to assign a `COMMERCIAL`.

This document is a plan only. Do not implement this iteration until it is approved.

## Current state

`src/app/admin/commandes/orders-panel.tsx` contains `ManagerOrderCreateForm` inside the “Nouvelle commande” modal. It currently:

- loads products on demand from `GET /api/v1/products?limit=200`;
- lists products in a scrollable compact selector;
- lets the operator add and adjust product quantities inline;
- requires a selected `COMMERCIAL` for all non-commercial order creators (including `SUPERADMIN`) in both `ManagerOrderCreateForm` and `POST /api/v1/orders`;
- posts the selected `{ productId, quantity }` lines to `POST /api/v1/orders`.

The server already recalculates prices and validates product availability. The UI must not replace or weaken those controls.

## Locked decisions

1. **Scope:** the new catalogue/cart experience is for `SUPERADMIN` and `ORDER_MANAGER`, because they are the approved manager order creators. `STOCK_MANAGER` retains no order-creation access.
2. **Commercial assignment:**
   - `ORDER_MANAGER`-created orders must still select one valid `COMMERCIAL` before submission.
   - `SUPERADMIN`-created orders do **not** require a `COMMERCIAL`: when no commercial is selected, the `SUPERADMIN` themselves is assigned as the order’s responsible owner (`commercialId = user.id`). A `SUPERADMIN` may still optionally select an existing `COMMERCIAL` if they want to delegate the order.
3. **Product source:** only available products are selectable; product name, image, and displayed price come from the authenticated product endpoint.
4. **Cart action:** each catalogue item gets a small icon-only add-to-cart button at the card’s upper-right corner. It must have an accessible `aria-label` and `title`, for example `Ajouter Café Arabica au panier`.
5. **Quantity behavior:** pressing the add button adds one line or increments an existing line. Quantity controls live in the cart, not as a text control over every product card.
6. **Server authority:** client prices, totals, and availability remain preview-only. `POST /api/v1/orders` is the sole authority for product snapshots, responsible owner resolution, and total amounts.

## Superadmin self-ownership (no commercial required)

When a `SUPERADMIN` adds an order, they do not need a `COMMERCIAL` to be in charge of it because the superadmin themselves takes responsibility for the order.

### Database and domain model

- `Order.commercialId` in `src/prisma/contract.prisma` references `User.id` (`@relation("CommercialOrders")`). Since a `SUPERADMIN` is a `User` row, assigning `commercialId = superadmin.id` requires **no schema or migration change**.
- Existing relations (`order.commercial`), queries (`listOrders`, `reloadOrder`), and Excel export (`src/lib/orders/export.ts`) read `id`, `name`, and `username` from the linked `User` record, so superadmin-owned orders continue to work across read/export paths.

### API and validation rules (`POST /api/v1/orders` & `src/lib/orders/validation.ts`)

- `createOrderSchema` already marks `commercialId` as optional.
- In `src/app/api/v1/orders/route.ts` (`POST`):
  - `COMMERCIAL`: `commercialId` is always `user.id` (unchanged).
  - `SUPERADMIN`:
    - If `input.commercialId` is omitted (or equals `user.id`), resolve `commercialId = user.id` without raising a `422` error.
    - If `input.commercialId` is provided and differs from `user.id`, verify that the referenced user exists and has `role === "COMMERCIAL"`; otherwise return `422` (`Le commercial responsable est invalide.`).
  - `ORDER_MANAGER`: `input.commercialId` remains mandatory and must reference an existing `COMMERCIAL` user (`422` otherwise).
- `GET /api/v1/orders` continues to grant `SUPERADMIN`, `ORDER_MANAGER`, and `STOCK_MANAGER` full visibility (`canReadAllOrders`), while `COMMERCIAL` users only see orders where `commercialId === user.id` (so superadmin-owned orders never leak into a commercial’s private list).

### Admin UI handling (`src/app/admin/commandes/page.tsx` & `orders-panel.tsx`)

- **Creation form (`ManagerOrderCreateForm`):**
  - When `userRole === "SUPERADMIN"`, the responsible-user `<select>` is **not `required`** and defaults to self-assignment (for example: `"Moi-même (Superadmin)"` as the default `""` option, while still listing available commercials if the superadmin wants to assign someone else).
  - Client-side validation must allow submitting without picking a commercial when `userRole === "SUPERADMIN"`, and omit `commercialId` (or send `undefined`) so the server assigns `user.id`.
  - When `userRole === "ORDER_MANAGER"`, keep the commercial `<select>` required and enforce choosing a valid commercial.
- **Order table, cards, detail modal, and filters:**
  - Display `"Responsable"` (or `"Commercial / Responsable"`) consistently where `order.commercial?.name` is shown, so a superadmin name reads naturally alongside commercial names.
  - Ensure the owner filter in `src/app/admin/commandes/page.tsx` / `orders-panel.tsx` includes `SUPERADMIN` users (or users who can own orders) alongside `COMMERCIAL` users so orders created by a superadmin for themselves can also be filtered in the admin dashboard.

## Proposed user experience

### Desktop and medium screens

Use a wider modal or dedicated order-creation panel with two columns:

- **Left:** responsive catalogue grid of available products.
- **Right:** sticky cart panel containing selected lines, quantity controls, live subtotal preview, responsible owner selector (required commercial for `ORDER_MANAGER`; optional / defaults to self for `SUPERADMIN`), customer/delivery form, and submit button.

Catalogue cards should reuse the visual patterns in `CommercialCatalog`:

- product image or placeholder;
- name;
- price;
- compact availability context if relevant;
- icon-only circular add-to-cart button at the top-right.

The cart panel should display:

- cart count;
- product thumbnail/name/unit price;
- `−`, quantity, `+`, and remove controls;
- calculated client-side preview subtotal only;
- selected commercial (required for `ORDER_MANAGER`) or self-assigned superadmin default (`Moi-même (Superadmin)`, with optional commercial delegation for `SUPERADMIN`);
- customer name, phone, wilaya, commune;
- creation errors without clearing valid form/cart content.

### Small screens

Use one-column layout:

- catalogue first;
- cart panel immediately after it or pinned as a bottom summary button that opens a cart sheet;
- preserve keyboard accessibility and avoid an overlay that traps the operator without a visible close action.

A simple stacked catalogue then cart is acceptable for the first release if it avoids a fragile mobile drawer.

## Implementation sequence

### Phase 1 — Extract reusable cart and product-card primitives

**Suggested files:**

- New `src/app/components/order-catalogue.tsx`
- New `src/app/components/order-cart.tsx`
- New `src/app/components/add-to-cart-button.tsx`
- Optional shared cart types in `src/lib/orders/cart.ts`

Tasks:

1. Extract a pure cart-line type `{ productId, quantity }` and helpers for increment, decrement, remove, and product line lookup.
2. Build an `OrderCatalogue` that accepts safe product data, a cart state, and `onAdd(productId)`.
3. Build reusable product cards with image fallback, product name, price, and icon-only add button.
4. Use a native button with `type="button"`, `aria-label`, `title`, and disabled state when a product is unavailable.
5. Ensure button icon is decorative (`aria-hidden="true"`); its text alternative comes from the button label.

Acceptance:

- No product card submits the form accidentally.
- Keyboard users can add a product with Tab + Enter/Space.
- A screen reader receives a meaningful add-to-cart label.

### Phase 2 — Replace the manager compact selector

**Files:**

- `src/app/admin/commandes/orders-panel.tsx`
- New shared components from Phase 1

Tasks:

1. Replace `ManagerOrderCreateForm`’s “Charger les produits” selector with the catalogue component.
2. Load products when the create modal opens, not after an extra click; provide loading, empty, and retry states.
3. Keep only `isAvailable === true` products selectable.
4. Move all quantity controls into the cart component.
5. Add a cart count near the cart heading and product cards’ add button feedback (for example, disabled only while the click is being processed, then normal for repeated increments).
6. Keep the responsible owner selector (required `COMMERCIAL` for `ORDER_MANAGER`, optional with self-assignment default for `SUPERADMIN`) and customer fields visible without requiring the user to scroll through an entire product list first.
7. Preserve the existing `onSuccess` behavior: close modal, refresh/invalidate the order list, preserve surrounding list filters.
8. Update `POST /api/v1/orders` (`src/app/api/v1/orders/route.ts`) so `SUPERADMIN` requests without `commercialId` (or targeting `user.id`) resolve `commercialId = user.id` instead of returning `422`, while invalid explicit `commercialId` values still return `422` and `ORDER_MANAGER` still requires a valid `COMMERCIAL`.

Acceptance:

- Superadmin and order manager can select products exclusively through cards and add them to a cart.
- Adding the same product increments its quantity.
- Removing the last quantity removes the cart line.
- Stock managers cannot open the creation workflow.
- Superadmin can create an order without selecting a commercial, and becomes the responsible owner of that order.

### Phase 3 — Form, pricing preview, and errors

Tasks:

1. Use client-side product prices only for a clearly labelled preview subtotal.
2. Do not send any price or total fields in the API request.
3. Require customer name, phone, wilaya, commune, and at least one cart line before submitting; require a selected commercial for `ORDER_MANAGER`, while allowing `SUPERADMIN` to submit without selecting a commercial (defaulting to self).
4. Disable submit while the request is pending.
5. On `409 unavailable_products`, keep all entered form data and cart lines; display the returned affected-product context if available and refetch products.
6. On `422` invalid commercial, keep the cart/form and prompt the operator to choose a valid commercial.
7. On success, show confirmation and reset state only after the server accepts the order.

Acceptance:

- Browser request editing cannot alter product prices or totals.
- An unavailable product never results in a partial order.
- Validation errors do not erase work.

### Phase 4 — Styling and responsiveness

**Files:** `src/app/globals.css` and/or a component-scoped style module.

Tasks:

1. Add `manager-order-layout`, `manager-order-catalogue`, `manager-cart-panel`, and `catalogue-add-button` styles.
2. Use a two-column layout at widths where the modal has enough room; stack at small viewport widths.
3. Position the add-to-cart button absolutely in the product-card top-right without obscuring the product image or name.
4. Use the project’s existing colour tokens, focus styles, border radius, and card shadows.
5. Avoid fixed viewport heights that could hide cart submit controls on mobile.

Acceptance:

- No horizontal overflow at 320px width.
- The cart remains reachable and usable with long product names.
- Focus indicators remain visible against product images and coloured buttons.

### Phase 5 — Tests

#### Unit tests

Add pure cart helper tests covering:

- add new product;
- add existing product increments quantity;
- decrement from 1 removes line;
- remove a line;
- invalid quantities normalize safely;
- preview subtotal calculation uses only selected product data.

#### Integration & Component/E2E tests

Cover:

1. Superadmin and order manager can open the manager order creator.
2. Stock manager cannot see or access it.
3. Product add icon exposes an accessible name.
4. Adding products updates cart count and quantity.
5. Order manager submission requires a commercial and cart item (`422` / form validation if omitted).
6. Superadmin submission succeeds without selecting a commercial: `POST /api/v1/orders` returns `201`, assigns `commercialId = superadmin.id`, displays the superadmin as the responsible owner in the admin order list/detail, and does not expose the order in commercials’ own order lists.
7. Superadmin specifying a valid commercial assigns that commercial (`201`), while specifying a non-existent or non-commercial user ID (other than self) returns `422`.
8. A mocked unavailable-product conflict preserves the form/cart and displays an error.
9. Small-screen layout keeps both catalogue and cart reachable.

### Phase 6 — Verification

Run:

```text
npm run lint
npm run test
npm run test:integration
npm run test:e2e
npm run build
```

Manually verify in a safe environment:

- desktop and medium modal layout;
- small-screen stacking;
- product image fallback;
- keyboard-only add/remove/submit flow;
- screen-reader labels for icon-only controls;
- superadmin creating an order without selecting a commercial (showing superadmin as responsible owner);
- server-side recalculation and invalid-commercial rejection.

## Out of scope

- Changes to the existing commercial catalogue/cart flow unless reusable extraction is explicitly approved.
- Discounts for manager-created orders unless product requirements are expanded.
- Product search, categories, filters, or pagination beyond the existing product endpoint limit.
- Persistent carts across sessions.
- Changes to server-side pricing rules or `ORDER_MANAGER` commercial-assignment requirements (`ORDER_MANAGER` must still assign a valid `COMMERCIAL`).
