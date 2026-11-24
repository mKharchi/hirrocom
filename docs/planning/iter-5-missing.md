# Iteration 5 — Missing Work Implementation Plan

## Purpose

Continue Iteration 5 from the current partial implementation. This document covers only the work that remains, plus the regressions and unfinished contracts that must be corrected before the iteration can be considered complete.

The application is a Next.js App Router application with:

- Prisma 8 contract-based PostgreSQL access through `src/prisma/db.ts`.
- Cookie/session authentication in `src/lib/auth/service.ts`.
- Server-rendered initial page data and client panels that currently use direct `fetch` calls.
- Separate commercial and admin page trees.
- Cursor-paginated order listing and compare-and-set status updates in `src/lib/orders/service.ts`.

The five-role model and most server-side route guards have already been added. The remaining work is primarily role-aware navigation/page behavior, order workflow UI/service consistency, client caching/polling, tests, and deployment verification.

## Current baseline and verified gaps

### Already present

- `UserRole` contains `SUPERADMIN`, `PRODUCT_MANAGER`, `ORDER_MANAGER`, `STOCK_MANAGER`, and `COMMERCIAL` in `src/prisma/contract.prisma` and `src/lib/auth/types.ts`.
- `src/lib/auth/permissions.ts` contains role labels, product/order/user capability helpers, and `homePathFor()`.
- Product mutations use the product-manager capability.
- User API access is superadmin-only.
- Order creation supports superadmins, order managers, and commercials at the API level; managers must provide a responsible commercial.
- Commercial order reads are scoped by `commercialId` in `GET /api/v1/orders`.
- Order status, cancellation, shipping, bulk shipping, and export routes have server-side role guards.
- `migrations/app/20261124T1542_granular_roles/` and `scripts/seed-initial-roles.ts` exist.
- `npm run lint` was reported as passing, with one pre-existing unused-variable warning.

### Gaps and contradictions to resolve

1. **Role redirects are inconsistent.**
   - `src/app/connexion/page.tsx` still checks the removed `ADMIN` role and redirects all authenticated users incorrectly.
   - `src/app/commercial/page.tsx` still checks `ADMIN`, so non-commercial roles can reach the commercial order-creation catalog.
   - `src/app/commercial/commandes/page.tsx` redirects unauthorized users to a hard-coded admin page instead of `homePathFor(user.role)`.

2. **Navigation is static rather than capability-aware.**
   - `src/app/admin/components/admin-nav.tsx` always displays Utilisateurs, Produits, and Commandes and labels every user `Admin`.
   - Product managers and stock managers therefore see links they cannot use.
   - Navigation does not use `ROLE_LABELS` or the capability helpers.

3. **The role-management screen is incomplete.**
   - `src/app/admin/utilisateurs/users-panel.tsx` does not send a `role` field, so every newly created account defaults to `COMMERCIAL`.
   - It still checks `item.role === "ADMIN"` and mislabels all new roles.
   - There is no role selector for the required initial UI scope (commercial and stock manager), and no role-management/update route if role edits are intended.

4. **Commercial order page violates the new data/control rules.**
   - `src/app/commercial/commandes/page.tsx` loads a global `CONFIRMED` queue and assigned orders, while the API contract now scopes commercials to their own created orders.
   - `src/app/commercial/commandes/orders-panel.tsx` still renders claim, ready, and cancel actions that now return `403` for commercials. It must become read-only for order status.

5. **Manager order UI is incomplete.**
   - `src/app/admin/commandes/orders-panel.tsx` has cancel/ship/bulk-ship UI but does not expose the full `CONFIRMED → PREPARING → READY → SHIPPED` flow.
   - It renders export and all order actions without receiving the current role, so stock managers can see controls outside their scope.
   - There is no manager/superadmin order-creation UI.
   - Order managers cannot obtain a responsible-commercial list because `/api/v1/users` is correctly superadmin-only and no narrow lookup endpoint exists.

