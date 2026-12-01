# Iteration 9 Progress

## Completed

- Added the `PENDING` order workflow, manager confirmation, and status history.
- Split admin and commercial order listings into Algiers-day and earlier-order sections.
- Added stock reservation and retained existing status-transition behavior.
- Iteration 9.5 replaced `bonNumber` with optional multiline `notes`, including
  the order APIs, manager/admin and commercial views, search, and XLSX export.
- Added a migration that renames the database column, preserving existing
  bon-number values as notes.

## Verification

The original Iteration 9 verification is historical. The updated Iteration 9.5
changes require a fresh validation run; database-backed integration and E2E
checks require `TEST_DATABASE_URL`.
