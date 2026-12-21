# REST API Documentation

The running API publishes an OpenAPI 3.0 document at
`http://localhost:4000/openapi.json` and Swagger UI at
`http://localhost:4000/api-docs`. The API prefix is `/api/v1`; liveness and
readiness probes are also available at `/health/live` and `/health/ready`.

## Conventions

- JSON request and response bodies; dates are ISO 8601 and Prisma Decimal
  values are serialized as decimal strings.
- Browser sessions use an `HttpOnly`, `SameSite=Lax` access JWT cookie
  (`sheetal_access`, 15-minute lifetime) and a rotating opaque refresh cookie
  (`sheetal_refresh`, 30-day rolling lifetime). Refresh tokens are stored
  hashed, and replay revokes the token family. Unsafe cookie-authenticated
  requests require the matching CSRF cookie/header and an allowlisted `Origin`.
  The API does not accept bearer tokens; clients authenticate with session
  cookies.
- `/auth/login` is customer-only; `/auth/admin/login` accepts verified
  administrator accounts only. Authorization uses live database roles and
  permission keys on every protected request.
- Mutation bodies are validated with Zod. Query filters and sort choices are
  allowlisted; list endpoints accept `page` (1-based) and `limit` (1-100,
  default 20).
- List response: `{ "data": [], "meta": { "page": 1, "limit": 20, "total": 0, "totalPages": 0 } }`.
- Single response: `{ "data": { ... } }`. Successful deletes return `204`.
- Responses include `X-Request-Id`. Error responses use the common envelope:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed.",
    "details": [{ "path": "email", "message": "Invalid email address" }],
    "requestId": "..."
  }
}
```

## Customer routes

| Method                  | Path                                            | Access / purpose                                                      |
| ----------------------- | ----------------------------------------------- | --------------------------------------------------------------------- |
| `GET`                   | `/api/v1/auth/csrf`                             | Set CSRF cookie and return token for browser requests                 |
| `POST`                  | `/api/v1/auth/register`                         | Rate-limited; create customer and send verification email             |
| `POST`                  | `/api/v1/auth/login`                            | Verified customer login; sets secure session cookies                  |
| `POST`                  | `/api/v1/auth/admin/login`                      | Verified administrator login; requires the `ADMIN` role               |
| `POST`                  | `/api/v1/auth/refresh`, `/api/v1/auth/logout`   | Rotate or revoke the current browser session                          |
| `GET`                   | `/api/v1/auth/sessions`                         | List the caller's active sessions                                     |
| `DELETE`                | `/api/v1/auth/sessions/:id`                     | Revoke one of the caller's sessions                                   |
| `POST`                  | `/api/v1/auth/logout-all`                       | Revoke every session for the caller                                   |
| `POST`                  | `/api/v1/auth/email/verify`                     | Consume a single-use, one-hour verification token                     |
| `POST`                  | `/api/v1/auth/email/verification/resend`        | Request verification instructions; generic response                   |
| `POST`                  | `/api/v1/auth/password/forgot`                  | Request reset instructions; generic response                          |
| `POST`                  | `/api/v1/auth/password/reset`                   | Consume reset token and revoke all sessions                           |
| `GET`                   | `/api/v1/auth/me`                               | Authenticated account and roles                                       |
| `GET`, `POST`           | `/api/v1/addresses`                             | List or create own address                                            |
| `PATCH`, `DELETE`       | `/api/v1/addresses/:id`                         | Update or soft-delete own address                                     |
| `GET`                   | `/api/v1/products`                              | Active product search, sorting, pagination; `?trending=true`, `?newArrival=true`, or `?collection=true` filters homepage selections |
| `GET`                   | `/api/v1/products/manage`                       | Admin (`catalog.read`): all non-deleted products incl. drafts and stock |
| `GET`                   | `/api/v1/homepage-promotion`                    | Public centre text and left/right promotion gallery images            |
| `PUT`, `POST`, `DELETE` | `/api/v1/homepage-promotion/text`, `/images/:side`, `/images/:id` | Admin (`banners.write`): edit promotion text, add and remove gallery images |
| `GET`, `POST`           | `/api/v1/instagram-diaries`                     | List cards publicly; admin (`banners.write`) adds an image with its destination |
| `PATCH`, `DELETE`       | `/api/v1/instagram-diaries/:id`                 | Admin (`banners.write`): edit the description/link or remove a card |
| `GET`                   | `/api/v1/products/:slug`                        | Active product detail; only an in-stock indicator is public           |
| `GET`                   | `/api/v1/categories`, `/api/v1/brands`          | Active catalog taxonomies                                             |
| `GET`                   | `/api/v1/products/:productId/variants`          | Active variants                                                       |
| `GET`, `POST`, `DELETE` | `/api/v1/cart`, `/api/v1/cart/items`            | Own cart and items; authenticated                                     |
| `GET`, `POST`, `DELETE` | `/api/v1/wishlist`, `/api/v1/wishlist/items`    | Own wishlist; authenticated                                           |
| `POST`                  | `/api/v1/coupons/validate`                      | Validate a coupon against a subtotal                                  |
| `POST`                  | `/api/v1/checkout`                              | Create order, record snapshots, reserve stock, and reserve coupon use |
| `GET`                   | `/api/v1/orders`, `/api/v1/orders/:orderNumber` | Own order history and detail                                          |
| `POST`                  | `/api/v1/orders/:orderNumber/cancel`            | Cancel an eligible own order and release reservations                 |
| `GET`                   | `/api/v1/payments/config`                       | Return public Razorpay key ID and test/live mode                      |
| `POST`                  | `/api/v1/payments/orders/:orderId`              | Create Razorpay or COD payment for an owned order                     |
| `POST`                  | `/api/v1/payments/verify`                       | Verify client payment signature; capture is confirmed by webhook      |
| `GET`                   | `/api/v1/payments/:id`                          | Read the caller's payment status                                      |
| `POST`                  | `/api/v1/payments/webhook/razorpay`             | Verify and process Razorpay payment/refund webhooks                   |
| `GET`                   | `/api/v1/reviews?productId=<uuid>`              | Published product reviews                                             |
| `POST`                  | `/api/v1/reviews`                               | Submit a review for a delivered purchase                              |
| `GET`                   | `/api/v1/banners`, `/api/v1/settings/public`    | Active content and explicitly public settings                         |
| `GET`                   | `/api/v1/returns`                               | Own return requests                                                   |
| `POST`                  | `/api/v1/returns`                               | Request a return for delivered order items                            |
| `GET`                   | `/api/v1/notifications`                         | Own notification records                                              |

## Administration routes

Administration uses explicit permissions loaded from the database for every
authenticated request. The sample seed assigns the following permission keys
to the system `ADMIN` role:

- Catalog: `catalog.read`, `catalog.write`
- Inventory: `inventory.read`, `inventory.write`
- Customers: `customers.read`, `customers.write`
- Orders/payments: `orders.read`, `orders.write`, `payments.read`
- Promotions/reviews: `promotions.read`, `promotions.write`, `reviews.read`,
  `reviews.write`
- Content/analytics/settings: `banners.read`, `banners.write`,
  `notifications.read`, `notifications.write`, `dashboard.read`,
  `settings.read`, `settings.write`
- Access management: `access.manage`

| Resource          | Routes                                                                                                                                                                                                                                                                                                                           |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Users             | `GET/PATCH/DELETE /api/v1/users/:id`, `GET /api/v1/users`                                                                                                                                                                                                                                                                        |
| Roles/permissions | `GET/POST /api/v1/roles`, `PATCH/DELETE /api/v1/roles/:id`, `PUT /api/v1/roles/:id/permissions`, `GET/POST /api/v1/permissions`, `PUT /api/v1/users/:userId/roles`                                                                                                                                                               |
| Products/variants | `POST /api/v1/products`, `PATCH/DELETE /api/v1/products/:id`, `POST /api/v1/products/:productId/variants`, `PATCH/DELETE /api/v1/variants/:id`                                                                                                                                                                                   |
| Categories/brands | `POST /api/v1/categories` and `/api/v1/brands`; `PATCH/DELETE /:id`                                                                                                                                                                                                                                                              |
| Inventory         | `GET /api/v1/inventory`, `/inventory/locations`, `/inventory/transactions`; `POST /inventory/locations`, `/inventory/adjustments`                                                                                                                                                                                                |
| Orders            | `GET /api/v1/orders`; `PATCH /api/v1/orders/:id/status`                                                                                                                                                                                                                                                                          |
| Payments/refunds  | `GET /api/v1/payments`, `GET/POST /api/v1/refunds`, `PATCH /api/v1/refunds/:id/status`                                                                                                                                                                                                                                           |
| Coupons           | `GET/POST /api/v1/coupons`, `PATCH/DELETE /api/v1/coupons/:id`                                                                                                                                                                                                                                                                   |
| Reviews           | `GET /api/v1/reviews/moderation`, `PATCH /api/v1/reviews/:id/moderation`                                                                                                                                                                                                                                                         |
| Shipping/returns  | `GET/POST /api/v1/shipping`, `POST /api/v1/shipping/serviceability`, `/shipping/orders/:orderId`, `/:id/awb`, `/:id/pickup`, `/:id/cancel`, `GET /:id/track`, Shiprocket returns under `/shipping/returns/:returnRequestId`, `PATCH /api/v1/shipping/:id/status`, `GET/POST /api/v1/returns`, `PATCH /api/v1/returns/:id/status` |
| Notifications     | `GET/POST /api/v1/notifications`, `PATCH /api/v1/notifications/:id/cancel`                                                                                                                                                                                                                                                       |
| Analytics         | `GET /api/v1/dashboard/overview`, `/api/v1/dashboard/sales?days=30`                                                                                                                                                                                                                                                              |
| Banners/settings  | `GET /api/v1/banners/manage`, banner CRUD (max 6 `homepage-hero` banners; the 7th returns `409 BANNER_LIMIT_REACHED`); `GET/PUT/DELETE /api/v1/settings`                                                                                                                                                                         |

## Checkout and payments

`POST /api/v1/checkout` accepts the customer's address IDs and a client
idempotency key. It reloads product prices and inventory, validates coupon
eligibility, snapshots addresses and item descriptions, reserves inventory,
and creates the order in a serializable Prisma transaction. No client-supplied
price is accepted.

```json
{
  "shippingAddressId": "uuid",
  "billingAddressId": "uuid",
  "couponCode": "WELCOME10",
  "customerNote": "Please call on arrival.",
  "idempotencyKey": "unique-client-operation-key"
}
```

Razorpay credentials are server-only. Use a Test Mode key pair (`rzp_test_…`)
outside production and configure `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and
`RAZORPAY_WEBHOOK_SECRET` on the API. `/payments/config` returns only the
public key ID and mode. Webhook signatures are checked against the exact raw
request bytes; provider event IDs are persisted for deduplication. Browser
signature verification only marks a payment authorized; a verified provider
webhook is required to mark it captured and confirm the order. The storefront
loads Razorpay Checkout only on the checkout page and polls the authenticated
payment resource until a verified webhook records the final state. Do not clear
the local cart based on the Checkout callback alone. Uncertain provider
responses remain pending for reconciliation instead of being treated as
failures; do not create a second payment while one is unresolved. Razorpay
refund webhooks are matched by the provider refund ID or the local refund
receipt. Non-Razorpay refunds remain pending for an authorized administrator
to finalize.