6. **TanStack Query and visible-tab polling are absent.**
   - There is no `@tanstack/react-query` dependency, provider, query hook, query key, mutation invalidation, or polling implementation.
   - Panels use local state, direct `fetch`, and `router.refresh()`.
   - The current admin mutation flow reloads the first page and can lose the active cursor/filter state.
   - Logout does not clear authenticated client cache.

7. **Service and route contracts still contain legacy assumptions.**
   - `claimOrder` and `markOrderReady` still use commercial/preparer semantics even though the routes now require a manager.
   - `preparedById` is being used for manager activity without an explicit audit model.
   - Status mutation services do not accept an actor and do not persist actor/before/after history.
   - The old claim/ready routes need to be retained only as manager-only compatibility routes or replaced by one explicit transition endpoint; they must never authorize commercials.

8. **Tests are stale and do not cover the five-role matrix.**
   - Multiple unit/integration/E2E fixtures still insert `role: "ADMIN"`.
   - Existing tests still expect commercials to claim, mark ready, or cancel orders.
   - Some integration tests call old service signatures.
   - There are no meaningful tests for product manager, order manager, or stock manager permissions, page redirects, role-aware navigation, or query polling.

9. **Migration/seed/performance checks are unfinished.**
   - The role migration converts every legacy `ADMIN` to `SUPERADMIN`; it must be followed by an explicit, verified mapping rather than treated as the final rollout assignment.
   - `scripts/seed-initial-roles.ts` fails when `ishak`, `mehdi`, `riadh`, or `nazim` do not already exist; the deployment runbook must make this prerequisite explicit or the script must be made an atomic provisioning script.
   - The order model currently has no indexes for the main status/commercial/preparer/updated-time filters.
   - There is no status-history model despite the iteration plan requiring actor and timestamp auditability if that decision remains approved.

## Decisions to lock before coding

Use the following as the implementation baseline unless the client explicitly changes them:

1. **Manager-created order ownership:** superadmins and order managers select a valid `COMMERCIAL`; the order's `commercialId` remains that selected commercial. Commercial-created orders always use the authenticated commercial.
2. **Status labels and persisted enum:** retain `CONFIRMED`, `PREPARING`, `READY`, `SHIPPED`, and `CANCELLED`; keep `DELIVERED` unreachable in this iteration. Use French labels only in the UI.
3. **Stock-manager cancellation:** treat cancellation as an approved order-status action for `SUPERADMIN`, `ORDER_MANAGER`, and `STOCK_MANAGER`, matching the current plan and route guard. If the client narrows this later, change one capability predicate and its tests rather than scattering role checks.
4. **Transition audit:** implement a separate status-history relation. Do not overload `preparedById` with the identity of every status-changing manager.
5. **Role provisioning:** the UI supports creating `COMMERCIAL` and `STOCK_MANAGER` accounts now. The schema and validation support all five roles, but creation of `SUPERADMIN`, `PRODUCT_MANAGER`, and `ORDER_MANAGER` should remain controlled by an explicit allow-list or deployment policy.

Record any change to these decisions in the implementation PR/commit and update the tests with it.

## Implementation sequence

### Phase 0 — Establish a clean baseline

1. Confirm the current working tree is clean or record unrelated changes before editing.
2. Run the existing checks once to capture the starting failures:
   - `npm run lint`
   - `npm run test`
   - `npm run test:integration`
   - `npm run test:e2e`
   - `npm run build`
3. Do not treat the current passing lint result as completion; the test suite is expected to expose stale `ADMIN` and legacy order-flow assumptions.

### Phase 1 — Finish the role foundation and shared capability contract

**Files:**

- `src/lib/auth/types.ts`
- `src/lib/auth/permissions.ts`
- `src/lib/auth/service.ts`
- `src/lib/auth/validation.ts`
- `src/app/connexion/page.tsx`
- Any shared page/nav files that still compare against `ADMIN`.

Tasks:

