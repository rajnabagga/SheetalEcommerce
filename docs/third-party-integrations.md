# Third-Party Integrations

Integrations sit behind small provider adapters owned by the relevant domain
module. Domain services depend on application-level interfaces, not SDK types.
Provider credentials are server-side only. Validate current provider
documentation, account capabilities, legal terms, and regional availability
before implementation.

## Razorpay — payments

**Owner:** Payments module  
**Data flow:** API creates a provider order for the server-calculated amount;
web client completes the approved Razorpay flow; server verifies the
signature/webhook and updates payment/order state transactionally.

- Persist local payment attempt before external creation where possible;
  use a stable local idempotency key and provider receipt for correlation.
- Store provider order/payment/refund IDs, amount/currency, status, and safe
  verification metadata. Never store card data.
- Verify checkout signature server-side and verify webhook authenticity using
  exact provider-required bytes and secret.
- Deduplicate events with `(provider, event_id)`; make processing replay-safe
  and resilient to retries, duplicates, and event ordering.
- Keep a reconciliation job/report for local pending states versus provider
  status. Alert on mismatched amount/currency and long-unresolved payments.
- Refunds are explicit server-side operations with authorization, reason,
  idempotency, and provider-state reconciliation.
- Preserve `PENDING`/`PROCESSING` when a network timeout leaves the provider
  outcome unknown; reconcile using provider status/webhooks before retrying.
- Use sandbox credentials and test failure, timeout, duplicate callback,
  partial/full refund, and webhook retry scenarios before live mode.

**Configuration:** server-only key ID/secret, webhook secret, allowed return
URLs, sandbox/live mode, alerting contacts. Never put secrets in `NEXT_PUBLIC_*`.

## Shiprocket — shipping and returns

**Owner:** Shipping module  
**Data flow:** API creates an order with a stable local order reference, gets
serviceability and rates, assigns a courier/AWB, schedules pickup, and consumes
authenticated tracking callbacks. Approved customer returns can create a
reverse shipment to the configured return warehouse.

- Use the Shiprocket API user (email/password) only on the API. Cache its
  bearer token in process memory with an expiry shorter than the documented
  lifetime; do not log or persist the token.
- Store provider order/shipment IDs, AWB, courier, pickup time, and sanitized
  tracking events. Do not retain full provider webhook bodies because they can
  contain customer data.
- Verify tracking callbacks with the configured shared token in `x-api-key`,
  using constant-time comparison. Deduplicate deliveries and make status
  transitions replay-safe; unknown provider statuses must not change orders.
- Require order permissions for booking/cancel/pickup operations. Derive
  shipment items, prices, and destination from persisted order snapshots, not
  client-supplied values. Require explicit parcel weight and dimensions.
- Treat timeouts during order creation/cancellation as ambiguous. Use stable
  provider order IDs and reconcile against the Shiprocket account before
  repeating a request; never report an uncertain provider operation as a
  confirmed failure.
- The reviewed Shiprocket API material does not identify a separate isolated
  sandbox. Assume credentials can create real account data unless Shiprocket
  confirms a sandbox for the account; use a dedicated test account and avoid
  production credentials in contract tests.

**Configuration:** Shiprocket API-user email/password, pickup location, webhook
token, and (for reverse shipments) warehouse ID/address/contact details. API
credentials and webhook tokens must remain server-side.

## Cloudinary — product and content media

**Owner:** Catalog/content modules  
**Data flow:** privileged admin requests a signed upload policy from API;
browser uploads within that policy; API verifies/records the resulting asset
and Cloudinary `public_id`.

- Scope uploads by resource type/folder and authorize the staff action.
- Enforce allowed MIME types, byte/pixel limits, image transformation policy,
  and alt-text requirements.
- Use responsive transformations/CDN delivery. Store public ID and metadata,
  not only the delivery URL.
- On replacement/deletion, coordinate database state and provider deletion
  asynchronously; failed cleanup is retryable and observable.
- Prevent arbitrary remote URL fetching and unrestricted unsigned uploads.

**Configuration:** cloud name and server-side API key/secret; client may
receive only public cloud name and narrowly scoped signed parameters.

## Resend — transactional email

**Owner:** Notifications module / outbox worker  
**Data flow:** business transaction writes an outbox event; worker renders a
versioned template and sends; result is recorded for retry/support.

- Trigger emails after durable state changes, not directly inside a DB
  transaction.
- Use an idempotent message/event reference where available; account for
  provider acceptance not guaranteeing inbox delivery.
- Separate transactional messages (verification, reset, order/payment,
  shipment, return) from marketing consent flows.
- Keep content minimal; no payment credentials, full sensitive address, or
  private admin data.
- Verify signed delivery/bounce webhooks if consumed; suppress invalid/bounced
  addresses per provider rules and local policy.
- Retry transient errors with backoff; dead-letter/alert after bounded
  attempts. Do not repeatedly send after permanent rejection.

**Configuration:** API key, verified sender/domain, reply-to, template
versions, webhook signing secret, and approved public links.

## Redis — cache and transient coordination

**Owner:** platform layer, with narrow module clients  
**Initial uses:** catalog/content cache, rate-limit counters, short-lived
coordination only where justified.

- Define key namespace, data classification, TTL, invalidation event, and
  cache-miss behavior for each use.
- Cache only data safe for the exact audience; avoid mixing public and
  personalized keys.
- PostgreSQL remains the source of truth. A Redis outage degrades performance
  or uses a bounded fallback, never silently changes inventory/payment truth.
- Set connection/pool/timeouts and monitor memory, evictions, hit rate, and
  availability. Avoid unbounded key cardinality.
- Use Redis locks only for short-lived coordination with expiry and a
  correctness mechanism in PostgreSQL; do not treat a lock as transaction
  isolation.

**Configuration:** private endpoint, credentials, TLS settings, namespace,
and per-environment TTL policy.

## Auth.js and JWTs — identity

**Owner:** web identity boundary; API authorization remains authoritative.

- Auth.js manages customer/staff web sessions and configured identity
  providers. Choose database or JWT session strategy based on revocation,
  scale, and adapter support; document the selected trade-offs.
- Keep tokens in secure server-managed cookies/session handling. Never expose
  signing keys or refresh credentials to client JavaScript.
- The BFF validates the Auth.js session and calls the API using a short-lived,
  audience-scoped credential over private transport. The API verifies
  issuer/audience/expiry and maps identity to current database permissions.
- If an API JWT is used, specify algorithm allowlist, key ID/rotation, issuer,
  audience, expiry, and revocation strategy. Do not trust stale role claims for
  high-impact actions; re-check current permission state.
- Do not create a second independent login/session system without a documented
  need. Registration/recovery ownership must be clear between Auth.js and API.

## Integration-wide resilience

- Set explicit connect/read timeouts, concurrency bounds, and per-provider
  circuit/failure metrics.
- Retry only safe/idempotent operations; use provider idempotency features
  when available and local idempotency records regardless.
- Use an outbox for side effects that follow a database commit. Record a
  correlation ID and sanitized outcome.
- Keep adapters replaceable but avoid premature generic integration frameworks.
- Maintain separate dev/staging/prod accounts, keys, webhooks, sender domains,
  and callback URLs. Rotate credentials and test rotation before expiry.
- Run sandbox contract tests and periodic provider health/reconciliation
  checks. Document outage/manual recovery steps.

## Environment variable policy

Use a validated server-side configuration module and commit only a
`.env.example` with names and safe placeholders. Do not commit credentials.
Public frontend configuration must be limited to values designed for public
exposure, such as a public Cloudinary cloud name or a provider's public
checkout key if its documented integration requires it.