## Shiprocket shipping

Configure Shiprocket API-user credentials only on the API. `SHIPROCKET_PICKUP_LOCATION`
must match a pickup location configured in the Shiprocket dashboard. The tracking
webhook uses the configured secret token in the `x-api-key` header; configure
the public endpoint as
`https://<api-host>/api/v1/shipping/webhook/shiprocket`. The API compares the
token in constant time, deduplicates callbacks, stores only sanitized scan
metadata, and applies recognized status transitions transactionally. Unknown
provider statuses are recorded but do not change the order.

Administrative shipping actions require `orders.write`; serviceability checks
require `orders.read`. Create the provider order with package weight and
dimensions, assign the AWB (optionally selecting a serviceability result's
courier ID), then schedule pickup. Return bookings require an approved return
request, package dimensions, and the complete `SHIPROCKET_RETURN_WAREHOUSE_*`
configuration. Local order/return identifiers are stable provider order IDs,
and package dimensions are persisted to keep retries consistent. If a provider
timeout leaves the outcome unclear, reconcile the order in Shiprocket before
repeating the operation.

The Shiprocket API documentation consulted does not establish an isolated
sandbox for these operations. Treat configured credentials as capable of
creating real account orders and pickup requests. Validate payloads with unit
tests or a Shiprocket account specifically provisioned for testing; do not use
production credentials for test calls. The integration uses Shiprocket's
documented external API at `https://apiv2.shiprocket.in/v1/external`.

