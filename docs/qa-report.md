# Sheetal E-commerce Platform QA Report

## Executive summary

The storefront, admin, and API pass the available static checks and builds.
Focused browser smoke tests and API tests also passed for reachable behavior.
Three verified issues were fixed during the audit: nonce-based CSP rendering,
the API's overly broad inline-script policy, and a clothing product-card action
that bypassed size selection.

This is **not a production-readiness sign-off**. PostgreSQL and the API were
unavailable during the audit, no application environment files were present,
and several customer and admin screens explicitly use demo or mock data.
Consequently, database-backed commerce, provider operations, and complete
customer/admin journeys have not been verified end to end.

## Scope and limitations

- Reviewed the storefront, admin, API, Prisma schema, security controls, and
  documented integration behavior.
- Ran repository lint, typecheck, production build, Prisma validation, API
  tests, and dependency audits.
- Smoke-tested the locally built production storefront, including the
  homepage, listing, search, category filtering, and clothing product-card
  navigation.
- Checked production-preview CSP headers against rendered script nonces.
- Could not run live registration, checkout/payment, order fulfilment, refunds,
  returns, inventory updates, or database-integrity workflows: the API and
  PostgreSQL were not running, application environment files were absent, and
  external-provider credentials were not configured.
- The production-preview homepage timing below is a local sample, not a
  representative load test or Core Web Vitals result.

## Test results

| Area | Result | Evidence / limitation |
|---|---|---|
| Workspace lint | Passed | `npm run lint` passed across workspaces. |
| Workspace typecheck | Passed | `npm run typecheck` passed across workspaces. |
| Production build | Passed | `npm run build` passed for storefront, admin, and API. |
| API unit tests | Passed | 16 unit tests passed. |
| API integration tests | Passed | 15 integration tests passed, including CSP policy coverage. |
| Prisma schema validation | Passed | `npm run db:validate` passed. |
| Dependency audit | Passed | `npm audit` reported zero vulnerabilities. |
| Modified-file formatting | Passed | Prettier passed for files changed during this audit. |
| Repository formatting check | Failed | `npm run format:check` reports pre-existing formatting issues in [README.md](../README.md) and [forgot-password/page.tsx](../apps/storefront/src/app/forgot-password/page.tsx); these unrelated files were not changed. |
| Storefront smoke tests | Passed, limited | Homepage, listing, `linen` search, and category filter rendered; clothing-card action navigated to size selection instead of adding an unconfigured variant. |
| Admin/API workflow | Blocked | Admin login could not reach API port 4000; PostgreSQL port 5432 was unavailable. |
| Customer checkout and order flows | Not verified | API/database and provider configuration were unavailable; some account/order pages are demo flows. |
| Admin operations | Not verified | Product/order screens include mock-data behavior; live APIs were unavailable. |

### Requested workflow coverage

| Workflow group | Status |
|---|---|
| Customer registration, login, checkout, payment, order confirmation/tracking, returns | **Blocked / not end-to-end tested**; environment dependencies absent, and some account/order experiences use demo data. |
| Product browsing, search, filtering, product detail, cart, wishlist | **Partially smoke-tested** in the storefront; this does not verify persisted carts or API-backed commerce. |
| Admin login, product/inventory/order/coupon/customer/refund management, reports | **Blocked / not end-to-end tested**; API/database unavailable and multiple management screens are mock UI. |
| API validation, auth boundaries, CSRF, rate limits, payment/webhook and shipping tests | **Automated tests passed where covered**; these do not substitute for database-backed integration or deployed-provider tests. |
| Database integrity and migrations against PostgreSQL | **Not verified**; schema validation passed, but no database was available. |
| Performance and Core Web Vitals | **Not fully measured**; only a local production-preview smoke sample was available. |

## Verified fixes

1. **Nonce CSP and rendering mode:** Both Next.js root layouts now read request
   headers to force dynamic rendering, so each request's CSP nonce can match
   the scripts rendered in that response.
