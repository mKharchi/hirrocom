# Iteration 7 (V2.1) — Superadmin User CRUD & Product Update/Delete (Hybrid Archiving)

## Summary

Deliver the first V2 implementation slice defined in [v2-requirements.md](../v2-requirements.md) (`FR-3A` and `FR-3B`):

- Give `SUPERADMIN` complete **User Management CRUD** across all 5 roles (`SUPERADMIN`, `PRODUCT_MANAGER`, `ORDER_MANAGER`, `STOCK_MANAGER`, `COMMERCIAL`), including editing (`name`, `username`, `role`, optional password reset) and hybrid deletion/archiving.
- Give `SUPERADMIN` and `PRODUCT_MANAGER` **Product Deletion/Archiving** alongside existing product editing on `/admin/produits` and `PATCH /api/v1/products/[id]`.
- Preserve historical referential integrity across `Order`, `OrderItem`, and `OrderStatusHistory` by hard-deleting unused records and soft-archiving records with historical order/audit references.
- Exclude archived users from login, active sessions, default user lists, and commercial order-owner selectors; exclude archived products from active product listings, commercial catalogs, and new orders.

---

## Locked Decisions

1. **Archived visibility & one-way archival**: `/admin/utilisateurs` includes an `"Afficher les comptes archivés"` toggle showing archived users as read-only with an `"Archivé"` badge; unarchiving/reactivation is out of scope for Iteration 7.
2. **Identifier reservation on archive**: Soft-archived users keep `User.username` reserved (`409` on reuse) and soft-archived products keep manual `Product.id` reserved (`409` on reuse) so historical audit logs and IDs stay unambiguous. Hard-deleted records free their `username` / `id`.
3. **Product image upload**: Keep the existing Cloudinary upload workflow in `src/app/admin/produits/products-panel.tsx` (`pictureUrl` remains optional).
4. **Compatibility of `SafeUser`**: Keep `SafeUser` (`{ id, username, name, role }`) unchanged for sessions and permission helpers; introduce `ManagedUser` (`SafeUser & { isActive: boolean; archivedAt: Date | null; createdAt: Date }`) for user-management lists and mutations.
5. **Session revocation**: Changing a user's `role` or `password`, or archiving a user, immediately deletes all active `Session` rows for that user.

---

## Database & Migration Changes

### Schema (`src/prisma/contract.prisma`)

Add soft-archive columns and supporting indexes to `User` and `Product`:

```prisma
model User {
  id              Int                  @id @default(autoincrement())
  username        String               @unique
  passwordHash    String
  name            String
  role            UserRole             @default(COMMERCIAL)
  isActive        Boolean              @default(true)
  archivedAt      DateTime?
  createdById     Int?
  // ... existing relations ...

  @@index([role, isActive])
}

model Product {
  id          Int         @id
  name        String
  pictureUrl  String?
  price       NumericString(10, 2)
  isAvailable Boolean     @default(true)
  archivedAt  DateTime?
  createdById Int?
  // ... existing relations ...

  @@index([isAvailable, archivedAt])
}
```

### Migration Workflow (Prisma 8)

1. Edit `src/prisma/contract.prisma`.
2. Regenerate contract files: `npm run contract:emit`.
3. Generate migration package: `npx prisma migration plan --name hybrid_user_product_archiving`.
4. Verify the planned operations are purely additive (`User.isActive` default `true`, `User.archivedAt` nullable, `Product.archivedAt` nullable, plus indexes) with no destructive loss on existing rows.
5. Apply to dev DB (`npx prisma db migrate` + `npx prisma db verify`). Test runs auto-migrate `TEST_DATABASE_URL` via `scripts/run-with-test-db.ts --migrate`.

> **Prisma 8 query constraints**: Collections have no `.count()` terminal — use `.aggregate((a) => ({ total: a.count() }))` for reference counts. Use `.isNull()` for nullable date checks and ensure every `.update`, `.updateAll`, `.delete`, and `.deleteAll` has a `.where(...)` clause on every path inside `db.transaction`.