## Configuration and running

Copy `apps/api/.env.example` to `apps/api/.env`, set a real development
PostgreSQL URL, and generate a random `JWT_SECRET` of at least 32 characters.
Do not use the example database credentials outside a local throwaway
database, and never commit `.env` files. Apply Prisma migrations before
starting the server. Startup fails explicitly if required configuration or
the database connection is unavailable.

For email delivery set `RESEND_API_KEY` and `EMAIL_FROM`. SMS delivery returns
`503` until an SMS provider is configured; no notification is silently
reported as sent.

Shiprocket configuration is optional. Set `SHIPROCKET_EMAIL`,
`SHIPROCKET_PASSWORD`, `SHIPROCKET_PICKUP_LOCATION`, and
`SHIPROCKET_WEBHOOK_TOKEN` to enable it. Set every
`SHIPROCKET_RETURN_WAREHOUSE_*` value in `apps/api/.env.example` to enable
return pickup bookings.

Verification and reset URLs place the one-hour token in the URL fragment. The
storefront removes that fragment before posting the token to the API, keeping
it out of HTTP request URLs and referrer headers. For a production deployment,
set `STOREFRONT_URL` to the canonical HTTPS origin. Production startup also
requires explicit non-localhost `CORS_ORIGINS` and configured Resend delivery.
Set `COOKIE_DOMAIN` (for
example `.example.com`) only when the API and web apps use sibling subdomains;
omit it for localhost. Browser requests must use credentials and fetch a
fresh CSRF token before unsafe API calls.
