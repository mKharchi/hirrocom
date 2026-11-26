# Iteration 6 — Manager Order-Creation Catalogue Plan

## Purpose

Replace the current manager/superadmin order-creation modal’s compact product selector with a catalogue-and-cart workflow. The goal is to make manager-created orders use the same clear product-selection model as the commercial catalogue, while preserving the existing server-side price, availability, commercial-assignment, and validation rules.

This document is a plan only. Do not implement this iteration until it is approved.

## Current state

`src/app/admin/commandes/orders-panel.tsx` contains `ManagerOrderCreateForm` inside the “Nouvelle commande” modal. It currently:

- loads products on demand from `GET /api/v1/products?limit=200`;
- lists products in a scrollable compact selector;
- lets the operator add and adjust product quantities inline;
- requires a selected commercial for manager-created orders;
- posts the selected `{ productId, quantity }` lines to `POST /api/v1/orders`.

The server already recalculates prices and validates product availability. The UI must not replace or weaken those controls.

## Locked decisions

1. **Scope:** the new catalogue/cart experience is for `SUPERADMIN` and `ORDER_MANAGER`, because they are the approved manager order creators. `STOCK_MANAGER` retains no order-creation access.
2. **Commercial assignment:** manager-created orders must still select one valid `COMMERCIAL` before submission.
3. **Product source:** only available products are selectable; product name, image, and displayed price come from the authenticated product endpoint.
4. **Cart action:** each catalogue item gets a small icon-only add-to-cart button at the card’s upper-right corner. It must have an accessible `aria-label` and `title`, for example `Ajouter Café Arabica au panier`.
5. **Quantity behavior:** pressing the add button adds one line or increments an existing line. Quantity controls live in the cart, not as a text control over every product card.
6. **Server authority:** client prices, totals, and availability remain preview-only. `POST /api/v1/orders` is the sole authority for product snapshots and total amounts.

## Proposed user experience

### Desktop and medium screens

Use a wider modal or dedicated order-creation panel with two columns:

- **Left:** responsive catalogue grid of available products.
- **Right:** sticky cart panel containing selected lines, quantity controls, live subtotal preview, commercial selector, customer/delivery form, and submit button.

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
- selected commercial;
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
6. Keep the selected commercial and customer fields visible without requiring the user to scroll through an entire product list first.
7. Preserve the existing `onSuccess` behavior: close modal, refresh/invalidate the order list, preserve surrounding list filters.

Acceptance:

- Superadmin and order manager can select products exclusively through cards and add them to a cart.
- Adding the same product increments its quantity.
- Removing the last quantity removes the cart line.
- Stock managers cannot open the creation workflow.

### Phase 3 — Form, pricing preview, and errors

Tasks:

1. Use client-side product prices only for a clearly labelled preview subtotal.
2. Do not send any price or total fields in the API request.
3. Require commercial, customer name, phone, wilaya, commune, and at least one cart line before submitting.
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

#### Component/E2E tests

Cover:

1. Superadmin and order manager can open the manager order creator.
2. Stock manager cannot see or access it.
3. Product add icon exposes an accessible name.
4. Adding products updates cart count and quantity.
5. Submission requires a commercial and cart item.
6. Successful creation assigns the chosen commercial and appears in its own order list.
7. A mocked unavailable-product conflict preserves the form/cart and displays an error.
8. Small-screen layout keeps both catalogue and cart reachable.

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
- server-side recalculation and invalid-commercial rejection.

## Out of scope

- Changes to the existing commercial catalogue/cart flow unless reusable extraction is explicitly approved.
- Discounts for manager-created orders unless product requirements are expanded.
- Product search, categories, filters, or pagination beyond the existing product endpoint limit.
- Persistent carts across sessions.
- Changes to manager order authorization or server-side pricing rules.
