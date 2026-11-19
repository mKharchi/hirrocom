# Iteration 1 — Users and Authentication

## Summary

Build the first secure internal-app slice: a seeded administrator can log in, create commercial accounts, and list accounts. Commercials can log in and see a small “coming soon” dashboard. Products, orders, account editing, deletion, and deactivation are deferred.

Use REST endpoints under `/api/v1`, opaque server-stored sessions in secure cookies, a 24-hour session lifetime, French UI text, PostgreSQL-backed rate limiting, and automated unit, integration, and browser testing.

## Backend and data changes

- Extend the Prisma contract with:
  - `Session`: opaque-token hash, `userId`, expiry date, creation date, and last-used date; delete sessions when their user is deleted.
  - `AuthThrottle`: hashed username/IP key, failed-attempt count, rolling-window start, and lock expiry.
  - A `sessions` relation on `User`.
- Do not add `User.isActive`; do not change product or order models in this iteration.
- Add an idempotent admin-seed command. It reads `ADMIN_USERNAME` and `ADMIN_PASSWORD`, creates the first `ADMIN` only when that username does not already exist, and never logs the password.
- Require `TEST_DATABASE_URL` for automated database tests; tests must fail fast if it matches `DATABASE_URL`.
- Use Argon2id for password hashing. Normalize usernames to lowercase; require 3–64 characters using letters, digits, `.`, `_`, or `-`; require passwords of at least 12 characters.
- Store only the SHA-256 hash of a random 32-byte session token in PostgreSQL. Set the original token only in the `hirrocom_session` cookie with `HttpOnly`, `Secure` in production, `SameSite=Lax`, `Path=/`, and a 24-hour maximum age.
- Rate-limit failed logins to five attempts per normalized username/IP combination in 15 minutes. Return `429` with `Retry-After` while locked; clear the throttle record after a successful login. Deploy behind a proxy that overwrites forwarded-IP headers.

## API and authorization

- `POST /api/v1/auth/login`
  - Accept `{ username, password }`.
  - Return the safe user object `{ id, username, name, role }` and set the session cookie.
  - Return a generic `401` for invalid credentials; never reveal whether a username exists.
- `POST /api/v1/auth/logout`
  - Delete the current server-side session if present, clear the cookie, and return `204`.
- `GET /api/v1/auth/me`
  - Return the authenticated safe user object or `401`.
- `GET /api/v1/users?limit=&cursor=`
  - Require `ADMIN`.
  - Return paginated safe user records, excluding password hashes and session data.
- `POST /api/v1/users`
  - Require `ADMIN`.
  - Accept `{ name, username, password }`.
  - Create only `COMMERCIAL` users, setting `createdById` to the authenticated admin.
  - Return `201` with the safe user record; return `409` for a duplicate username and `422` for validation failures.
- Centralize request validation, session lookup, role guards, error formatting, and database access in shared server services. Every protected page and route must use these guards; no authorization decisions may be made only in the browser.

## Minimal French UI

- Replace the starter page with a redirect to `/connexion` or the authenticated user’s role landing page.
- `/connexion`: French username/password form, generic login failure message, and safe redirect after authentication.
- `/admin/utilisateurs`: protected admin page with a paginated commercial-user list, creation form, validation feedback, and logout control.
- `/commercial`: protected commercial landing page showing the logged-in user and a French message that order management arrives in iteration 2.
- An admin reaching commercial routes and a commercial reaching admin routes receive a safe redirect to their own landing page.
- Use the REST API from the UI; do not introduce server actions as an alternative interface in this iteration.

## Testing and acceptance

- Add unit tests for username/password validation, Argon2 hashing and verification, session token hashing/expiry, authorization guards, and throttle-window behavior.
- Add route integration tests against the dedicated PostgreSQL test database for login, logout, `me`, admin-only user creation/listing, duplicate usernames, invalid credentials, expiry, role denial, and rate limiting.
- Add Playwright tests for:
  - seeded admin login and logout;
  - admin creation of a commercial account and its appearance in the list;
  - commercial login and landing on the pending dashboard;
  - commercial denial when visiting `/admin/utilisateurs`.
- Provide scripts for linting, unit tests, integration tests, browser tests, and the full suite. The full suite must run migrations only against `TEST_DATABASE_URL`.
- Manual acceptance: seed the admin, log in via the French UI, create a commercial, verify the commercial cannot access the admin list, then log out and confirm protected pages redirect to `/connexion`.

## Assumptions

- Iteration 1 is the complete plan scope; product and order backend/UI will be designed separately for iteration 2.
- The first administrator is created only through environment-based seeding; there is no public registration or setup endpoint.
- Admins can create and list commercial users only. Editing, password reset, deletion, additional admin creation, and user deactivation are intentionally deferred.
- The application is same-origin and internal; no external/mobile API clients or cross-origin access are supported in this iteration.
