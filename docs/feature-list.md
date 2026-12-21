# Feature List and Acceptance Boundaries

Priority labels: **P0** required for a safe initial launch; **P1** valuable
next increment; **P2** later optimization or expansion. A visible UI without a
working backend workflow does not count as complete.

## Customer storefront

| Feature | Priority | Scope / completion boundary |
|---|---:|---|
| Homepage | P0 | Published content and banners, responsive layout, SEO metadata; admin-controlled sections |
| Product listing | P0 | Published/in-stock visibility policy, cursor pagination, accessible cards |
| Product detail | P0 | Variants, media/alt text, price, availability, policies, related products |
| Categories | P0 | Hierarchical categories, valid slugs, canonical URLs |
| Search | P0 | PostgreSQL search, empty/error states, bounded query, search analytics |
| Filters and sorting | P0 | Supported category/price/size/color facets; whitelisted deterministic sort |
| Shopping cart | P0 | Guest and signed-in persistence, merge on login, server recalculation, quantity limits |
| Customer registration/login | P0 | Auth.js integration, email verification/recovery, abuse protection, session revocation |
| Checkout | P0 | Address, shipping option, tax/discount calculation, stock reservation, idempotency |
| Payment | P0 | Razorpay order creation, verified callback/webhook, reconciliation, clear failure/retry |
| Order history | P0 | Customer-scoped orders with item/total snapshots |
| Order tracking | P0 | Internal fulfillment state and carrier reference; live tracking only if carrier is integrated |
| Customer dashboard | P0 | Profile, addresses, order list/detail, privacy/account actions |
| Offers/coupons | P0 | Server-side eligibility and limits; explain invalid/expired codes safely |
| Wishlist | P1 | Authenticated saved products, stable behavior when product becomes unavailable |
| Recently viewed | P1 | Capped list; guest identifier minimized and retention bounded |
| Product reviews | P1 | Verified purchase policy, moderation, abuse/spam controls |
| Returns/refunds | P0 | Eligibility windows, reason/items, staff decision, provider refund reconciliation |

## Admin dashboard

| Feature | Priority | Scope / completion boundary |
|---|---:|---|
| Admin dashboard analytics | P1 | Defined metrics and time windows; aggregate queries/read model, not arbitrary SQL |
| Product management | P0 | Draft/publish/archive, variants/SKUs, price, SEO, media |
| Category management | P0 | Hierarchy, slug, ordering, visibility, cycle prevention |
| Inventory management | P0 | Stock adjustments with reason/actor, reservations, movement ledger |
| Order management | P0 | Search/filter, detail, validated transitions, audit trail |
| Customer management | P0 | Minimal support view, scoped PII access, disable/session-revoke workflow |
| Coupon management | P0 | Dates, limits, eligibility, validation preview, usage history |
| Discount management | P1 | Automatic rules, priority and stacking policy; preview affected products |
| Banner management | P1 | Placement, media, destination, schedule, preview |
| Homepage management | P1 | Publishable sections with validation and ordering |
| Review management | P1 | Moderation queue, reasoned decisions, audit |
| Payment management | P0 | Attempts, webhook state, safe reconciliation, refund action |
| Shipping management | P0 | Initial configurable methods/rates/thresholds; carrier integration separately scoped |
| Returns and refunds | P0 | Request/decision lifecycle, item-level eligibility, refund state |
| Reports | P1 | CSV export with permission, bounded filters, background job for large exports |
| Roles and permissions | P0 | Least-privilege roles; API-enforced permission checks; audited changes |
| SEO management | P1 | Per-product/category/page metadata, canonical and sitemap inputs |
| Website configuration | P1 | Typed, validated settings; no arbitrary executable markup or secrets |

## Platform and operations

| Feature | Priority | Acceptance boundary |
|---|---:|---|
| Observability | P0 | Request IDs, structured redacted logs, health/readiness, critical metrics |
| Audit | P0 | Staff changes to products, inventory, orders, payments, roles, settings recorded |
| Backup/recovery | P0 | Automated backups and restore test before launch |
| Notification outbox | P0 | Durable, retryable order/payment emails; duplicate-safe delivery semantics |
| Redis cache/rate limits | P1 | Explicit TTL/invalidation; graceful cache failure; never a source of truth |
| Image management | P0 | Signed/admin-authorized uploads, format/size policy, alt text, Cloudinary public ID |
| Accessibility | P0 | Keyboard workflows, semantics, validation/status announcements, contrast review |
| Privacy/retention | P0 | Data access/deletion process, retention rules, consent/legal copy verified for launch market |

## Cross-cutting completion criteria

- Validate at the UI, API boundary, and database where appropriate; the API
  remains authoritative.
- Define loading, empty, stale, validation, permission-denied, and integration
  failure states.
- Include authorization tests, idempotency/retry tests, and an audit record for
  high-impact actions.
- Include responsive and keyboard-accessibility checks.
- Add telemetry without collecting unnecessary PII.
- Document support/runbook impact and migration/rollback path.