1. Remove all runtime comparisons against `"ADMIN"`; search the complete repository, excluding generated snapshots where appropriate.
2. Add or standardize capability helpers needed by both server code and rendering:
   - `canReadProducts`
   - `canCreateOrder`
   - `canManageUsers`
   - `canManageProducts`
   - `canReadAllOrders`
   - `canManageOrders`
   - `canCancelOrders`
   - `canBulkShipOrders`
   - `canExportOrders`
3. Add `requireOrderCreator()` if route/service code needs a guard distinct from `requireCurrentUser()` plus `canCreateOrder()`.
4. Keep server guards as the authorization boundary. Client capability checks must only control presentation.
5. Use `homePathFor()` from the login page server redirect and all page-level unauthorized redirects.
6. Add a unit test that asserts every role has exactly one valid home path and that capability predicates match the approved matrix.

Acceptance:

- A logged-in user is redirected to the correct workspace for all five roles.
- No source file relies on the removed `ADMIN` identifier for authorization or rendering.
- A product manager cannot reach order-management UI by changing the URL; an order manager/stock manager cannot reach user/product mutation pages; a commercial cannot reach manager pages.

### Phase 2 — Make page routing and navigation role-aware

**Files:**

- `src/app/admin/components/admin-nav.tsx`
- `src/app/commercial/components/commercial-nav.tsx`
- `src/app/admin/utilisateurs/page.tsx`
- `src/app/admin/produits/page.tsx`
- `src/app/admin/commandes/page.tsx`
- `src/app/commercial/page.tsx`
- `src/app/commercial/commandes/page.tsx`
- Preferably new shared files such as `src/app/components/role-nav.tsx` and/or `src/lib/auth/navigation.ts`.

Tasks:

1. Pass the authenticated `SafeUser` or a server-computed navigation model into the navigation component; do not make a client component infer authorization from an untrusted client value.
2. Display role labels from `ROLE_LABELS` rather than hard-coded `Admin`.
3. Render links by capability:
   - `SUPERADMIN`: users, products, orders.
   - `PRODUCT_MANAGER`: products only, plus read-only catalog if needed.
   - `ORDER_MANAGER`: orders only.
   - `STOCK_MANAGER`: orders/status board only.
   - `COMMERCIAL`: commercial catalog and own orders.
4. Make each page enforce its own server-side capability guard, even when navigation hides the link.
5. Restrict `src/app/commercial/page.tsx` to roles allowed to use the commercial order-creation workflow. If all authenticated roles need catalog browsing, split read-only catalog from order-creation/cart controls instead of allowing an unauthorized submit path.
6. Make the commercial orders page load only `listOrders({ commercialId: user.id })`. Remove the global confirmed queue and `preparedById` merge.
7. Add page tests or E2E checks for direct navigation and correct redirects.

Acceptance:

- Navigation contains no dead links for the signed-in role.
- Direct URL access still returns a redirect to the role's home path.
- Commercial HTML/data contains only that commercial's created orders and no preparation queue.

### Phase 3 — Complete role-management UI and lookup APIs

**Files:**

- `src/app/admin/utilisateurs/users-panel.tsx`
- `src/app/admin/utilisateurs/page.tsx`
- `src/app/api/v1/users/route.ts`
- New `src/app/api/v1/users/commercials/route.ts` or equivalent narrow endpoint.
- `src/lib/auth/service.ts`
- Optional `src/app/api/v1/users/[id]/route.ts` only if role editing is explicitly included.

Tasks:

1. Add a role selector to account creation. At minimum expose `COMMERCIAL` and `STOCK_MANAGER`; expose future roles only if the provisioning policy allows it.
2. Send `role` in the POST body and retain schema validation on the server.
3. Use `ROLE_LABELS` for desktop and mobile role rendering and assign badge styles by capability/category, not by `ADMIN` checks.
4. Replace obsolete copy referring to a future iteration.
5. Decide whether “role-management UI” means creation only or editing existing roles:
   - If creation only: document this explicitly and keep no misleading edit affordance.
   - If editing is required: add a superadmin-only `PATCH /api/v1/users/[id]`, prohibit self-demotion/last-superadmin removal, validate allowed target roles, and add audit/logging as appropriate.
