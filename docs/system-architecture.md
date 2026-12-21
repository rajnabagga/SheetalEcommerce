# System Architecture

## Architecture choice

Use a **modular monolith with two application processes**: a Next.js web app
and a TypeScript/Express API. They share typed contracts and a Prisma database
package, not business logic hidden in UI components. A worker process may run
from the API codebase for outbox delivery and scheduled work. Deploy and scale
web, API, and worker independently when needed; keep domain ownership and
transactions in one API and PostgreSQL database initially.

This keeps deployment and data consistency simple while preserving clear
module seams. Do not split modules into network services until a concrete
scaling, availability, or ownership requirement makes the additional
distributed-systems cost worthwhile.

## Context and request flow

```text
Browser
  ├── Storefront Next.js app (customer pages and same-origin BFF)
  ├── Admin Next.js app (staff pages and same-origin BFF)
  └── Auth.js secure session cookie(s)              │
                                                    v
                                               Express API
                                   ┌────────────────┼────────────────┐
                                   v                v                v
                              PostgreSQL         Redis          Integrations
                              (source of truth)  (cache/limits)  Razorpay
                                                                 Cloudinary
                                                                 Resend
                                                    ^
                                                    │
                                     Outbox worker ──┘
```

**Trust boundary:** the browser does not receive database credentials,
provider secrets, or long-lived API credentials. Prefer same-origin BFF
requests for authenticated browser mutations. Next.js server code calls the
private API over authenticated service-to-service transport. If public
third-party API clients are later required, design a separate OAuth/client
credential policy rather than exposing internal service credentials.

## Application responsibilities

### Next.js storefront and admin applications

- The storefront owns customer-facing App Router routes; the separate admin
  app owns staff-facing routes. Both use App Router and TypeScript.
- Server Components for public catalog/content reads where they improve
  initial render and SEO; client components for interactive filters, cart,
  forms, and admin controls.
- Each app may use same-origin Route Handlers/Server Actions as a narrow BFF:
  validate its session, apply CSRF protections for cookie-authenticated
  mutations, call the API, and return a stable client-safe response.
- Auth.js session management. Keep tokens and provider secrets server-only.
- Zustand only for ephemeral client state (cart UI, filter state, optimistic
  interaction). Persist no authoritative prices, stock, permissions, or order
  status in client storage.
- React Hook Form and Zod for forms; server/API validation remains mandatory.
- Tailwind and shadcn/ui for consistent accessible UI primitives.

### Express API

- Owns business rules, authorization enforcement, authoritative pricing,
  inventory reservation, checkout/order/payment state transitions, and
  persistence.
- REST routes are thin: parse/validate, authenticate/authorize, call an
  application service, map result to HTTP. Domain services do not depend on
  Express request/response objects.
- Prisma transactions cover operations that must commit atomically.
- Module boundaries own their data access; shared cross-module workflows use
  explicit application services rather than importing another module's
  internals.
- Central middleware provides request IDs, security headers, body limits,
  authentication, rate limiting, schema validation, and error mapping.

### Worker

- Processes a PostgreSQL-backed transactional outbox for email and
  integration-side effects. Claims work with leases/`FOR UPDATE SKIP LOCKED`,
  retries transient errors with backoff, caps attempts, records terminal
  failures, and supports replay.
- Handles scheduled expiry of inventory reservations/coupons and other
  bounded maintenance tasks.
- Redis can provide short-lived coordination where useful, but PostgreSQL
  outbox records are the durable work source initially. Add a dedicated queue
  only when throughput or operational requirements justify it.

## Backend modules

| Module | Owns |
|---|---|
| Identity & access | customer/staff identities, sessions integration, roles, permissions |
| Catalog | products, variants, categories, attributes, media references, SEO |
| Discovery | search, filtering, sorting, recently viewed |
| Cart & wishlist | customer/guest cart and wishlist, merge on sign-in |
| Pricing & promotions | price rules, coupons, eligibility, stacking policy |
| Inventory | stock, reservations, adjustments, ledger |
| Checkout | address validation, shipping quote, tax/discount calculation, checkout intent |
| Orders | immutable order snapshots, status transitions, cancellation |
| Payments | Razorpay order/payment/refund records and webhook reconciliation |
| Fulfillment | shipments, tracking references, delivery updates |
| Returns | return requests, item disposition, refund coordination |
| Reviews | moderation, verified purchase association |
| Content & configuration | banners, homepage slots, storefront settings |
| Customers | profile, addresses, support/admin views |
| Notifications | outbox, templates, Resend delivery |
| Reporting & audit | operational reports, audit events, analytics read models |

The admin app is a separate deployable UI over the same API and data, not a
second source of business rules. Choose deployment hostnames and Auth.js
cross-app session/SSO behavior before implementing authentication; do not
assume sharing a cookie between origins without an explicit secure design.

## Data and consistency

- PostgreSQL is authoritative. Redis is disposable; a cache miss must never
  change a business decision.
- Store monetary amounts as integer minor units with an ISO currency code.
  Serialize amounts as decimal strings in JSON to avoid JavaScript integer
  precision surprises.
- Store product/order price and address snapshots on order lines/orders so
  later edits cannot rewrite purchase history.
- Reserve stock and create the pending order/payment attempt in a database
  transaction. Use a unique idempotency key and explicit state transitions.
- Never mark an order paid based on a client return URL. Verify payment
  signatures/webhooks, deduplicate provider events, and reconcile ambiguous
  states.
- Publish notifications after commit via a transactional outbox. Do not call
  Resend or Cloudinary inside an open database transaction.
- Use UTC timestamps (`timestamptz`) and an explicit display timezone at the
  UI boundary.

## Caching and search

- Begin with PostgreSQL search using full-text/trigram search and indexed
  filters. Use stable cursor pagination for large or changing result sets.
- Cache public, versioned catalog/content reads in Redis only where measured
  beneficial. Use short TTLs plus explicit invalidation on admin changes.
- Do not cache personalized prices, cart totals, stock reservations, private
  customer data, or authorization decisions as public content.
- Set HTTP/CDN cache headers explicitly. Never publicly cache customer/admin
  pages or authenticated API responses.

## Reliability and observability

- One error envelope and request ID across BFF/API; redact secrets and
  personal/payment data from logs.
- Instrument structured logs, request/DB/external-call latency, error rates,
  webhook lag, outbox age, payment reconciliation backlog, and inventory
  reservation expiry.
- Apply connection pooling appropriate to the host and Prisma runtime;
  configure bounded timeouts and concurrency on external calls.
- Health endpoints: liveness (process is alive) and readiness (required
  dependencies are available); do not expose credentials or internals.
- Retry only transient, idempotent work with bounded exponential backoff and
  jitter. Circuit-break or degrade optional services rather than cascading.
- Use managed PostgreSQL backups and regularly test point-in-time restore.
  Define RPO/RTO and incident procedures before launch.

## Deployment and environment separation

Separate development, test, staging, and production credentials and data.
Deploy web, API, and worker as separate processes from a reviewed immutable
build. Apply additive database migrations before code requiring new fields;
remove obsolete fields only in a later deployment after all readers/writers
have migrated. Use TLS, private networking for database/Redis, secret
management, centralized logs/metrics, and an audited rollback procedure.

## Proposed workspace layout

See the proposed npm workspace tree in
[project overview](./project-overview.md#proposed-folder-structure).
