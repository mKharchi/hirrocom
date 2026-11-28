# Iteration 5 — Granular Roles, Order Permissions, and Fresh Order Data

## Summary

Align the application with the client’s confirmed role model and make order status changes authoritative for the appropriate managers:

- **Superadmin**: unrestricted operational access; creates users, products, and orders, and changes every order status.
- **Product manager**: manages products only; no user management and no order creation or status changes.
- **Order manager**: creates and manages orders, including status changes; no product or user management.
- **Stock manager**: changes order statuses only; cannot create orders or manage products/users.
- **Commercial**: reads the product catalog, creates orders, and sees statuses only for orders that commercial created; cannot change statuses.
- Initial rollout: **3 superadmins and 1 stock manager**. Product-manager and order-manager accounts are supported by the model for future hiring.
- Add a client-side query cache with controlled polling so order boards normally refresh every 30 seconds without introducing server-side cross-user or cross-role cache leakage.

This plan is based on the current Next.js App Router application, Prisma 8 contract schema, session authentication, server-rendered initial data, client panels using `fetch`, and the existing order workflow from Iteration 3.

## Current implementation findings

The repository currently has two roles only:

- `UserRole` is `ADMIN | COMMERCIAL` in `src/prisma/contract.prisma`.
- `SafeUser.role` mirrors that two-role union in `src/lib/auth/types.ts`.
- `requireAdmin()` currently grants the same permissions to every admin.
- User and product creation/update routes are protected by `requireAdmin()`.
- Order creation is currently Commercial-only in `src/app/api/v1/orders/route.ts`.
- Commercials currently claim orders and mark them ready through `/claim` and `/ready`; this conflicts with the newly confirmed rule that only superadmins, order managers, and stock managers change state.
- Shipping is currently protected by `requireAdmin()`.
- Pages perform role checks individually; there is no `src/middleware.ts`.
- Order status values are currently `CONFIRMED`, `PREPARING`, `READY`, `SHIPPED`, `DELIVERED`, and `CANCELLED`. `DELIVERED` has no active transition path.
- There is no SWR/React Query cache, `unstable_cache`, `revalidateTag`, or polling mechanism. The panels use local state and direct `fetch` calls.
- Order listing is cursor-paginated and already uses conditional status updates in the service layer to prevent stale/racing transitions.

The implementation should preserve the existing server-side authorization and conditional database updates; the client cache must not become an authorization boundary.

## Role and permission model

### Roles

Replace the current two-role enum with five explicit roles:

- `SUPERADMIN`
- `PRODUCT_MANAGER`
- `ORDER_MANAGER`
- `STOCK_MANAGER`
- `COMMERCIAL`

The role names are implementation identifiers. The UI can use the client’s preferred French/English labels without changing the authorization identifiers.

| Capability | Superadmin | Product manager | Order manager | Stock manager | Commercial |
|---|---:|---:|---:|---:|---:|
| Sign in and view own session | Yes | Yes | Yes | Yes | Yes |
| Create/manage users | Yes | No | No | No | No |
| View user-management screen | Yes | No | No | No | No |
| Create products | Yes | Yes | No | No | No |
| Edit product details/availability | Yes | Yes | No | No | No |
| Upload product images | Yes | Yes | No | No | No |
| Read products/catalog | Yes | Yes | Yes | Yes | Yes |
| Create orders | Yes | No | Yes | No | Yes |
| Read all orders | Yes | No | Yes | Yes | No |
| Read own created orders | Yes | No | Yes | Yes | Yes |
| Change order status | Yes | No | Yes | Yes | No |
| Cancel orders | Yes | No | Yes | Yes, only if cancellation is treated as a stock/status action | No |
| Export orders | Yes | No | Yes | No | No |
| Bulk-expedite ready orders | Yes | No | Yes | Yes | No |

Initial account setup is fixed for this rollout:

- Create **three `SUPERADMIN` accounts** through a controlled seed/configuration process.
- Create **one `STOCK_MANAGER` account** through the superadmin user-management workflow or a controlled seed/configuration process.
- Do not create product-manager or order-manager accounts yet, but ensure the schema, guards, UI capability checks, and tests support them without another role-model migration.
- Commercial creation remains a superadmin-only operation. The superadmin can create future `COMMERCIAL`, `PRODUCT_MANAGER`, `ORDER_MANAGER`, and `STOCK_MANAGER` accounts only if the client later authorizes that account-provisioning scope; the first UI should at minimum support commercial and stock-manager creation.

For order creation by an order manager or superadmin, the UI must identify the responsible commercial. The current `Order.commercialId` is required and represents the commercial associated with the order. Commercial-created orders automatically use the authenticated commercial. This preserves ownership/reporting and ensures a commercial sees only orders it created. If the business wants manager-created orders to have no commercial owner, that would require a separate data-model decision.

### Authorization design

Replace the single `requireAdmin()` assumption with explicit guards and capability helpers, for example:

- `requireCurrentUser()` — any authenticated role.
- `requireSuperadmin()` — `SUPERADMIN` only.
- `requireProductManager()` — `SUPERADMIN` or `PRODUCT_MANAGER`.
- `requireOrderCreator()` — `SUPERADMIN` or `ORDER_MANAGER`.
- `requireOrderManager()` — `SUPERADMIN`, `ORDER_MANAGER`, or `STOCK_MANAGER`.
- `requireAllOrdersReader()` — `SUPERADMIN`, `ORDER_MANAGER`, or `STOCK_MANAGER`.
- `canReadProducts()` — all authenticated roles.
- `canCreateOrder()` — `SUPERADMIN`, `ORDER_MANAGER`, and `COMMERCIAL`.

Prefer capability predicates over scattered role-name checks so future roles can be added without rewriting every route.

Every API route remains protected on the server. Page redirects and hidden buttons are usability controls only.

Recommended route authorization changes:

- `GET/POST /api/v1/users`: superadmin only. User creation must validate an explicitly allowed target role and must not allow a non-superadmin to elevate an account.
- `GET /api/v1/products`: all authenticated roles.
- `POST/PATCH /api/v1/products`, upload, and Cloudinary signature routes: superadmin or product manager.
- `GET /api/v1/orders`: superadmin, order manager, and stock manager receive all orders; commercial is forced to `commercialId = user.id`; product managers and any other role receive no order data unless a later requirement grants it.
- `POST /api/v1/orders`: superadmin, order manager, and commercial. Commercial creates for self; superadmin/order manager must provide a valid responsible commercial ID.
- `/api/v1/orders/:id/claim` and `/ready`: remove or deprecate as commercial actions. Do not leave a route that allows a commercial to change state.
- Order status transition endpoints, cancel, ship, and bulk ship: `requireOrderManager()`.
- `GET /api/v1/orders/export`: superadmin or order manager only unless export is explicitly added to the stock-manager scope.
- `GET /api/v1/users` must not be used by order/stock managers merely to obtain management access. If an order form needs commercial names, provide a narrow read-only commercial lookup endpoint authorized for order creators.

## Order workflow

Use the existing business states unless the client explicitly wants different labels in the database:

```text
CONFIRMED → PREPARING → READY → SHIPPED
    └──────────────→ CANCELLED (manager rules)
```

User-facing labels should make the meaning unambiguous:

- `CONFIRMED`: order was created and is waiting to be prepared.
- `PREPARING`: an order manager, stock manager, or superadmin is preparing/managing the order.
- `READY`: preparation is complete and the order is waiting for dispatch.
- `SHIPPED`: the order was expedited/handed to the shipping company.
- `CANCELLED`: terminal state, available only to an order manager, stock manager, or superadmin according to the approved rules.

`DELIVERED` should remain unreachable in this iteration unless delivery tracking is brought into scope. If the client wants the exact status names “ready for preparation”, “in preparation”, “ready for shipping”, and “expedited”, map those labels to new enum values only after confirming the terminology; do not silently change persisted values during implementation.

### Transition permissions

