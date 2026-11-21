# Hirrocom

Hirrocom is an internal commercial and order-management application for a small e-commerce operation. Administrators manage products and commercial accounts, while commercial users browse the catalog and create orders on behalf of real clients.

## Main features

- Administrator authentication and commercial-account management.
- Product catalog creation and maintenance.
- Product availability control.
- Order creation on behalf of clients.
- Client details, order lines, quantities, and calculated totals.
- Separate administrator and commercial interfaces.
- Unit, integration, and end-to-end tests.

## Technology stack

- **Next.js 16** with the App Router and React 19.
- **TypeScript** for application code.
- **Tailwind CSS 4** for styling.
- **Prisma 8** with PostgreSQL as the database layer.
- **Zod** for validation.
- **Argon2** for password hashing.
- **Vitest** for unit and integration tests.
- **Playwright** for end-to-end tests.
- **Docker Compose** for the local PostgreSQL database.

## Global project structure

```text
hirrocom/
├── src/
│   ├── app/                  # Next.js routes, pages, layouts, and API handlers
│   │   ├── admin/            # Administrator pages and UI panels
│   │   │   ├── composants/   # Shared administration components
│   │   │   ├── produits/     # Product management interface
│   │   │   └── utilisateurs/ # Commercial-account management interface
│   │   ├── commercial/       # Commercial catalog and order interface
│   │   ├── connexion/        # Login page and form
│   │   ├── components/       # Shared application components
│   │   └── api/v1/           # Versioned HTTP API
│   │       ├── auth/         # Login, logout, and current-user endpoints
│   │       ├── products/     # Product endpoints
│   │       ├── upload/       # Product-image upload endpoint
│   │       └── users/        # User-management endpoints
│   ├── lib/
│   │   ├── auth/             # Authentication, sessions, passwords, and validation
│   │   └── products/         # Product services, types, and validation
│   └── prisma/
│       ├── contract.d.ts     # Generated TypeScript database contract
│       ├── contract.json     # Generated database contract metadata
│       └── contract.prisma   # Prisma contract used by migrations
├── migrations/               # Database migration history and snapshots
├── scripts/                  # Database test runner and administration scripts
├── tests/
│   ├── unit/                 # Validation, password, and service unit tests
│   ├── integration/          # Database-backed service tests
│   └── e2e/                  # Playwright browser tests
├── docs/                     # Requirements and project planning documents
├── public/uploads/products/  # Uploaded product images
├── compose.yaml              # Local PostgreSQL container configuration
├── prisma.config.ts          # Prisma configuration
├── vitest.config.ts          # Unit-test configuration
├── vitest.integration.config.ts
├── playwright.config.ts      # Browser-test configuration
└── package.json              # Scripts and dependencies
```

> The Next.js route tree under `src/app` also contains `layout.tsx`, `page.tsx`, and `globals.css`, which provide the root application layout and global styles.

## Application architecture

### Pages and interfaces

- `/connexion`: login interface shared by both roles.
- `/admin/produits`: product catalog management.
- `/admin/utilisateurs`: commercial-user account management.
- `/commercial`: product catalog and order entry for commercial users.

### API

The application exposes versioned JSON endpoints under `/api/v1`:

- `auth/login`, `auth/logout`, and `auth/me`: authentication and session management.
- `products`: product listing and product management.
- `upload`: product-image upload.
- `users`: commercial-user management.

### Domain models

- **User**: an authenticated person with an administrator or commercial role.
- **Product**: an identified catalog item containing a name, picture, price, and availability state.
- **Order**: an order associated with the commercial who created it.
- **Order line**: a product reference, quantity, and historical price or product snapshot.
- **Client**: the real client's name, phone number, wilaya, and commune attached to an order.

### Business flow

1. An administrator signs in and creates commercial accounts.
2. The administrator creates products and defines their availability.
3. A commercial signs in and consults the available catalog.
4. The commercial creates an order for a real client, adds products, and sets quantities.
5. The application calculates the order total and saves the order with its client and commercial information.
6. The administrator can consult recorded orders and, in future iterations, manage statuses or export reports.

## Local setup

### Prerequisites

- Node.js 20 or newer.
- npm.
- Docker Desktop.

### 1. Install dependencies

```bash
npm install
```

### 2. Configure PostgreSQL

Copy `.env.example` to `.env` if it does not exist, then start PostgreSQL:

```bash
docker compose up -d --wait
```

The local database is exposed at `localhost:5434`. Docker Compose uses the `postgres_data` volume to preserve the database between restarts.

### 3. Initialize or update the database

```bash
npx prisma db init
```

Use the project's migration workflow as needed when schema changes are introduced.

### 4. Start the application

```bash
npm run dev
```

Open `http://localhost:3000`.

## Available scripts

```bash
npm run dev              # Start Next.js in development mode
npm run build            # Create a production build
npm run start            # Start the production build
npm run lint             # Run ESLint
npm run contract:emit    # Emit the Prisma database contract
npm run seed:admin       # Seed an administrator account
npm test                 # Run unit tests
npm run test:watch       # Run unit tests in watch mode
npm run test:integration # Run integration tests with a test database
npm run test:e2e         # Run Playwright end-to-end tests
```

## Docker commands

```bash
# Start PostgreSQL and wait until it is healthy
docker compose up -d --wait

# Stop PostgreSQL while preserving data
docker compose down

# Delete PostgreSQL and its persisted data
docker compose down -v
```

## Documentation

Additional project documentation is available in `docs/`:

- `docs/cahier-charge.md`: project scope and objectives.
- `docs/functionalities.md`: role-based functionalities and business rules.
- `docs/models.md`: initial domain-model notes.
- `docs/planning/iteration-1.md` and `docs/planning/iteration-2.md`: iteration planning.
