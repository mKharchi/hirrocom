# Iteration 9.5 — Free-Form Order Notes

## Summary

Replace the order's dedicated `bonNumber` field with an optional, multiline
`notes` field. Users can put the bon number, delivery remarks, or other relevant
order information in the same note. Notes are not required to create or confirm
an order.

## Decisions

- Replace the dedicated bon-number field; do not keep two separate fields.
- Allow an empty note when creating or confirming an order.
- Manager-created orders always start as `PENDING`, even when a note is entered.
  Confirmation remains an explicit action on the order.
- Preserve existing bon numbers by copying them into `notes` before removing
  `bonNumber`.
- Use a generously sized plain-text field and textarea. Enforce a documented
  application limit of 5,000 characters; trim surrounding whitespace while
  preserving meaningful line breaks.
- Keep current permissions for editing order details: `SUPERADMIN` and
  `ORDER_MANAGER` may edit notes on non-cancelled orders.

## Implementation Plan

### Data model and migration

- Replace nullable `Order.bonNumber` with nullable `Order.notes` in the Prisma
  contract.
- Add a versioned migration that renames the existing column to `notes`, which
  preserves every stored value without a copy/drop window. Verify the generated
  migration contains only the intended column rename.
- Emit the updated contract and ensure generated contract artifacts and the
  database migration agree. Existing orders without a bon number keep `notes`
  set to `null`.

### Validation and order workflow

- Replace bon-number validation with optional notes validation: accept
  multiline text, normalize surrounding whitespace, enforce the 5,000-character
  maximum, and treat blank input as no note.
- Update order creation, confirmation, status-change, and edit APIs to accept
  `notes` instead of `bonNumber`.
- Confirmation must succeed with no note. Keep the existing authorization,
  allowed status transitions, compare-and-set behavior, and status history.
- Remove the “note provided means immediately confirmed” behavior. Manager
  creation always creates a pending order; use the existing explicit
  confirmation action to confirm it.
- Retire the bon-number edit endpoint and provide the equivalent authorized
  notes-edit operation. Reject edits for cancelled orders as today.

### Admin and commercial interfaces

- Replace bon-number inputs with a labeled “Notes / remarques” textarea in
  manager order creation, confirmation, and order editing.
- Show notes in admin and commercial order lists and detail views, retaining
  line breaks and displaying a clear placeholder when no note exists.
- Keep note editing restricted to `SUPERADMIN` and `ORDER_MANAGER`; commercial
  users can view notes but cannot edit them.
- Update French validation, success, and error messages to refer to notes.

### Search and export

- Search orders by notes as well as the existing customer/order fields.
- Replace the XLSX “N° de bon” column with a “Notes / remarques” column and
  ensure multiline notes are exported as text.

### Documentation and tests

- Update `docs/v2-requirements.md`, `docs/planning/v2/iteration-9.md`, and
  `docs/planning/v2/progress.md` so they no longer describe `bonNumber` as an
  active field or mandatory confirmation data.
- Add/update tests for:
  - optional blank and multiline notes, trimming, and the maximum length;
  - order creation remaining `PENDING` whether notes are present or absent;
  - confirmation succeeding without notes and preserving existing permissions
    and status-history behavior;
  - note editing permissions and rejection for cancelled orders;
  - search and XLSX export using notes;
  - migration preserving existing bon-number values in notes.
- Update affected API and E2E tests for the renamed field and explicit
  confirmation flow.

## Acceptance Criteria

- A user can enter a bon number and additional remarks together in one
  multiline note.
- Orders can be created and confirmed with no note.
- Adding a note during manager creation never confirms the order implicitly.
- Existing bon-number values remain visible in the new notes field after
  migration.
- Notes are searchable, exportable, and visible in both admin and commercial
  order views, with editing limited to authorized managers.

## Verification

After implementation, run the project checks that cover the schema and order
workflow:

```text
npm run contract:emit
npm run lint
npm run test
npm run test:integration
npm run test:e2e
npm run build
```