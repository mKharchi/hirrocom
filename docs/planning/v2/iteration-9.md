# Iteration 9 — Pending Orders, Numéro de bon & Today/Earlier Order Sections

## Summary

Add the `PENDING` order workflow, `bonNumber`, and date-based order sections.

In the orders window used by `SUPERADMIN` and `STOCK_MANAGER`, show:

1. **Commandes d’aujourd’hui**
2. **Commandes antérieures**

Today is calculated using the `Africa/Algiers` calendar day. The shared admin board used by `ORDER_MANAGER` will receive the same behavior for consistency.

## Key Changes

- Add `PENDING` to `OrderStatus` and nullable `Order.bonNumber`.
- New orders default to `PENDING`.
- Manager-created orders may include an optional bon number:
  - omitted → `PENDING`;
  - valid bon number → directly `CONFIRMED`.
- Add confirmation through:
  - `PATCH /api/v1/orders/:id/confirm`;
  - `PATCH /api/v1/orders/:id/status` with `{ status: "CONFIRMED", bonNumber }`.
- Restrict confirmation to `SUPERADMIN` and `ORDER_MANAGER`.
- Validate trimmed bon numbers between 1 and 64 characters.
- Use compare-and-set confirmation and record `OrderStatusHistory`.
- Preserve stock reservation at creation; confirmation must not reserve stock again.
- Allow `SUPERADMIN` and `ORDER_MANAGER` to correct bon numbers on non-cancelled orders.
- Display `PENDING` and bon numbers throughout admin/commercial tables, cards, detail modals, search, and XLSX export.

## Today and Earlier Orders

- Update the orders listing service/API to support two result buckets:
  - `today`: orders created from the start of the current Algeria day;
  - `earlier`: orders created before that boundary.
- Use `Africa/Algiers` for all day boundaries and date filters.
- Sort both sections newest first.
- Render `Commandes d’aujourd’hui` first in `/admin/commandes` for `SUPERADMIN`, `STOCK_MANAGER`, and `ORDER_MANAGER`.
- Render `Commandes antérieures` below it with an independent `"Charger plus"` cursor.
- Preserve all active filters across both sections:
  - status;
  - commercial;
  - search;
  - wilaya;
  - from/to dates.
- Keep 30-second polling only while the tab is visible.
- After confirmation, status updates, cancellation, or bon-number edits, invalidate and refresh both sections without losing filters or open modal state.
- Apply the same bucketed presentation to `/commercial/commandes` to remain aligned with the V2 requirements.

## Interface Updates

- Admin order creation receives an optional `"Numéro de bon"` field.
- Pending orders expose `"Confirmer"` with a mandatory bon-number dialog.
- Commercial users see pending orders as active orders but cannot confirm or edit bon numbers.
- Admin and commercial order details show:
  - status;
  - bon number;
  - creation date;
  - customer and line details.
- Add `"N° de bon"` to the XLSX order sheet.
- Preserve `bonNumber = null` for legacy orders.

## Testing

- Unit tests for:
  - `PENDING` status and labels;
  - bon-number validation;
  - Algeria day-boundary calculations;
  - date bucket filtering;
  - XLSX export columns.

- Integration tests for:
  - default pending creation;
  - direct manager confirmation with a bon number;
  - authorization and compare-and-set conflicts;
  - status-history creation;
  - search by bon number;
  - today/earlier bucket boundaries around midnight in `Africa/Algiers`;
  - independent earlier-order pagination;
  - stock remaining unchanged during confirmation.

- E2E tests for:
  - pending order creation;
  - manager confirmation;
  - bon-number display/editing;
  - today’s orders appearing above earlier orders;
  - filters applying consistently to both sections;
  - loading more earlier orders without changing today’s section.

- Repair the carried-forward Iteration 8 test failures, then run:

```text
npm run lint
npm run test
npm run test:integration
npm run test:e2e
npm run build
```

## Scope Boundaries

- Universal cancellation for all statuses, including `PENDING` and `SHIPPED`, remains Iteration 10.
- Notifications remain Iteration 11.
- No notification or inventory-ledger work is added to this iteration.
