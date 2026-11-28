# Iteration 2 — Product Catalog Management & Consultation

## Summary

Build the complete product catalog management slice according to [docs/functionalities.md](../functionalities.md) and [docs/cahier-charge.md](../cahier-charge.md):
- Admin can create products with existing integer ID, name, unit price, availability status, and picture.
- Admin can edit products and toggle availability.
- Admin can upload pictures directly or provide an image link.
- Admin can search and filter the product catalog.
- Commercial users can consult the catalog (read-only) with search and filters, while remaining locked out of admin routes.

## Backend & Data Changes

- Utilize the existing `Product` model in `src/prisma/contract.prisma`:
  - `id`: manual positive integer `@id`.
  - `name`: String.
  - `price`: `NumericString(10, 2)`.
  - `pictureUrl`: String nullable.
  - `isAvailable`: Boolean default true.
  - `createdById`: Int nullable relation to `User`.
- No database migration needed as `Product` is already present in the schema.
- Add local static upload handler writing to `public/uploads/products/` with UUID/timestamp naming.
- Add product service layer (`src/lib/products/service.ts`, `validation.ts`, `types.ts`).

## REST API & Authorization

- `POST /api/v1/upload`: ADMIN only. Validates MIME type and file size (<= 5MB), writes to disk, returns public URL.
- `GET /api/v1/products`: Authenticated (Admin + Commercial). Query parameters: `search`, `available`, `limit`, `cursor`.
- `POST /api/v1/products`: ADMIN only. Validates manual integer ID, positive price, name; returns 201 or 409 if ID exists.
- `GET /api/v1/products/:id`: Authenticated. Returns single product or 404.
- `PATCH /api/v1/products/:id`: ADMIN only. Updates name, price, pictureUrl, or isAvailable. Returns 200 or 404.

## UI

- `/admin/produits`: Admin product management with creation/edit form, image upload & preview, search bar, availability filter, and product table with thumbnails.
- Top navigation for admin between `/admin/utilisateurs` and `/admin/produits`.
- `/commercial`: Catalog consultation for commercials with search, availability badges, and thumbnail cards.

## Testing & Verification

- Unit tests for product ID, price, and name validations.
- Integration tests for product service (creation, updates, duplicate ID 409, availability toggle, searching).
- Playwright E2E tests for the full flow: admin product creation with image, availability toggle, commercial catalog consultation, and access denial.