2. **API CSP scope:** JSON/API responses now use a strict CSP. Inline script
   and style allowances are confined to interactive `/api-docs`; an API
   integration test checks the policy split.
3. **Clothing quick action:** Product cards for clothing now link to the
   product detail/size-selection flow rather than adding an item without a
   selected size or variant.

The first two changes passed a full build and a local production-preview
check; the third passed a browser smoke test. These results do not replace
validation behind the production CDN or on real customer devices.

## Security findings

The following issues were identified and fixed during this audit. They are
listed with their current code locations; no open security findings from this
focused review are known.

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟡 MEDIUM | [app.ts](../apps/api/src/app.ts) | 35-36, 113-130 | The API previously allowed inline scripts/styles too broadly, weakening CSP protection if unsafe content were introduced. Fixed: strict API-wide policy; inline allowances are scoped to `/api-docs`. | 9/10 |
| 2 | 🟡 MEDIUM | [storefront layout](../apps/storefront/src/app/layout.tsx); [admin layout](../apps/admin/src/app/layout.tsx) | 30; 19 | Nonce-based CSP was paired with potentially prerendered HTML, leaving rendered scripts without the per-request nonce and risking script blocking or pressure to weaken CSP. Fixed by forcing dynamic rendering in both root layouts. | 9/10 |

Automated API tests exercise authentication/security boundaries, CSRF, rate
limits, payment/webhook signatures, configuration secrecy, and shipping
behavior. They do not establish complete authorization/IDOR coverage across
database-backed resources. The broader OWASP review is therefore limited to
available source, tests, and configuration; it is not a formal penetration
test or independent security certification.

## Performance observations and recommendations

- Local production-preview homepage sample: TTFB approximately **23 ms**,
  DOMContentLoaded approximately **134 ms**, load approximately **143 ms**,
  and document transfer approximately **19 KB**.
- These are single-run localhost measurements. They do not represent network
  latency, server load, cache behavior, real-user metrics, or Core Web Vitals.
- Measure LCP, INP, CLS, and p75 field performance using a deployed
  production-like environment and representative mobile devices.
- Load-test API and database paths after PostgreSQL and Redis are configured;
  include concurrent browsing, search, checkout, webhook retries, and
  inventory contention.
- Reassess caching/CDN strategy for pages forced dynamic to support per-request
  CSP nonces. Preserve nonce correctness while measuring cache hit rate and
  server rendering cost.
- Confirm image dimensions, responsive variants, lazy loading, and delivery
  from the production image/CDN pipeline under realistic network conditions.

## Remaining issues and release recommendations

1. Provision PostgreSQL and a correctly configured API environment; run
   migrations and seed only a non-production environment, then test database
   integrity and backup/restore.
2. Configure sandbox payment and shipping credentials, then test successful,
   failed, pending, duplicate, replayed, and out-of-order provider events
   end to end. Reconcile provider state against persisted orders and payments.
3. Replace or clearly gate mock/demo customer and admin workflows before
   advertising them as operational. Connect product/order/refund management,
   account order history, tracking, and returns to authorized APIs.
4. Run end-to-end authorization tests for cross-customer access, every admin
   permission, and sensitive refund/inventory actions against a real test
   database.
5. Use a shared Redis-backed rate-limit store before horizontal API scaling;
   verify production cookie, CSRF, CORS, security-header, and CSP behavior
   behind the deployed proxy/CDN.
6. Resolve the existing formatting violations in `README.md` and
   `apps/storefront/src/app/forgot-password/page.tsx` in a separate,
   appropriately scoped change.
7. Add durable email delivery/retry and operational monitoring for payment,
   webhook, authentication, rate-limit, and order-processing failures.

## Deployment readiness

**Not ready for production deployment.** The codebase builds and focused
automated checks pass, but production readiness is blocked by the unavailable
API/database environment, missing secrets/provider configuration, unverified
database-backed workflows, and user-facing mock/demo operations. Resolve the
blockers above and repeat the end-to-end, security, and performance checks in
a production-like staging environment before launch.