---

## Backend Changes

### 1. Auth & User Management (`src/lib/auth/` & `src/app/api/v1/users/`)

#### `src/lib/auth/types.ts`
- Add `ManagedUser`:
  ```ts
  export type ManagedUser = SafeUser & {
    isActive: boolean;
    archivedAt: Date | null;
    createdAt: Date;
  };
  ```
- Add typed mutation result unions:
  - `UpdateUserResult`: `{ ok: true; user: ManagedUser } | { ok: false; reason: "not_found" | "conflict" | "self_action" | "last_superadmin" }`
  - `DeleteUserResult`: `{ ok: true; mode: "deleted" | "archived"; id: number } | { ok: false; reason: "not_found" | "self_action" | "last_superadmin" }`

#### `src/lib/auth/validation.ts`
- Retain `loginSchema` and `createUserSchema` (already validates all 5 `USER_ROLES`).
- Add `updateUserSchema`:
  - Optional `name` (2–120 trimmed chars), `username` (normalized lowercase regex), `role` (`z.enum(USER_ROLES)`), and `password` (`""` transformed to `undefined`, otherwise 12–128 chars).
  - `.refine(...)` rejecting an empty payload where all fields are `undefined`.

#### `src/lib/auth/service.ts`
- **`authenticate(username, password)`**: Reject archived/inactive accounts (`if (!user || !user.isActive || !(await verifyPassword(...))) return null;`) — returns generic `401` at login route.
- **`getUserFromSessionToken(token)`**: If `!user || !user.isActive`, delete the session row and return `null`.
- **`createUser(input, createdById)`**: Return `ManagedUser | null` (including `isActive`, `archivedAt`, `createdAt`).
- **`listUsers(limit, cursor, options?: { includeArchived?: boolean })`**:
  - Default (`includeArchived = false`): filter `.where((u) => u.isActive.eq(true))`.
  - When `includeArchived = true`: list both active and archived users ordered by `id.asc()`.
- **`listOrderOwnerCandidates()`**: Filter `.where((u) => and(u.isActive.eq(true), or(u.role.eq("COMMERCIAL"), u.role.eq("SUPERADMIN"))))`.
- **`updateUser(targetId, input, actorId): Promise<UpdateUserResult>`**:
  - Inside `db.transaction`:
    1. Load `User.first({ id: targetId })`; return `not_found` if missing or `!existing.isActive`.
    2. If `input.username` changed, check uniqueness across all `User` rows -> `conflict` if taken.
    3. Guard self-demotion (`targetId === actorId && input.role !== undefined && input.role !== "SUPERADMIN"`) -> `self_action`.
    4. Guard last active `SUPERADMIN` demotion (`existing.role === "SUPERADMIN" && input.role && input.role !== "SUPERADMIN"` when active `SUPERADMIN` count `<= 1`) -> `last_superadmin`.
    5. Hash `input.password` when provided and run `.where({ id: targetId }).update(updates)`.
    6. If `role` changed or `password` was reset, delete all active sessions for `targetId` (`tx.orm.public.Session.where({ userId: targetId }).deleteAll()`).
    7. Reload and return `{ ok: true, user: toManagedUser(updated) }`.
- **`deleteOrArchiveUser(targetId, actorId): Promise<DeleteUserResult>`**:
  - Guard `targetId === actorId` -> `self_action`.
  - Inside `db.transaction`:
    1. Load `User.first({ id: targetId })`; return `not_found` if missing or `!existing.isActive`.
    2. If `existing.role === "SUPERADMIN"`, count active `SUPERADMIN` rows via `.aggregate((a) => ({ total: a.count() }))`; if `<= 1`, return `last_superadmin`.
    3. Delete all sessions for `targetId`: `tx.orm.public.Session.where({ userId: targetId }).deleteAll()`.
    4. Count references in `Order.commercialId`, `Order.preparedById`, and `OrderStatusHistory.actorId`.
    5. If any reference count `> 0`: soft-archive (`update({ isActive: false, archivedAt: new Date() })`) and return `{ ok: true, mode: "archived", id: targetId }`.
    6. Otherwise: clear nullable creator links (`Product.where({ createdById: targetId }).updateAll({ createdById: null })` and `User.where({ createdById: targetId }).updateAll({ createdById: null })`), hard-delete `User.where({ id: targetId }).delete()`, and return `{ ok: true, mode: "deleted", id: targetId }`.