| Transition | Superadmin | Order manager | Stock manager | Product manager | Commercial |
|---|---:|---:|---:|---:|---:|
| `CONFIRMED → PREPARING` | Yes | Yes | Yes | No | No |
| `PREPARING → READY` | Yes | Yes | Yes | No | No |
| `READY → SHIPPED` | Yes | Yes | Yes | No | No |
| Allowed cancellation transitions | Yes | Yes | Yes, if cancellation is approved as a stock action | No | No |

The stock manager is intentionally limited to order-state operations: it can update statuses and perform the approved status-related bulk action, but cannot create orders, edit products, manage users, or export order data.

Keep compare-and-set updates in `src/lib/orders/service.ts`: update only when the expected previous status still matches and return `409 Conflict` for stale clients or concurrent changes. The UI must refetch or invalidate the affected query after a successful or conflicting mutation.

Add transition auditability while implementing permissions:

- Record the actor ID, previous status, next status, and timestamp for each successful transition.
- Reuse `preparedById` only if it is intentionally expanded to represent the manager who prepared the order; otherwise add a separate status-transition/audit relation rather than misleadingly storing an admin as a commercial preparer.
- Keep order ownership (`commercialId`) separate from the user who performed the transition.

## Data model and migration work

1. Update `UserRole` to `SUPERADMIN`, `PRODUCT_MANAGER`, `ORDER_MANAGER`, `STOCK_MANAGER`, and `COMMERCIAL`.
2. Add the database migration needed to convert existing `ADMIN` records into the intended initial roles. Do not guess role assignments from current rows: use an explicit seed/configuration mapping to establish exactly three superadmins and one stock manager.
3. Update all mirrored TypeScript role unions, serializers, role labels, redirects, navigation, capability predicates, and tests.
4. Decide and document the manager-created-order ownership rule before changing `POST /api/v1/orders`; commercial-created orders always belong to the authenticated commercial.
5. Add an order status history/audit model if the client approves auditability as part of this iteration. At minimum, store the actor and timestamp for each status mutation in a way that survives reloads.
6. Add/verify indexes for the actual list and polling queries, especially status, commercial ID, prepared/actor ID if retained, and updated timestamp. Confirm the generated contract/migration output before applying it.
7. Review the existing `DELIVERED` enum value and remove it only if the database migration policy allows it; otherwise keep it unreachable and covered by tests.

## API and service changes

- Replace role checks that currently use `requireAdmin()` with the explicit guards and capability predicates above.
- Move order creation authorization from Commercial-only to `SUPERADMIN`, `ORDER_MANAGER`, and `COMMERCIAL`; validate the responsible commercial selection for superadmin/order-manager requests.
- Replace commercial `/claim` and `/ready` mutations with manager-only status transition endpoints. The endpoint contract should accept only the requested next action, validate the legal transition, and return the updated order plus any audit record needed by the UI.
- Keep cancellation, individual shipping, and bulk shipping under `requireOrderManager()`. Keep export under `SUPERADMIN`/`ORDER_MANAGER` unless the client explicitly expands stock-manager permissions.
- Return consistent `401`, `403`, `404`, `409`, and validation responses using the existing `handleApiError`/`apiError` conventions.
- Ensure list/detail responses do not expose users or orders outside the role's approved scope. Add tests specifically for a commercial, product manager, stock manager, and order manager attempting disallowed operations directly.

## UI changes

### Superadmin

- Add a superadmin workspace/navigation entry for user management, product management, order creation, and complete order management.
- Keep user creation and product create/edit/upload controls visible only to superadmins and product managers as appropriate.
- Add all order-management actions, including every approved status transition, cancellation, shipping, bulk shipping, and export.

### Product manager

- Provide product-management navigation and create/edit/upload controls.
- Keep the product manager out of user management and order creation/status pages.
- Allow read-only catalog access where needed, but do not expose order data unless a later requirement grants it.

### Order manager

- Provide order creation with responsible-commercial selection.
- Provide all-order list/detail, filtering, cancellation, status transitions, shipping, bulk shipping, and export.
- Do not expose product-management or user-management mutations.

### Stock manager

- Provide an order-status board with all orders needed for stock processing.
- Allow only the approved status transitions and status-related bulk actions.
- Do not provide order creation, product management, user management, or export controls.