6. Add a narrow read-only commercial lookup endpoint for order creators. It should return only the minimum fields needed by the order form (`id`, `name`, `username`), allow `SUPERADMIN` and `ORDER_MANAGER`, and reject product managers, stock managers, and commercials.
7. Do not grant order managers access to the full user-management endpoint merely to populate a selector.

Acceptance:

- Superadmins can create a commercial or stock-manager account and the persisted role is correct.
- Role labels are correct for all five roles.
- Order managers can populate the responsible-commercial selector without seeing arbitrary user-management data.
- Unauthorized roles receive `403` from both the full users endpoint and the lookup endpoint.

### Phase 4 — Normalize order transitions and auditability

**Files:**

- `src/prisma/contract.prisma`
- New migration under `migrations/app/<timestamp>_order_status_history/`.
- `src/lib/orders/service.ts`
- `src/lib/orders/types.ts`
- `src/app/api/v1/orders/[id]/claim/route.ts`
- `src/app/api/v1/orders/[id]/ready/route.ts`
- `src/app/api/v1/orders/[id]/cancel/route.ts`
- `src/app/api/v1/orders/[id]/ship/route.ts`
- `src/app/api/v1/orders/ship-ready/route.ts`
- Prefer a new `src/app/api/v1/orders/[id]/status/route.ts` if consolidating transitions.

Tasks:

1. Choose one transition contract. Recommended:
   - `PATCH /api/v1/orders/:id/status` with `{ status: "PREPARING" | "READY" | "SHIPPED" | "CANCELLED" }`.
   - Keep legacy `/claim` and `/ready` only as manager-only compatibility wrappers during migration, or remove them and update all clients/tests in the same change.
2. Make every status mutation accept an actor and persist it. The service should receive `{ actorId, nextStatus }` (or equivalent), not infer actor identity from `preparedById`.
3. Preserve compare-and-set semantics: update only if the expected previous status is still current; return a conflict for stale/concurrent transitions.
4. Add an `OrderStatusHistory` model/relation containing at least:
   - order ID
   - actor/user ID
   - previous status
   - next status
   - timestamp
5. Keep `commercialId` as ownership and `preparedById` only for preparation assignment if that field remains meaningful. Do not use it as a general status actor.
6. Enforce the legal transitions:
   - `CONFIRMED → PREPARING`
   - `PREPARING → READY`
   - `READY → SHIPPED`
   - `CONFIRMED | PREPARING | READY → CANCELLED`
   - no transitions from `SHIPPED`, `CANCELLED`, or `DELIVERED`.
7. Pass the acting user ID to cancel, ship, and bulk-ship services, and create one history row per successful order transition.
8. Decide whether `preparedById` should be set to the manager who starts preparation. If yes, document that as assignment semantics; it must not replace the status history actor.
9. Add indexes for actual list/polling access patterns: `Order.status`, `Order.commercialId`, `Order.preparedById` if retained, `Order.updatedAt`, and history lookup by `(orderId, createdAt)`.
10. Regenerate contract files and inspect the generated output before applying the migration.

Acceptance:

- Commercials receive `403` from every status/cancel/ship/bulk-status API.
- Each allowed role can perform only its approved transition actions.
- Illegal transitions return `409`; unknown records return `404`; unauthenticated calls return `401`.
- A concurrent transition produces one successful update and one conflict, with one history record for the winner.

### Phase 5 — Build the missing manager order-creation workflow

**Files:**

- `src/app/admin/commandes/page.tsx`
- `src/app/admin/commandes/orders-panel.tsx` or a new `order-create-panel.tsx`.
- Shared order form components under `src/app/components/` or `src/lib/orders/`.
- `src/app/api/v1/users/commercials/route.ts` from Phase 3.
- Existing `src/app/api/v1/products/route.ts` and `/api/v1/orders`.

Tasks:

1. Add an order form usable by superadmins and order managers.
2. Load products through the authenticated product-read endpoint or server-rendered initial data.
3. Load the responsible-commercial list through the narrow lookup endpoint.
4. Require a selected commercial for manager-created orders and send `commercialId` to POST `/api/v1/orders`.
5. Reuse the existing server-side product snapshot, price calculation, reduction validation, and total calculation. Never trust client prices or totals.
6. Disable submit while pending and show validation/unavailable-product conflicts without losing the form unnecessarily.
7. Invalidate/refetch order list queries after successful creation and preserve current filters/detail selection.
8. Keep the commercial order form using the authenticated user's ID implicitly; never let a commercial submit an arbitrary `commercialId`.

Acceptance:

- Superadmin and order manager can create an order for a valid commercial.
- Product manager, stock manager, and commercial cannot access this manager form.
- Invalid responsible-commercial IDs are rejected by the API and cannot be bypassed by editing the browser request.
- Created orders appear in the selected commercial's own order list and in manager/stock boards.

### Phase 6 — Rebuild role-specific order controls

**Files:**

- `src/app/admin/commandes/orders-panel.tsx`
- `src/app/admin/commandes/page.tsx`
- `src/app/commercial/commandes/orders-panel.tsx`
- `src/app/commercial/commandes/page.tsx`
- `src/app/commercial/order-ui.ts`
- New shared order-status/action metadata module.

Tasks:

1. Pass a server-derived role/capability model into the admin order panel.
2. Centralize status metadata, labels, legal next actions, and action labels. Remove the duplicated `STATUS_META`/`STATUS_ORDER` definitions from the admin panel.
3. Implement manager board actions:
   - `CONFIRMED → PREPARING`
   - `PREPARING → READY`
   - `READY → SHIPPED`
   - approved cancellation
   - bulk shipping for superadmin/order manager/stock manager if retained.
4. Hide export for stock managers; keep it visible only for superadmins and order managers.
5. Hide order creation from stock managers.
6. Remove all commercial claim, ready, cancel, ship, bulk-status, and export controls. Commercial panels should display status badges and refreshed timestamps only.
7. Display the latest status actor/time once the audit response is available. Do not expose internal fields unnecessarily.
8. Keep `DELIVERED` out of active transition controls and, if displayed for old data, mark it as historical/unreachable.
9. Ensure `409` mutation responses refresh the affected list/detail instead of leaving stale local state.
10. Preserve filters, cursor, selected detail, and current view during refreshes.

Acceptance:

- The UI matches the capability matrix for all five roles.
- A commercial can see status changes for its own orders but has no state-changing control.
- Stock manager sees only status operations and approved bulk status operations.
- Order manager sees all order operations except user/product management.
- Superadmin sees the complete approved order workflow.

### Phase 7 — Add TanStack Query and 30-second visible-tab polling

**Files:**

- `package.json` / `package-lock.json`
- `src/app/layout.tsx`
- New `src/app/providers.tsx` or `src/lib/query/query-provider.tsx`.
- New query hooks, for example:
  - `src/lib/query/orders.ts`
  - `src/lib/query/products.ts`
  - `src/lib/query/users.ts`
- `src/app/admin/commandes/orders-panel.tsx`
- `src/app/commercial/commandes/orders-panel.tsx`
- `src/app/components/logout-button.tsx`

Tasks:

1. Add `@tanstack/react-query` and create a client-side `QueryClientProvider` in the root layout.
2. Configure safe defaults:
   - order `staleTime`: 30 seconds;
   - order board `refetchInterval`: 30 seconds;
   - `refetchIntervalInBackground: false`;
   - refetch on focus and reconnect;
   - bounded retries for transient GET failures, with no retries for `401`, `403`, or validation errors.