#### User REST API Routes
- **`GET /api/v1/users` (`src/app/api/v1/users/route.ts`)**:
  - Keep `requireSuperadmin()` guard; support optional `?includeArchived=true`.
- **`GET /api/v1/users/commercials` (`src/app/api/v1/users/commercials/route.ts`)**:
  - Filter active commercials only: `.where((u) => and(u.role.eq("COMMERCIAL"), u.isActive.eq(true)))`.
- **`PATCH /api/v1/users/[id]` (`src/app/api/v1/users/[id]/route.ts`, new)**:
  - Guard with `requireSuperadmin()`.
  - Validate positive integer `id` (`400`), parse `updateUserSchema` (`422`), call `updateUser(numericId, input, superadmin.id)`.
  - Map errors: `not_found -> 404`, `conflict -> 409`, `self_action -> 409`, `last_superadmin -> 409`. Return `200 { data: user }`.
- **`DELETE /api/v1/users/[id]` (`src/app/api/v1/users/[id]/route.ts`, new)**:
  - Guard with `requireSuperadmin()`.
  - Validate positive integer `id` (`400`), call `deleteOrArchiveUser(numericId, superadmin.id)`.
  - Map errors: `not_found -> 404`, `self_action -> 409`, `last_superadmin -> 409`. Return `200 { data: { id: numericId, mode } }`.

---

### 2. Products & Orders Integration (`src/lib/products/`, `src/app/api/v1/products/`, `src/lib/orders/`)

#### `src/lib/products/types.ts`
- Add `archivedAt: Date | null` to `SafeProduct`.

#### `src/lib/products/service.ts`
- Include `archivedAt` in `toSafeProduct()`.
- **`getProductById(id)`**: Return `null` when `product.archivedAt !== null`.
- **`listProducts(options)`**:
  - Filter `.where((p) => p.archivedAt.isNull())` on the main query.
  - Ensure numeric-ID `search` fast path checks `byId.archivedAt === null`.
- **`updateProduct(id, input)`** & **`toggleProductAvailability(id)`**: Return `null` if missing or `existing.archivedAt !== null`.
- **`deleteOrArchiveProduct(id)`**:
  - Inside `db.transaction`:
    1. Load `Product.first({ id })`; return `{ ok: false, reason: "not_found" }` if missing or `archivedAt !== null`.
    2. Count referencing `OrderItem` rows via `.aggregate((a) => ({ total: a.count() }))`.
    3. If `total > 0`: update `{ archivedAt: new Date(), isAvailable: false }` and return `{ ok: true, mode: "archived", id }`.
    4. Otherwise: `tx.orm.public.Product.where({ id }).delete()` and return `{ ok: true, mode: "deleted", id }`.

#### `src/app/api/v1/products/[id]/route.ts`
- Add **`DELETE /api/v1/products/[id]`**:
  - Guard with `requireProductManager()` (`SUPERADMIN` and `PRODUCT_MANAGER`).
  - Validate positive integer `id` (`400`), call `deleteOrArchiveProduct(numericId)`.
  - Return `404` if `not_found`, `200 { data: { id: numericId, mode } }` on success.

#### `src/lib/orders/service.ts`
- **`resolveOrderCommercialId()`**: Reject targets where `!target.isActive` (`"Le commercial responsable est invalide."`).
- **`createOrder()`**: Treat `product.archivedAt !== null` as unavailable (`unavailable_products` -> `409`).

---

## Frontend Changes