### Commercial

- Keep product catalog read-only.
- Keep order creation, with the authenticated commercial automatically recorded as the responsible commercial.
- Keep order list/detail and status badges only for orders created by that commercial; do not show the global queue or another commercial’s orders.
- Remove claim, mark-ready, ship, cancel, bulk status, and export actions. A commercial must never be able to trigger these through the UI or API.

### Shared UI/data concerns

- Centralize role labels, permission checks used for rendering, order status metadata, and transition labels instead of duplicating them across the admin and commercial panels.
- Show who changed the state and when where that information is useful.
- Show a “last updated” indicator and a non-blocking “refreshing” state when polling runs.
- Preserve cursor pagination and current filter behavior while making filters part of stable query keys.

## Client-side cache and refetch strategy

### Recommended approach

Add TanStack Query (`@tanstack/react-query`) as the client-side cache rather than using Next.js server caching for authenticated order data. The current order pages are session-scoped and role-scoped; a shared server cache could return another user's data if its key or invalidation is wrong.

Use server-rendered data as the initial query data, then let the client own subsequent reads and mutations:

- Add a query provider in the app layout.
- Query keys must include the authenticated user/role scope, endpoint, filters, and cursor. Never use a global `orders` key that can survive a user switch.
- On logout or session change, clear the query client before navigating to login or another account.
- Use the existing API routes as the source of truth; do not cache authorization decisions or mutation results indefinitely in the browser.

### Initial freshness policy

| Data | `staleTime` | Refetch policy | Reason |
|---|---:|---|---|
| Active order boards/lists | 30 seconds | Poll every 30 seconds while the tab is visible; refetch on focus/reconnect | Meets the requested freshness without a request storm |
| Order detail | 30 seconds | Refetch on focus and after any mutation | Detail is important but does not need aggressive background polling |
| Product catalog | 5 minutes | Refetch on focus; invalidate after a superadmin or product-manager mutation | Products change less often than orders |
| Read-only commercial/user lookup data | 5 minutes | Refetch on focus | Avoid repeated lookup requests while filtering orders |
| Export/download endpoints | No client cache | Request on demand | Files must reflect current filters and authorization |

Do not poll hidden tabs (`refetchIntervalInBackground: false`), offline clients, or screens that do not display live order state. Deduplicate simultaneous requests for the same query key. Use a bounded retry policy for transient GET failures and do not automatically retry authorization or validation errors.

### Mutation invalidation

After a successful create or status mutation:

- Invalidate the affected order detail and all relevant order-list queries immediately; do not wait for the 30-second interval.
- Prefer applying the returned order to the current list when safe, then invalidate in the background for authoritative ordering/pagination.
- On `409 Conflict`, discard the stale local mutation state and refetch the affected list/detail so the user sees the winning state.
- After product changes, invalidate product queries; after user creation, invalidate only the superadmin user query.
- Keep order creation and status mutation buttons disabled while their request is pending to avoid duplicate submissions.

### Performance guardrails

Measure the baseline request count and database query latency before enabling polling. After implementation, verify that:

- A visible order board makes no more than one list request per 30-second interval per unique query key.
- Hidden tabs stop interval requests.
- Multiple components share one in-flight request.
- Polling does not reset the user's current filter, cursor, or selected detail.
- The database has indexes supporting the filtered order queries.
- If production measurements show excess load, increase the interval for inactive views before reducing correctness; do not introduce a broad server cache without role-safe keys and invalidation tests.

## Implementation sequence

1. **Confirm business decisions**
   - Confirm the exact user-facing names for `CONFIRMED`, `PREPARING`, `READY`, and `SHIPPED`/“expedited”.
    - Confirm whether manager-created orders are assigned to a selected commercial; commercial-created orders are always owned by the creator.
    - Confirm the exact stock-manager cancellation scope: all status transitions, or only preparation/shipping transitions.
    - Confirm whether transition history is required for the first release.
  2. **Role foundation**
    - Add `SUPERADMIN`, `PRODUCT_MANAGER`, `ORDER_MANAGER`, and `STOCK_MANAGER` to the schema and TypeScript types.
    - Add explicit guards/capability helpers.
    - Seed/configure exactly three superadmins and one stock manager; leave product-manager and order-manager accounts available for future creation.

