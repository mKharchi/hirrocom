# Iteration 7 — Reusable Usernames and Product References

## Summary

Revise `docs/planning/v2/iteration-7.md` and `docs/v2-requirements.md` to replace the current “archived identifiers remain reserved” rule.

- Do not create an `archived_users` table.
- Archived users retain their original row and foreign-key history, but release their login username.
- Product database IDs become permanent internal identities; managers use a separate reusable numeric product reference.

## Key Changes

- **Archived users**
  - Keep `User.username` unique.
  - Add nullable `archivedUsername`.
  - When a historically referenced user is archived, revoke sessions, copy the normalized username to `archivedUsername`, and replace `username` with a system-generated, collision-safe tombstone.
  - User creation and active-user username changes may reuse the released username.
  - Archived-user lists and historical order/status displays show `archivedUsername`, never the tombstone value.
  - Keep hard deletion for users without order or status-history references.

- **Products**
  - Change `Product.id` to an auto-generated, immutable internal primary key. Existing IDs remain unchanged and become the internal IDs for existing records.
  - Add a required positive integer `Product.reference`: the manager-facing product number.
  - Backfill existing product references from their current IDs.
  - Add `OrderItem.productReference`, backfilled from the related product, alongside the existing internal `productId`, `productName`, and `unitPrice` snapshots.
  - Enforce uniqueness of `reference` only for active products with a PostgreSQL partial unique index (`archivedAt IS NULL`).
  - Product creation accepts `reference` instead of a caller-supplied internal `id`; product reference is immutable after creation.
  - Archive products that have order items, retaining their internal ID and reference. A new active product may reuse that reference.
  - Hard-deleting an unused product also frees its reference.

- **API, UI, and documentation**
  - Keep product routes and order-cart relations keyed by internal `id`.
  - Expose `reference` in product DTOs, use it for numeric product search and all manager/commercial/history/export display, and label it “Référence” rather than “ID.”
  - Extend order-item DTOs with `productReference`; historical views must display this snapshot rather than the internal `productId`.
  - Update the Iteration 7 invariants, schema/migration plan, workflows, UI wording, and acceptance criteria.
  - Update FR-3 and related V2 requirements so they describe released usernames and reusable active-only product references.

## Migration and Tests

- Add a migration that:
  - Adds and backfills `archivedUsername`, `Product.reference`, and `OrderItem.productReference`.
  - Configures generated product IDs to continue above the highest existing ID.
  - Makes the new reference snapshot non-null and creates the active-only reference uniqueness index.
- Cover:
  - Archiving a referenced user releases the username, preserves audit display, rejects their login, and allows a replacement account to use the former username.
  - Existing product/order relationships remain valid after migration.
  - An archived product reference can be used by one new active product; two active products with the same reference conflict.
  - Historical orders and exports retain the original product reference, name, and price after a replacement product is created.
  - Unused users/products remain hard-deletable and immediately release their username/reference.

## Assumptions

- Product references remain positive integers, matching the current manager-entered product ID behavior.
- Internal product IDs are implementation details and are not shown as catalog identifiers.
- Product references cannot be edited after creation; creating a replacement product is the explicit reuse workflow.