3. Define query keys that include authenticated user ID, role/scope, endpoint, filters, and cursor. Do not use a global `orders` key.
4. Hydrate the first query result from server-rendered data using `initialData` or an equivalent dehydrate/hydrate strategy.
5. Create stable order-list and order-detail hooks. Filter changes should create new keys rather than manually replacing unrelated state.
6. Add mutation hooks for create, transition, cancellation, shipping, and bulk shipping.
7. On success, update the returned order where safe and invalidate affected list/detail queries immediately.
8. On `409`, invalidate/refetch the affected query and show the winning server state.
9. Keep exports uncached and request-driven; do not put XLSX responses in TanStack Query.
10. Clear authenticated query data on logout before redirecting. Also clear/reset if the authenticated user identity changes.
11. Add a visible “Dernière mise à jour” value and non-blocking “Actualisation…” state to live order boards.
12. Verify that polling does not reset filters, cursor, selected details, or modal state.

Acceptance:

- A visible order board makes at most one polling request per 30-second interval per unique key.
- Hidden tabs stop interval requests and refetch/resume on visibility/focus.
- Multiple components share an in-flight request.
- User/role/filter query keys cannot reuse another session's cached data.
- Logout removes authenticated order data from the client cache.

### Phase 8 — Rewrite and expand tests

#### Unit tests

**Files:** `tests/unit/validation.test.ts`, `tests/unit/product-validation.test.ts`, new `tests/unit/permissions.test.ts`, new query utility tests as needed.

Add:

- all five roles accepted by user validation;
- invalid roles rejected;
- role labels and home paths for every role;
- capability matrix tests;
- order transition matrix tests, including `DELIVERED` unreachable;
- query-key isolation tests if key builders are extracted as pure functions.

#### Integration tests

**Files:** `tests/integration/auth-service.test.ts`, `tests/integration/product-service.test.ts`, `tests/integration/order-service.test.ts`, new route/service authorization tests.

Tasks:

1. Replace every `ADMIN` fixture with `SUPERADMIN` and update helper unions.
2. Replace old commercial claim/ready/cancel expectations with manager-only expectations.
3. Update service calls to the final actor/transition signatures.
4. Cover at least one user for each role.
5. Assert:
   - superadmin: all approved operations;
   - product manager: product mutations succeed, user/order mutations fail;
   - order manager: order creation, all-order reads, transitions, cancellation, export succeed; user/product mutations fail;
   - stock manager: all-order reads and approved status actions succeed; order creation, user/product mutations, export fail;
   - commercial: own order creation/read succeeds; other commercial's order is hidden; every status/cancel/ship/bulk/export action fails.
6. Test manager-created order assignment and invalid commercial IDs.
7. Test compare-and-set conflicts and status-history actor/before/after/timestamp records.
8. Test lookup endpoint scope separately from full user-list scope.

#### E2E tests

**Files:** `tests/e2e/auth.spec.ts`, `tests/e2e/products.spec.ts`, `tests/e2e/orders.spec.ts`, new role-navigation/order-roles spec if useful.

Tasks:

1. Seed `SUPERADMIN`, `PRODUCT_MANAGER`, `ORDER_MANAGER`, `STOCK_MANAGER`, and two commercials.
2. Assert login redirects for each role.
3. Assert role-specific navigation and direct URL redirects.
4. Exercise manager order creation with a responsible commercial.
5. Exercise stock/order manager status transitions.
6. Assert commercial sees only its own orders and no mutation controls.
7. Assert product-manager product workflow and forbidden order/user routes.
8. Assert order-manager and stock-manager controls differ correctly.
9. Add a polling test using mocked/fake timers or request interception where practical:
   - visible interval occurs;
   - hidden tab does not poll;
   - focus resumes/refetches;
   - mutation invalidates visible data.
10. Keep API-level assertions for `401/403/404/409`; UI tests alone are not sufficient for authorization.

### Phase 9 — Migration, seed, and production verification

**Files:**

- `migrations/app/20261124T1542_granular_roles/`
- Any new migration directory.
- `scripts/seed-initial-roles.ts`
- `scripts/seed-admin.ts`
- `README.md` or an existing deployment/runbook document if operational instructions are documented there.
- `package.json` scripts if a verification script is added.

Tasks:

1. Review the generated contract and migration diff. Confirm no unintended data/model changes.
2. Decide whether to keep the blanket legacy `ADMIN → SUPERADMIN` migration conversion. If kept, explicitly state that `seed:initial-roles` is mandatory immediately afterward and verify the final role counts. Prefer a safe mapping/validation process that cannot silently leave extra superadmins.
3. Make initial-role setup idempotent and verifiable:
   - required accounts are either provisioned before the script or created by a clearly documented controlled path;
   - fail before partial updates if required accounts are missing;
   - after updates, assert exactly three named superadmins and one named stock manager;
   - assert existing commercial accounts remain commercial unless explicitly mapped.
4. Apply the migration only to the intended database using the repository's Prisma 8 migration command and environment configuration. Never point test commands at production.
5. Run `npm run contract:emit` if the contract changed and confirm generated files are synchronized.
6. Run the complete verification sequence in the intended order:
   - `npm run lint`
   - `npm run test`
   - `npm run test:integration`
   - `npm run test:e2e`
   - `npm run build`
7. Test the production artifact with `npm run start` in a safe environment and manually verify login redirects, role navigation, order creation, status updates, export permissions, and logout cache clearing.
8. Capture migration name, target environment, final role counts, test results, and any known warning in the release notes/PR description.

## Suggested implementation order for commits

1. `fix(iteration-5): remove legacy admin routing and centralize role navigation`
2. `feat(iteration-5): complete role management and commercial lookup`
3. `feat(iteration-5): normalize manager order transitions and audit history`
4. `feat(iteration-5): add manager order creation and role-specific order controls`
5. `feat(iteration-5): add tanstack query cache and visible order polling`
6. `test(iteration-5): replace legacy fixtures and cover five-role authorization matrix`
7. `chore(iteration-5): verify migration, initial roles, and production build`

Keep each commit buildable where practical. Do not combine migration application to a real database with a UI-only commit.

## Final acceptance checklist

### Authentication and navigation

- [ ] No runtime `ADMIN` role references remain.
- [ ] Login and authenticated server pages route all five roles to the correct home path.
- [ ] Navigation is capability-aware and labels the actual role.
- [ ] Direct URL access is server-protected.

### Users and roles

- [ ] Superadmin can create a commercial and stock manager through the UI.
- [ ] Role values are sent, validated, persisted, and displayed correctly.
- [ ] Commercial lookup is narrow and available only to approved order creators.
- [ ] No unauthorized role can access user-management data or mutations.

### Orders

- [ ] Commercial order lists contain only orders owned by the authenticated commercial.
- [ ] Commercial UI has no claim/ready/cancel/ship/bulk/export controls.
- [ ] Superadmin and order manager can create orders with a selected commercial.
- [ ] Stock manager can only perform approved status operations.
- [ ] Order manager and superadmin can perform the complete approved workflow and export.
- [ ] Every status mutation preserves compare-and-set conflict behavior.
- [ ] Status history records actor, previous status, next status, and timestamp.

### Cache and freshness

- [ ] TanStack Query provider and stable scoped keys are installed.
- [ ] Initial server data hydrates the client query.
- [ ] Visible order boards poll every 30 seconds; hidden tabs do not.
- [ ] Focus/reconnect and mutation invalidation work.
- [ ] `409` refetches authoritative state.
- [ ] Logout clears authenticated query data.
- [ ] Filters, cursors, selected details, and modal state survive refreshes.

### Verification and rollout

- [ ] Unit, integration, and E2E fixtures use the five-role model.
- [ ] Authorization tests cover every role and every forbidden API category.
- [ ] Migration and generated contracts are reviewed.
- [ ] Initial role setup is idempotent and final role counts are verified.
- [ ] `npm run lint` passes.
- [ ] `npm run test` passes.
- [ ] `npm run test:integration` passes.
- [ ] `npm run test:e2e` passes.
- [ ] `npm run build` passes.
- [ ] Production smoke checks pass in the intended environment.

## Out of scope for this continuation

- Making `DELIVERED` a reachable workflow state.
- WebSocket/SSE real-time updates.
- Broad server-side caching of authenticated order responses.
- Automatic role promotion or unrestricted account provisioning.
- Replacing the existing session authentication mechanism.
