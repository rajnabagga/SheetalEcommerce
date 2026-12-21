# Database Schema and Design Decisions

The executable PostgreSQL schema is
[`packages/database/prisma/schema.prisma`](../packages/database/prisma/schema.prisma).
The Mermaid relationship view is in [database-erd.md](./database-erd.md).
Prisma models use UUID primary keys, `timestamptz(6)` UTC timestamps, snake-case
physical table/column mappings, explicit foreign-key actions, and indexes for
the initial application query paths.

## Important design decisions

### Money and currency

Financial fields use PostgreSQL `DECIMAL(12,2)` through Prisma `Decimal`, not
binary floating point. Each priced record/order also stores an ISO currency
code, defaulted to `INR` for this India-first store. Calculations must use
decimal arithmetic and a documented rounding/tax policy. The chosen precision
supports this store's initial prices; revisit it before adding currencies or
larger-value transactions.

### Variants, attributes, and images

- `Product` holds shared descriptive/catalog data and its base price.
- `ProductVariant` holds the SKU/barcode and optional price override for a
  sellable option.
- `ProductAttribute` defines a product-scoped attribute; `AttributeValue`
  associates an attribute value with a variant. Composite foreign keys ensure
  an attribute and its variant belong to the same product.
- `ProductImage` supports multiple ordered images per product and optional
  variant-specific images. Cloudinary `public_id` is stored separately from
  the delivery URL so assets can be replaced/deleted safely.
- `ProductCategory` and the discount join models make many-to-many relations
  explicit and prevent duplicate links.

### User roles and permissions

`UserRole` and `RolePermission` are explicit many-to-many join tables with
composite primary keys. Permission checks belong in the API; role data in a
session is not a substitute for checking current authorization.

### Addresses and order snapshots

`Address` is a one-to-many child of `User`, allowing multiple saved addresses.
Orders can reference the selected shipping/billing address but also store
immutable JSONB address snapshots. If an address is removed later, the
reference becomes null while the order's fulfillment/tax evidence remains.

### Order, payment, and return history

- `OrderStatusHistory` records each order-state transition separately.
- Multiple `Payment` attempts per order support retries and different
  providers. `PaymentEvent` deduplicates provider events by provider/event ID
  and stores a payload hash rather than a potentially sensitive raw payload.
- `OrderItem` stores product/variant name, SKU, option, quantity, unit-price,
  tax, and discount snapshots. Product edits/deletion do not rewrite a sale.
- `CouponRedemption`, `ReturnItem`, and `Refund` retain applied/return/refund
  facts. Financial and order records use restrictive deletion policies.
- Provider callbacks must be signature-verified and idempotent in the
  application layer; a schema alone cannot verify a payment.

### Inventory

`Inventory` is unique per variant and `InventoryLocation`, allowing multiple
locations without duplicating product data. `InventoryTransaction` is the
append-oriented stock ledger with signed quantity deltas and optional actor
and external reference. Available stock is `quantityOnHand -
quantityReserved`; reservations/adjustments need transactional conditional
updates to avoid overselling.

### Soft deletion and retention

Soft deletion is used for users, addresses, brands, categories, products,
variants, wishlists, coupons, and reviews where a record may need to disappear
from normal views without destroying history. Financial events, order
snapshots, inventory movements, payment events, and audit records should not
be hard-deleted by ordinary application flows. Retention/anonymization must
follow the launch market's legal policy.

`createdAt`/`updatedAt` are provided on models, including event/history
records; event-style records should be treated as append-only by application
permissions and code. `@updatedAt` does not itself make a row immutable.

### Indexes and database-only invariants

The Prisma schema declares unique constraints, primary keys, foreign keys, and
query indexes. The initial migration adds PostgreSQL partial unique indexes
and `CHECK` constraints that Prisma's schema DSL cannot currently express:

- one non-deleted default shipping address and billing address per user;
- one primary image per product;
- at most one active cart per authenticated user or guest token;
- non-negative prices/totals and valid percentage/rating/quantity ranges;
- reserved inventory cannot exceed on-hand quantity;
- valid date windows and lower-cased normalized email.

These are reviewed SQL in the migration, not generated Prisma validations.
Keep equivalent API validation and test constraints against PostgreSQL.

## Model inventory

| Area                              | Models                                                                                                                    |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Identity and RBAC                 | `User`, `Role`, `UserRole`, `Permission`, `RolePermission`                                                                |
| Addresses                         | `Address`                                                                                                                 |
| Catalog                           | `Product`, `ProductVariant`, `ProductImage`, `Category`, `ProductCategory`, `Brand`, `ProductAttribute`, `AttributeValue` |
| Inventory                         | `InventoryLocation`, `Inventory`, `InventoryTransaction`                                                                  |
| Cart and wishlist                 | `Cart`, `CartItem`, `Wishlist`, `WishlistItem`                                                                            |
| Promotions                        | `Coupon`, `CouponRedemption`, `Discount`, `DiscountProduct`, `DiscountCategory`                                           |
| Orders and payment                | `Order`, `OrderItem`, `OrderStatusHistory`, `Payment`, `PaymentEvent`                                                     |
| Customer feedback and fulfillment | `Review`, `Shipment`, `ShipmentTrackingEvent`, `ReturnRequest`, `ReturnTrackingEvent`, `ReturnItem`, `Refund`             |
| Store content and operations      | `Notification`, `Banner`, `HomepageSection`, `AuditLog`                                                                   |

The join, history, redemption, event, and location models are intentional
normalization/support tables beyond the requested entity names.

## Migrations and seed safety

Initial migration: `packages/database/prisma/migrations/20261202210000_initial/`.
It is generated from the validated Prisma schema and then augmented with
reviewed partial indexes and checks. It has **not** been applied to a database.
The Shiprocket extension is in
`packages/database/prisma/migrations/20261203010000_shiprocket_shipping/`.
It persists provider IDs, stable booking keys, parcel measurements, pickup and
AWB details, plus deduplicated/sanitized tracking events for forward and return
shipments. This migration has also not been applied.
Use `npm run db:migrate` only against a local development database and
`npm run db:migrate:deploy` in a controlled deployment workflow.

The seed script creates an `ADMIN` role, permissions, a development admin
user, categories, brand, sample products/variants, and starting inventory.
Admin credentials are read from `SEED_ADMIN_EMAIL` and
`SEED_ADMIN_PASSWORD`; the seed refuses `NODE_ENV=production` and has no
embedded production credentials. Seed updates do not reset existing inventory.
