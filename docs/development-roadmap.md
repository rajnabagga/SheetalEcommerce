# Development Roadmap

This is a dependency-ordered proposal, not a task execution plan. Confirm
market/tax/shipping policy, hosting, identity choices, and launch success
criteria before scheduling phases. Keep increments deployable and feature
flagged where appropriate.

## Phase 0 — Product and operational decisions

- Confirm launch market, currency, tax/invoice requirements, privacy/retention,
  returns window, shipping zones/rates, guest checkout policy, and fulfillment
  workflow.
- Agree traffic/availability objectives, support hours, RPO/RTO, hosting, and
  deployment environments.
- Resolve authentication flow: Auth.js provider(s), email verification,
  account recovery, and staff MFA/SSO requirement.
- Confirm Razorpay account/capture/refund policy and webhook endpoints;
  Cloudinary transformations/upload policy; Resend domains/templates.
- Define pricing, promotion stacking, stock reservation timeout, order states,
  and cancellation/refund rules.

**Exit:** signed-off domain rules, threat model, architecture decisions, and
provider sandbox accounts; no secrets committed.

## Phase 1 — Repository and platform foundations

- Convert the current root Next app into the proposed workspace in a controlled
  change; preserve the working storefront and its assets.
- Add strict TypeScript, shared lint/format/test settings, environment
  validation, CI checks, local PostgreSQL/Redis setup, and safe secret
  placeholders.
- Create Express API health/readiness, request IDs, structured error handling,
  logging, input validation, security headers, and versioned route composition.
- Add Prisma package, initial migrations, generated client, migration
  validation, deterministic non-production seed, and integration-test setup.
- Establish staging deployment, monitoring, database backup, and restore
  practice.

**Exit:** repeatable clean install, migration, test, build, and staging deploy.

## Phase 2 — Identity, authorization, catalog, and admin base

- Implement Auth.js sign-in/session lifecycle, account recovery/verification,
  staff role/permission checks, and session revocation.
- Build catalog/category/variant/media schema and CRUD; implement Cloudinary
  upload signing and safe asset lifecycle.
- Build public catalog, category, product detail, sitemap/SEO metadata, and
  PostgreSQL search/facets.
- Create minimum admin shell and product/category/media management.
- Add audit events for staff access and catalog changes.

**Exit:** anonymous browsing and least-privilege catalog operations work in
staging; unpublished data stays private.

## Phase 3 — Cart, inventory, pricing, and checkout preparation

- Implement guest/customer cart persistence and merge; reprice at every
  authoritative boundary.
- Add inventory ledger, conditional stock updates, reservations/expiry, and
  admin adjustments.
- Implement coupon/promotion validation, shipping method/quote, and tax
  calculation based on confirmed market rules.
- Build checkout UI with server-side quote and address validation.
- Add concurrency tests for overselling, coupon limits, duplicate requests,
  and reservation expiry.

**Exit:** checkout quote is deterministic, totals reconcile, and concurrent
checkout cannot allocate more stock than allowed.

## Phase 4 — Orders, payments, and customer account

- Persist pending order and immutable snapshots transactionally; add explicit
  order state machine and order history.
- Integrate Razorpay sandbox: create order/payment attempt, verify signatures,
  accept and deduplicate webhooks, reconcile ambiguous outcomes.
- Add transactional outbox and Resend templates for verified lifecycle
  notifications.
- Build customer dashboard, order history, cancellation rules, and shipping
  tracking references.
- Add payment/refund webhook replay, sandbox end-to-end, and staff audit tests.

**Exit:** sandbox order-to-payment flow survives provider retries/out-of-order
events without duplicate order, capture, or refund state.

## Phase 5 — Fulfillment, returns, reviews, and merchandising

- Implement shipment records, staff fulfillment transitions, customer
  tracking/status, return requests, refund approval, and inventory disposition.
- Add review eligibility/moderation, wishlist, recently viewed, banners,
  homepage modules, and discount campaigns.
- Add admin roles, customer support tools, SEO controls, and configuration
  management with auditable permissions.

**Exit:** operational staff can complete an order, handle a return, and
moderate content from the dashboard without direct database edits.

## Phase 6 — Hardening and launch readiness

- Security review, dependency/license review, threat-model review, penetration
  testing by authorized parties, and secrets rotation drill.
- Load test browse/search/checkout/webhook paths with production-like data;
  tune query plans, indexes, connection pools, and cache policy.
- Test accessibility, responsive layouts, recovery/account deletion, data
  retention, backups/restore, alerting, and incident runbooks.
- Run Razorpay end-to-end validation in approved live mode with controlled
  transaction/refund procedures.
- Canary/limited launch, monitor error/payment/support metrics, then scale
  traffic and operations gradually.

**Exit:** named owners approve launch checklist, open risks have mitigation,
restore and incident drills pass, and agreed SLOs are met.

## Phase 7 — Scale based on evidence

Potential additions only after measured need: dedicated search service,
external queue, read replicas, regional CDN/cache tuning, reporting warehouse,
separate service extraction, or multi-region architecture. Use observed
profiles and failure modes to justify each addition.

## Definition of done per increment

Code-reviewed changes; types/lint/tests/build pass; migrations are reversible
or have a documented forward-recovery plan; authorization and critical
business-rule tests exist; telemetry/runbook updated; staging deployment
verified; no secrets or real customer/payment data in fixtures.