3. **Authorization and data model**
   - Update user/product/order routes and services.
   - Add the audit/history data if approved.
   - Add indexes and run contract generation/migrations.
  4. **Order API behavior**
    - Enable order creation for superadmins/order managers/commercials with the agreed manager-created-order assignment rule.
    - Restrict all status mutations to superadmins/order managers/stock managers.
    - Remove or harden commercial transition endpoints and preserve compare-and-set conflict handling.

5. **Role-specific UI**
   - Split navigation and pages by capability.
   - Update order forms, order-management controls, status displays, and read-only commercial screens.
   - Remove client-side actions that no longer match the permission matrix.
6. **Query cache**
   - Add TanStack Query provider and query hooks.
   - Hydrate from existing server-rendered initial data.
   - Add 30-second visible-order polling, focus/reconnect behavior, mutation invalidation, logout cleanup, and error states.
7. **Verification and tuning**
   - Run unit, integration, E2E, lint, and build checks.
   - Measure polling/query behavior and adjust only from observed load and latency.

## Testing and acceptance criteria

### Authorization tests

- Superadmin can create users, products, orders, and perform every approved order operation.
- Product manager can create/edit products and upload images, but receives `403` for user and order mutations.
- Order manager can create/manage/export orders, but receives `403` for user and product mutations.
- Stock manager can perform approved order status transitions, but receives `403` for user/product/order-creation/export routes.
- Commercial receives `403` for every user/product mutation and every order status/cancellation/shipping mutation.
- Direct API calls are denied even when the UI action is manually recreated.

### Order tests

- Superadmin and order manager can create an order with a valid responsible commercial.
- Commercial can create an order only for itself; product, stock, and other unauthorized roles cannot create orders.
- Invalid or unauthorized responsible-commercial IDs are rejected.
- Legal transitions succeed for superadmin/order manager/stock manager according to the approved matrix; illegal transitions return `409`.
- Concurrent transition attempts allow only one winner.
- Status history records the correct actor and before/after states when enabled.
- Commercial listing and detail endpoints return only orders created by that commercial; no other commercial’s orders are exposed.
- Existing product/name/price snapshots and order totals remain correct.

### Cache and UI tests

- A list is initially rendered from server data and then refreshed by the query client.
- Visible order lists refetch at approximately 30-second intervals.
- Hidden tabs stop interval polling and resume/refetch on focus.
- Mutations invalidate affected lists/details immediately.
- A `409` refreshes stale order state rather than leaving an optimistic incorrect state.
- Query keys isolate users, roles, and filters; logout clears cached authenticated data.
- Commercial screens show status changes for the commercial’s own orders but expose no state-changing controls.
- Playwright covers superadmin, product manager, order manager, stock manager, and commercial happy paths plus forbidden actions.
- `npm run lint`, `npm run test`, `npm run test:integration`, `npm run test:e2e`, and `npm run build` pass.

## Initial rollout and future expansion

The first deployment should provision:

- 3 `SUPERADMIN` accounts with complete access.
- 1 `STOCK_MANAGER` account with status-only access.
- The existing commercial accounts, migrated to `COMMERCIAL`.
- No product-manager or order-manager accounts yet.

The role model must nevertheless be implemented as a complete capability matrix now, so hiring a product manager or order manager later is an account-provisioning change rather than another authorization rewrite or database enum migration.

## Out of scope

- Delivery confirmation and a reachable `DELIVERED` transition.
- A public real-time WebSocket/SSE system.
- Long-term server-side caching of authenticated order responses.
- Automatic role promotion or unrestricted account provisioning outside the superadmin workflow.
- Replacing the existing session authentication mechanism.

## Approval checkpoints

Before implementation begins, approval is needed for the following decisions: exact status labels, manager-created-order ownership, whether the stock manager may cancel orders or only advance statuses, whether transition history is required now, and the exact process for selecting/identifying the three initial superadmin accounts. The rest of this document is the proposed implementation baseline.
