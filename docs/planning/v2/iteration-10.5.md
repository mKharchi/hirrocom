# Iteration 10.5 — Post-Shipment Cancellation and Carrier Returns

## Summary

Track the case where a customer cancels an order after it has been handed to
the delivery company. The order must not be recorded as an ordinary
pre-shipment cancellation: first mark it **Annulée après expédition**, then
mark it **Retournée** when the carrier physically brings the parcel back.
Receiving the parcel is also the point where returned items can be inspected
and any sellable quantities restored to stock.

This is distinct from Iteration 10's product exchange workflow. A carrier
return does not create replacement lines, restart the order, or implicitly
re-ship it.

## Statuses and lifecycle

- Add `CANCELLED_AFTER_SHIPMENT` with the French label **Annulée après
  expédition**.
- Add `RETURNED` with the French label **Retournée**.
- Add the lifecycle:

  ```text
  SHIPPED → CANCELLED_AFTER_SHIPMENT → RETURNED
  ```

- `SHIPPED → CANCELLED_AFTER_SHIPMENT` records that the client cancelled or
  refused the parcel after dispatch. The application records this action when
  staff learn of the client's decision; it does not imply the package is back
  in Hirrocom's possession.
- `CANCELLED_AFTER_SHIPMENT → RETURNED` is allowed only once the parcel has
  physically arrived back. The actor records receipt, notifies the status
  history, and completes the return inspection/restock step.
- `CANCELLED_AFTER_SHIPMENT` and `RETURNED` are terminal for this iteration.
  They cannot be exchanged, confirmed, prepared, shipped, or cancelled again.
- Keep `CANCELLED` for cancellations before shipment. Do not silently rewrite
  historical `CANCELLED` rows: their original timing cannot be inferred.
- `DELIVERED` remains on the existing exchange/return-after-delivery path and
  is out of scope here. A delivered-order customer return must not be recorded
  as a carrier-undelivered return.

## Business rules

- Customer cancellation after dispatch does **not** immediately restore stock;
  the parcel may still be in transit and unavailable for sale.
- On carrier receipt, staff inspect the returned quantities. Restore only
  sellable units, only for non-archived products, and only once. Damaged,
  missing, or otherwise unsellable units remain out of available stock.
- Preserve the original order ID, customer, commercial owner, creation time,
  item snapshots, totals, and previous status history. Do not delete the order
  or convert it into an exchange.
- Record who reported the client's cancellation, who received/inspected the
  parcel, timestamps, item quantities, sellable quantities, and any reason or
  internal note. Avoid storing unnecessary customer-sensitive details.
- The shipment return does not automatically refund money or create a new
  order; financial settlement remains external, as with Iteration 10 exchanges.

## Backend and data changes

- Add the two statuses to `OrderStatus`, the status metadata/labels, and the
  database check constraints. Generate the contract and add a versioned
  migration; retain existing statuses and rows without rewriting history.
- Add a return-receipt audit record linked to the order. It should capture the
  receiving actor and time, and item-level returned/sellable quantities. Keep
  this separate from `OrderExchange`, which represents replacement activity.
- Implement a customer-cancellation-after-shipment operation that accepts only
  `SHIPPED`, uses a conditional update/transaction, and records
  `SHIPPED → CANCELLED_AFTER_SHIPMENT` in `OrderStatusHistory`.
- Implement a receive-return operation that accepts only
  `CANCELLED_AFTER_SHIPMENT`, validates returned quantities against the
  order's snapshotted lines, records inspection details, updates stock for
  sellable items, and transitions to `RETURNED` atomically.
- Guard against duplicate/concurrent receipt: a stale second request must
  return `409` and must not add stock or create a second receipt record.
- Archived products must never be re-enabled or restocked into active
  inventory. Product availability must follow existing zero-stock and
  archival rules.
- Preserve a clean distinction between `CANCELLED` stock release for
  pre-shipment cancellation and post-shipment return restocking. Reuse shared
  safe stock-update helpers where possible, but do not reuse exchange behavior
  that resets an order to `PENDING`.

## API and authorization

- Add a dedicated endpoint to record the client's post-shipment cancellation
  (suggested: `PATCH /api/v1/orders/:id/cancel-after-shipment`). Restrict it to
  `SUPERADMIN`, `ORDER_MANAGER`, `STOCK_MANAGER`, and the owning `COMMERCIAL`,
  consistent with Iteration 10's cancellation permissions. A commercial may
  only act on their own order.
- Add an endpoint to receive/inspect the carrier return (suggested:
  `POST /api/v1/orders/:id/receive-return`). Restrict it to
  `SUPERADMIN`, `ORDER_MANAGER`, and `STOCK_MANAGER`; a commercial cannot
  declare inventory received or sellable.
- Return `404` for inaccessible/missing orders, `403` for unauthorized roles,
  `409` for invalid or stale transitions, and `422` for malformed quantities.
- Validate all input on the server. Never trust client-supplied product IDs,
  item names, prices, or totals in place of the order's stored line snapshots.

## UI and reporting

- Show **Annulée après expédition** and **Retournée** distinctly in admin and
  commercial order boards, detail views, filters, status metadata, and exports.
- On eligible `SHIPPED` orders, expose a clearly named action to record the
  client's cancellation/refusal. Do not label it simply **Annuler**, which
  could be confused with a pre-shipment cancellation.
- On `CANCELLED_AFTER_SHIPMENT` orders, expose a manager-only **Réceptionner le
  retour** flow to enter received and sellable quantities per order line, plus
  an optional internal note. Show a review/confirmation step before committing
  stock changes.
- Show return receipt/inspection history in order details. Commercials may
  view relevant status/history but cannot edit inspection or stock decisions.
- Keep terminal orders visible and filterable; do not make returned orders
  disappear from historical order lists.

## Tests and acceptance criteria

- Unit test status labels/order, permitted transitions, input validation, and
  returned-versus-sellable quantity constraints.
- Integration test:
  - `SHIPPED → CANCELLED_AFTER_SHIPMENT → RETURNED` succeeds and records both
    actors/transitions;
  - attempting to cancel before shipment still produces ordinary `CANCELLED`;
  - cancellation after shipment does not restock;
  - only inspected sellable quantities are restocked;
  - archived products are not re-enabled;
  - repeated receipt, invalid quantities, wrong starting status, and
    concurrent receipt do not double-restock;
  - authorization and commercial ownership are enforced;
  - order ID, original lines/totals, and historical timestamps remain intact.
- E2E test the cancellation and carrier-receipt flows from the authorized
  order boards, including the confirmation UI, status labels, filters, and
  read-only commercial history.
- Acceptance: the order visibly progresses from shipped, to
  **Annulée après expédition** when the client cancels, to **Retournée** only
  after the carrier brings it back; inventory changes exactly once and only
  for sellable returned items.
- Verify contract generation, lint, unit/integration/E2E tests, and production
  build. Record results in `docs/planning/v2/progress.md`.

## Open decisions before implementation

- Confirm whether the customer cancellation is entered by the owning
  commercial or only by a manager. This plan follows Iteration 10's ownership
  permissions for cancellation and reserves physical receipt/inspection for
  managers.
- Confirm whether every returned line must be accounted for at receipt, or
  whether partial parcel receipts are allowed. The initial recommendation is a
  single complete-parcel receipt with per-line quantities; partial receipts
  require multiple receipt records and a separate partially-returned state.
- Confirm whether a later re-sale should create a new order. This plan assumes
  it does; `RETURNED` remains terminal and the original order is not reopened.
