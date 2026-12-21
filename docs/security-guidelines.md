# Security Guidelines

Security is a release requirement and a continuous operating practice. Apply
the current OWASP ASVS and API Security Top 10 as review references; select a
target assurance level with the business/security owner.

## Identity, sessions, and access

- Passwords use bcrypt with cost 12 and a 12-72 character / 72 UTF-8 byte
  limit. Authentication responses never contain password hashes or JWTs.
  Configure a random `JWT_SECRET` of at least 32 characters via secret
  injection.
- Customer registration creates an unverified account; email ownership is
  verified before login or any authenticated API access. Admin login is a
  separate flow and requires the `ADMIN` role. Both use generic credential
  errors and issue a 15-minute HS256 access JWT in an `HttpOnly` cookie.
- Browser sessions use an opaque, random 256-bit refresh token in an
  `HttpOnly`, `SameSite=Lax` cookie. Only its SHA-256 hash is persisted.
  Refresh rotates tokens, records a session family, revokes a family if a
  rotated token is reused, and supports per-session and account-wide
  revocation. Password reset revokes all active sessions.
- Auth endpoint responses use `Cache-Control: no-store`, including session
  and CSRF bootstrap responses.
- Email verification and password-reset tokens are random, single-use,
  one-hour tokens stored only as hashes. Links use URL fragments, which the
  storefront removes before sending the token to the API. Registration,
  verification-resend, and reset-request responses are generic to reduce
  account enumeration.
- `Secure` cookies are used in production; the cookie domain is omitted by
  default and should be configured only for sibling subdomains. Cookie-based
  unsafe requests require an allowlisted `Origin` and a matching
  double-submit CSRF cookie/header. CORS credentials are limited to the
  configured origins. Never put access/refresh tokens in `localStorage`,
  URLs, analytics, or console output.
- Login is rate-limited by IP and has per-account failed-password counters
  with temporary lockout. These in-process IP limits must use a shared Redis
  store before horizontal production scaling. Authentication emails are
  currently submitted asynchronously rather than through a durable outbox;
  production deployments should add durable delivery and retry handling.
- Authentication, session, verification, reset, and lockout events are
  recorded in the audit log where a user identity is known. Logs omit
  credentials, email addresses, cookies, and authorization headers.
- Apply least privilege with explicit permission keys. Customer ownership
  checks and admin permission checks are enforced on every API operation;
  hiding a UI control is not authorization.
- Require MFA for staff accounts at production launch; consider stronger
  authentication for refunds, role changes, and account-security changes.
- Revoke sessions and active credentials promptly on account disable,
  suspected compromise, or staff role changes.
- Avoid account enumeration in login, registration, and password recovery.
  Rate-limit auth and recovery endpoints and provide generic public responses.

## API and web application

- Validate every path, query, header, and body at the boundary. Use allowlists
  for sort/filter fields and reject oversized/nested payloads.
- Use parameterized Prisma queries; never concatenate untrusted input into raw
  SQL. Review raw SQL and SQL migrations.
- Protect cookie-authenticated mutations against CSRF using SameSite,
  origin/referer verification, and framework-appropriate CSRF tokens where
  cross-site conditions require them. CORS is not CSRF protection.
- Configure restrictive CORS (prefer same-origin BFF), security headers,
  Content Security Policy appropriate to provider scripts, clickjacking
  protections, body/time limits, and safe file upload validation. Nonce-based
  Next.js CSP requires dynamic rendering so each response's scripts match its
  per-request nonce; do not serve prerendered HTML with a nonce policy.
- Keep API CSP strict for JSON endpoints. Scope any inline-script allowance to
  the interactive API documentation route rather than the whole API origin.
- Prevent IDOR by verifying resource ownership on every customer request.
  Return only fields a caller is authorized to see.
- The current API applies global and stricter auth-request limits with an
  in-process store. Use a shared Redis-backed store for multi-instance
  production deployments and add per-account/per-operation limits for search,
  coupon validation, checkout, uploads, review submission, and exports.
- Do not render unsafe user/admin HTML. Sanitize rich content with a narrowly
  configured allowlist if rich text is required.
- Use stable safe error envelopes; production responses must not include
  stacks, SQL, secrets, or raw provider errors.