### 1. User Management UI (`src/app/admin/utilisateurs/page.tsx` & `users-panel.tsx`)

- Pass `currentUserId={user.id}` and `initialNextCursor={users.nextCursor}` from `page.tsx` into `UsersPanel`.
- Replace the 2-role selector with all 5 roles (`USER_ROLES` mapped through `ROLE_LABELS` from `src/lib/auth/permissions.ts`).
- Convert `UsersPanel` to manage local `users` state (synced with `GET /api/v1/users`, supporting pagination `"Charger plus"` and the `"Afficher les comptes archivés"` toggle) alongside `router.refresh()`.
- Add **Edit mode** (`editingUser`):
  - `"Modifier"` button on each active user row (desktop table) and mobile card.
  - Form switches to `"Modifier le compte"`, pre-fills `name`, `username`, and `role`, changes password input to optional (`"Nouveau mot de passe (laisser vide pour conserver)"`), disables role change on `currentUserId`, and provides `"Enregistrer"` + `"Annuler"`.
- Add **Delete / Archive modal**:
  - `"Supprimer"` button on each active user row/card (disabled on `item.id === currentUserId`).
  - Confirmation dialog (`role="dialog"`, `aria-modal="true"`) explaining permanent deletion vs. automatic archiving when order history exists.
  - Status banner (`role="status"`) displaying `"Compte supprimé définitivement."` or `"Compte archivé (lié à des commandes existantes)."`
- When `"Afficher les comptes archivés"` is checked, render archived accounts with an `"Archivé"` badge (`badge-muted`) and without edit/delete actions.

### 2. Product Management UI (`src/app/admin/produits/products-panel.tsx`)

- Add `"Supprimer"` button (`className="button-danger"`) alongside `"Modifier"` and `"Activer / Désactiver"` on both desktop table rows and mobile cards.
- Add accessible confirmation modal (`role="dialog"`, `aria-modal="true"`) explaining that unordered products are deleted permanently while products referenced in orders are archived and removed from catalogs.
- On `DELETE /api/v1/products/${product.id}` success:
  - Remove the deleted/archived product from `products` state.
  - Cancel editing (`cancelEditing()`) if the deleted/archived product was currently loaded in the edit form.
  - Show a status banner (`role="status"`): `"Produit supprimé définitivement."` or `"Produit archivé (présent dans des commandes existantes)."`
  - Call `router.refresh()`.

---

## Testing & Verification Plan

All automated DB tests execute strictly against `TEST_DATABASE_URL` via `scripts/run-with-test-db.ts --migrate`.

### 1. Unit Tests (`npm run test`)
- **`tests/unit/validation.test.ts`**:
  - Verify `createUserSchema` accepts all 5 roles (`SUPERADMIN`, `PRODUCT_MANAGER`, `ORDER_MANAGER`, `STOCK_MANAGER`, `COMMERCIAL`) and rejects unknown roles.
  - Verify `updateUserSchema` validates partial updates (`name`, `username`, `role`), treats blank `password: ""` as `undefined`, rejects short passwords (`< 12` chars), and rejects empty `{}` payloads.

### 2. Integration Tests (`npm run test:integration`)
- **`tests/integration/auth-service.test.ts`**:
  - `updateUser`: updates `name`, `username`, `role`, and `password`; returns `conflict` on duplicate username; revokes active `Session` rows when `role` or `password` changes.
  - Guardrails: rejects self-demotion, self-deletion, and demoting/deleting the last active `SUPERADMIN`.
  - Hybrid deletion:
    - Unused user (even with `Product.createdById` or `User.createdById` referencing them) is hard-deleted and nullable creator FKs become `null`.
    - User with `Order` (`commercialId` / `preparedById`) or `OrderStatusHistory` (`actorId`) is soft-archived (`isActive: false`, `archivedAt != null`), sessions are deleted, `authenticate()` and `getUserFromSessionToken()` return `null`, `listUsers()` excludes them by default (`includeArchived: true` returns them), and `listOrderOwnerCandidates()` / `resolveOrderCommercialId()` exclude/reject them while historical orders stay intact.
