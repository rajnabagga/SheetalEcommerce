# Database ER Diagram

This diagram summarizes the relations in
[`packages/database/prisma/schema.prisma`](../packages/database/prisma/schema.prisma).
Join, status-history, webhook-event, redemption, and location tables are
included because they carry important integrity/history data.

```mermaid
erDiagram
    User ||--o{ UserRole : assigned
    Role ||--o{ UserRole : grants
    Role ||--o{ RolePermission : includes
    Permission ||--o{ RolePermission : granted_by
    User ||--o{ Address : saves
    User ||--o{ Cart : owns
    Cart ||--|{ CartItem : contains
    ProductVariant ||--o{ CartItem : selected
    User ||--o{ Wishlist : owns
    Wishlist ||--o{ WishlistItem : contains
    Product ||--o{ WishlistItem : saved

    Brand ||--o{ Product : brands
    Product ||--o{ ProductVariant : offers
    Product ||--o{ ProductImage : displays
    ProductVariant o|--o{ ProductImage : variant_media
    Product ||--o{ ProductCategory : categorized
    Category ||--o{ ProductCategory : contains
    Category o|--o{ Category : parent_of
    Product ||--o{ ProductAttribute : defines
    ProductAttribute ||--o{ AttributeValue : has_values
    ProductVariant ||--o{ AttributeValue : option_value

    ProductVariant ||--o{ Inventory : stocked_as
    InventoryLocation ||--o{ Inventory : stores
    Inventory ||--o{ InventoryTransaction : ledger
    User o|--o{ InventoryTransaction : actor

    Discount ||--o{ DiscountProduct : targets
    Product ||--o{ DiscountProduct : discounted
    Discount ||--o{ DiscountCategory : targets
    Category ||--o{ DiscountCategory : discounted
    Coupon ||--o{ CouponRedemption : redeemed
    User o|--o{ CouponRedemption : customer
    Order ||--o| CouponRedemption : applies
    Coupon o|--o{ Order : selected

    User o|--o{ Order : places
    Address o|--o{ Order : shipping_address
    Address o|--o{ Order : billing_address
    Order ||--|{ OrderItem : contains
    Product o|--o{ OrderItem : snapshot_source
    ProductVariant o|--o{ OrderItem : variant_source
    Order ||--o{ OrderStatusHistory : status_changes
    User o|--o{ OrderStatusHistory : changed_by
    Order ||--o{ Payment : payment_attempts
    Payment o|--o{ PaymentEvent : receives
    Order ||--o{ Shipment : fulfilled_by
    Order ||--o{ ReturnRequest : has
    User o|--o{ ReturnRequest : requests
    ReturnRequest ||--|{ ReturnItem : includes
    OrderItem ||--o{ ReturnItem : returned
    Order ||--o{ Refund : refunded
    Payment ||--o{ Refund : funds
    ReturnRequest o|--o{ Refund : may_trigger
    User o|--o{ Review : writes
    Product o|--o{ Review : receives
    OrderItem o|--o{ Review : verifies

    User o|--o{ Notification : receives
    User o|--o{ AuditLog : performs
```
