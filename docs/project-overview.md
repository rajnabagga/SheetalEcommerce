# Sheetal E-commerce Platform — Project Overview

## Purpose

Build a secure, maintainable commerce platform for Sheetal: a fashion and
accessories storefront, customer account area, and role-protected operations
dashboard. This document set is the architecture baseline; it does not
implement the backend or connect live payment, email, or media services.

## Product goals

- Let customers discover products, search/filter/sort the catalog, and buy
  confidently on mobile and desktop.
- Keep prices, inventory, promotions, payments, and order state authoritative
  on the server.
- Give authorized staff the tools to operate the catalog, fulfillment, support,
  merchandising, and reporting workflows.
- Protect customer and payment data, provide traceable administrative actions,
  and recover safely from retries and third-party outages.
- Start with a modular monolith and a small operational footprint; extract
  services only when measured scale or independent ownership justifies it.

## Scope

### Customer experience

Homepage and curated content; category and product listing/detail pages;
search, filters, sorting, recently viewed products; persistent cart and
wishlist; account registration and login; address book; checkout; order
history, status/tracking, returns; product reviews; coupons and offers.

### Administration

Analytics; product, variant, category, inventory, and media management; orders,
customers, coupons, discounts, banners, homepage content, reviews, payments,
shipping, returns/refunds, reports, staff roles/permissions, SEO, and site
configuration.

### Platform foundations

Versioned REST API; PostgreSQL with Prisma; authentication and authorization;
Razorpay; Cloudinary; Resend; Redis; structured logs, metrics, tracing,
background work, migrations, backups, and CI/CD.

## Non-goals for the first release

- Microservices, Kubernetes, multi-region writes, event streaming, or a
  generalized marketplace/multi-vendor system.
- Storing card details or treating a browser redirect as proof of payment.
- Building a separate search cluster before PostgreSQL search is measured to
  be insufficient.
- Promising real-time carrier tracking without a carrier integration.
- Treating the current sample product data, imagery, newsletter response, or
  checkout preview as production data or functionality.

## Initial assumptions and decisions

| Topic | Initial decision |
|---|---|
| Store | Single Sheetal merchant and catalog |
| Market | India-first; INR prices; local tax, privacy, and consumer rules must be verified before launch |
| Web apps | Separate Next.js App Router applications for the customer storefront and admin |
| API | Separate TypeScript/Express process, versioned under `/api/v1` |
| Data | PostgreSQL is the source of truth; Prisma migrations are committed |
| Architecture | Modular monolith: one API deployment, one primary database, explicit domain modules |
| Search | PostgreSQL full-text/trigram and indexed facets for the initial catalog |
| Media | Cloudinary stores/serves images; PostgreSQL stores metadata and references |
| Cache | Redis for bounded, disposable cache/rate-limit workloads; cache is never authoritative |
| Payments | Razorpay order/payment flow with verified webhooks and reconciliation |
| Email | Resend called through an outbox/worker; delivery is retryable and idempotent |
| Deployment | Independently deployable web and API processes, managed PostgreSQL/Redis, object/media provider |

These are working assumptions, not legal or provider guarantees. Confirm market,
tax, fulfillment, retention, recovery objectives, expected traffic, and hosting
choices before production launch.

## Quality attributes

- **Security:** least privilege, secure session handling, input validation,
  verified webhook signatures, auditability, secret rotation, and no card data
  in the platform.
- **Correctness:** transactional order/inventory/payment transitions;
  idempotent retries; immutable order line price/address snapshots.
- **Availability:** graceful degradation for non-critical integrations;
  backups and tested restoration; bounded external calls and retries.
- **Performance:** server-rendered catalog pages, indexed pagination, optimized
  images, explicit cache policy, and measured query budgets.
- **Maintainability:** domain-oriented modules, typed contracts, schema
  validation at boundaries, shared error conventions, and automated checks.
- **Accessibility:** semantic controls, keyboard-operable flows, visible
  validation/error states, and WCAG 2.2 AA as the target.

## Success measures

Track conversion and checkout completion, search zero-result rate, add-to-cart
rate, payment authorization/capture/refund outcomes, oversell incidents, order
fulfillment latency, support contacts, error rate, p95 API/page latency, and
recovery-test outcomes. Establish numeric service-level targets after expected
traffic and business hours are agreed.

## Proposed folder structure

The repository is organized as an npm workspace. The following target
structure keeps the customer storefront and administration UI in separate
Next.js applications. Feature modules are added in later implementation phases.

```text
ecommerce-platform/
├── apps/
│   ├── storefront/                   # Next.js App Router customer application
│   │   ├── src/app/
│   │   ├── src/components/
│   │   ├── src/lib/
│   │   └── public/
│   ├── admin/                        # Separate Next.js App Router staff application
│   │   └── src/app/
│   └── api/                          # Express REST API and worker entry points
│       └── src/
│           ├── app.ts                # middleware and route composition
│           ├── server.ts             # process lifecycle
│           ├── modules/              # catalog, cart, checkout, orders, etc.
│           ├── middleware/           # auth, validation, errors, request context
│           ├── integrations/         # Razorpay, Cloudinary, Resend, Redis
│           ├── jobs/                 # outbox and bounded background jobs
│           └── observability/
├── packages/
│   ├── database/                     # Prisma schema, client, migrations
│   ├── shared/                       # shared runtime constants
│   ├── validation/                   # shared Zod schemas
│   ├── types/                        # shared TypeScript contracts
│   └── ui/                           # reusable React UI components
├── docs/
├── infra/                            # deployment/IaC, runbooks, dashboards
├── .github/workflows/
├── package.json                      # workspace scripts
└── README.md
```

In the API, each `modules/<name>/` should contain its route/controller,
request/response schemas, application service, domain rules, and repository
boundary. Keep Prisma access in the module's repository or narrowly scoped
data-access layer. Avoid a generic repository framework.

## Reading order

1. [System architecture](./system-architecture.md)
2. [Database schema](./database-schema.md)
3. [API documentation](./api-documentation.md)
4. [Feature list](./feature-list.md)
5. [Development roadmap](./development-roadmap.md)
6. [Security guidelines](./security-guidelines.md)
7. [Third-party integrations](./third-party-integrations.md)