## Payments, orders, and inventory

- Never store or log card PAN, CVV, PIN, or authentication secrets. Use
  Razorpay-hosted/client SDK flows as supported by the approved integration.
- Create provider orders on the server from authoritative order totals.
- Verify Razorpay signatures using the expected secret and constant-time
  comparison where applicable. Verify exact webhook bytes per provider
  requirements; validate timestamp/replay protections when supported.
- Deduplicate webhook event IDs and enforce idempotency on order creation,
  capture, cancellation, and refund. Treat browser redirects as UX only, not
  payment confirmation.
- Reconcile provider state against local records; alert on amount/currency
  mismatches and unresolved payment states.
- Enforce stock/coupon availability transactionally; use reservations and
  state transitions to prevent overselling and duplicate refunds.
- Require confirmation/step-up and auditable reason for staff refunds,
  inventory adjustments, and high-impact order changes.

## Data protection and privacy

- Classify data; minimize collection and retention. Keep addresses/phone out
  of routine logs and analytics. Redact/tokenize sensitive identifiers where
  practical.
- Use TLS in transit and managed encryption at rest for PostgreSQL, Redis
  persistence where enabled, backups, and object/media accounts.
- Separate production and non-production credentials/data. Never copy real
  customer/payment data into development or test environments.
- Define access, correction, export, deletion/anonymization, retention, and
  breach-response processes against the launch market's legal requirements.
- Use parameterized, audited exports; constrain scope, authorize each export,
  and avoid public predictable download URLs.
- Store secrets only in an approved secret manager/environment injection.
  Validate required variables at startup; never commit secrets or expose
  server-only variables with public prefixes.

## Cloudinary, uploads, and email

- Authorize every upload; use server-generated signed upload parameters,
  strict file type/size/dimension limits, and safe transformations.
- Store Cloudinary asset IDs, avoid trusting client-provided URLs, and avoid
  public uploads to unrestricted folders. Scan/process uploads as appropriate.
- Verify Resend webhook authenticity; unsubscribe/consent behavior and sender
  domain configuration must satisfy applicable email law.
- Do not include sensitive account/payment data in email. Use neutral subject
  content and expiring, single-use links for account actions.

## Redis, cache, and availability

- Private-network Redis, authentication, TLS where supported, and no public
  exposure. Do not store authoritative orders, payment state, or durable
  secrets solely in cache.
- Namespace and expire keys; prevent cache poisoning by validating inputs and
  separating authenticated/public cache keys.
- Fail safely when cache/rate-limit infrastructure is unavailable; define
  stricter fallback controls for abuse-sensitive endpoints.
- Use bounded timeouts/retries. Avoid retrying non-idempotent provider
  actions without an idempotency key.

## Staff/admin and audit

- Separate staff access from customer access; restrict admin paths and
  sensitive customer fields by permission.
- Require individual accounts; prohibit shared staff credentials.
- Log actor, action, resource, time, request ID, and safe before/after values
  for sensitive changes. Audit logs are append-only to normal application
  roles, retained per policy, and themselves access-controlled.
- Alert on unusual login patterns, permission changes, repeated payment
  failures, refund spikes, webhook verification failures, and exports.
- Review dormant accounts and privileges regularly.

## Secure delivery and operations

- Protect CI secrets, pin/review dependencies, run dependency and secret
  scanning, and produce traceable build artifacts.
- Code review auth, payment, inventory, raw SQL, upload, and admin changes.
- Apply security headers and TLS at the edge; restrict database/Redis to
  private networks and API principals.
- Maintain patching, backup/restore, incident response, key rotation, and
  breach notification runbooks.
- Use redacted synthetic data and verify log/trace scrubbing in tests.
- Conduct threat modeling before checkout/payment, staff access, and file
  upload launch; repeat after material architecture changes.

## Minimum release security checks

- Authorization tests cover cross-customer IDs and each admin permission.
- CSRF/CORS/session cookie settings are verified in the deployed environment.
- Payment signature, duplicate/out-of-order webhook, amount mismatch, and
  idempotency tests pass.
- No secret scanning findings; dependency vulnerabilities are triaged.
- Database restore and staff credential/session revocation drills pass.
- Logs and error responses are checked for PII, tokens, and payment data.