- **`tests/integration/product-service.test.ts`**:
  - Hybrid deletion:
    - Unordered product is hard-deleted (`getProductById` -> `null`, ID can be reused).
    - Product referenced in `OrderItem` is soft-archived (`archivedAt != null`, `isAvailable: false`), excluded from `listProducts()` (including numeric-ID search) and `getProductById()`, rejected by `updateProduct()` and `createOrder()`, while existing `OrderItem` snapshot (`productName`, `unitPrice`) remains intact.

### 3. End-to-End Tests (`npm run test:e2e`)
- **User CRUD & Archiving (`tests/e2e/auth.spec.ts` or `tests/e2e/user-management.spec.ts`)**:
  - `SUPERADMIN` creates an `ORDER_MANAGER` and a `COMMERCIAL`, updates name/role/password via UI, verifies updated user logs in with the new password and lands on the updated role route.
  - `SUPERADMIN` deletes an unused user -> permanently removed from table; deletes a commercial who owns an order -> archived banner appears, user hidden from active table, visible when `"Afficher les comptes archivés"` is checked, login fails (`401`), and historical order remains visible in `/admin/commandes`.
  - Direct API RBAC checks: `COMMERCIAL`, `ORDER_MANAGER`, `STOCK_MANAGER`, and `PRODUCT_MANAGER` receive `403` on `PATCH`/`DELETE /api/v1/users/:id`; self-delete and last-superadmin delete return `409`.
- **Product Update & Delete/Archive (`tests/e2e/products.spec.ts`)**:
  - `PRODUCT_MANAGER` / `SUPERADMIN` updates a product and deletes an unordered product via confirmation modal -> removed from `/admin/produits`.
  - Deleting a product referenced in an order soft-archives it -> removed from `/admin/produits` and `/commercial`, while historical order detail still shows the snapshotted item.
  - Direct API RBAC checks: `COMMERCIAL`, `ORDER_MANAGER`, and `STOCK_MANAGER` receive `403` on `DELETE /api/v1/products/:id`.

### 4. Static & Production Verification
- `npm run lint`
- `npm run test`
- `npm run test:integration`
- `npm run test:e2e`
- `npm run build`

---

## Implementation Sequence

1. Update `src/prisma/contract.prisma`, emit contract (`npm run contract:emit`), plan and apply migration (`hybrid_user_product_archiving`).
2. Implement auth/user backend types, `updateUserSchema`, `updateUser`, `deleteOrArchiveUser`, active-user session/login/commercial filtering, and `/api/v1/users/[id]`.
3. Implement product hybrid deletion (`deleteOrArchiveProduct`), active filtering, `DELETE /api/v1/products/[id]`, and `createOrder` / `resolveOrderCommercialId` archived checks.
4. Update `/admin/utilisateurs` (`page.tsx`, `users-panel.tsx`) and `/admin/produits` (`products-panel.tsx`) UIs.
5. Write and run unit, integration, and Playwright E2E tests, plus `npm run lint` and `npm run build`.

---

## Acceptance Checklist

- [ ] `SUPERADMIN` can create and update users across all 5 roles via `/admin/utilisateurs`.
- [ ] Changing a user's role or password revokes active sessions.
- [ ] Self-deletion, self-demotion, and deleting/demoting the last active `SUPERADMIN` are blocked server-side (`409`).
- [ ] Unused users and products are hard-deleted; users and products linked to historical orders/status logs are soft-archived cleanly.
- [ ] Archived users cannot log in (`401`) and cannot be selected or assigned as responsible commercials.
- [ ] Archived products do not appear in `/admin/produits` or `/commercial` and cannot be added to new orders, while historical order snapshots remain intact.
- [ ] `npm run lint`, `npm run test`, `npm run test:integration`, `npm run test:e2e`, and `npm run build` all pass.
