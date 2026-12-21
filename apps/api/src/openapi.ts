import { API_PREFIX, API_VERSION } from "@sheetal/shared";

type OpenApiOperation = {
  summary: string;
  security?: Array<Record<string, string[]>>;
  servers?: Array<{ url: string; description?: string }>;
  responses: Record<string, { description: string }>;
  parameters?: Array<{
    name: string;
    in: "path" | "query";
    required?: boolean;
    schema: { type: string };
  }>;
};

const publicOperation = (summary: string): OpenApiOperation => ({
  summary,
  responses: {
    "200": { description: "Request completed." },
    "400": { description: "Invalid request." },
    "500": { description: "Unexpected server error." },
  },
});

const protectedOperation = (summary: string): OpenApiOperation => ({
  ...publicOperation(summary),
  security: [{ accessCookieAuth: [] }],
  responses: {
    ...publicOperation(summary).responses,
    "401": { description: "Authentication required." },
    "403": { description: "Permission denied." },
    "409": { description: "Business rule or state conflict." },
  },
});

const idParameter = {
  name: "id",
  in: "path" as const,
  required: true,
  schema: { type: "string" },
};

const idParameterPath = (name: string) => ({
  name,
  in: "path" as const,
  required: true,
  schema: { type: "string" },
});

export const openApiDocument = {
  openapi: "3.0.3",
  info: {
    title: "Sheetal Commerce API",
    version: API_VERSION,
    description:
      "Versioned REST API for customer commerce, admin operations, payments, shipping, and store configuration.",
  },
  servers: [{ url: API_PREFIX, description: "Version 1 API" }],
  components: {
    securitySchemes: {
      accessCookieAuth: {
        type: "apiKey",
        in: "cookie",
        name: "sheetal_access",
      },
      refreshCookieAuth: {
        type: "apiKey",
        in: "cookie",
        name: "sheetal_refresh",
      },
    },
    schemas: {
      Error: {
        type: "object",
        required: ["error"],
        properties: {
          error: {
            type: "object",
            required: ["code", "message", "requestId"],
            properties: {
              code: { type: "string" },
              message: { type: "string" },
              requestId: { type: "string" },
              details: { type: "array", items: { type: "object" } },
            },
          },
        },
      },
      Page: {
        type: "object",
        properties: {
          data: { type: "array", items: {} },
          meta: {
            type: "object",
            properties: {
              page: { type: "integer" },
              limit: { type: "integer" },
              total: { type: "integer" },
              totalPages: { type: "integer" },
            },
          },
        },
      },
    },
  },
  paths: {
    "/health/live": {
      get: {
        ...publicOperation("Process liveness."),
        servers: [{ url: "/", description: "Health routes" }],
      },
    },
    "/health/ready": {
      get: {
        ...publicOperation("Database readiness."),
        servers: [{ url: "/", description: "Health routes" }],
      },
    },
    "/auth/csrf": { get: publicOperation("Issue a CSRF token for browser requests.") },
    "/auth/register": {
      post: publicOperation("Register a customer and send email verification."),
    },
    "/auth/login": {
      post: publicOperation("Authenticate a verified customer account."),
    },
    "/auth/admin/login": {
      post: publicOperation("Authenticate a verified administrator account."),
    },
    "/auth/refresh": {
      post: {
        ...publicOperation("Rotate the refresh token and renew the access cookie."),
        security: [{ refreshCookieAuth: [] }],
      },
    },
    "/auth/logout": {
      post: {
        ...publicOperation("Revoke the current session family."),
        security: [{ refreshCookieAuth: [] }],
      },
    },
    "/auth/logout-all": {
      post: protectedOperation("Revoke all sessions for the current account."),
    },
    "/auth/sessions": {
      get: protectedOperation("List active sessions for the current account."),
    },
    "/auth/sessions/{id}": {
      delete: {
        ...protectedOperation("Revoke a session owned by the current account."),
        parameters: [idParameter],
      },
    },
    "/auth/email/verification/resend": {
      post: publicOperation("Resend email verification instructions."),
    },
    "/auth/email/verify": {
      post: publicOperation("Consume a single-use email verification token."),
    },
    "/auth/password/forgot": {
      post: publicOperation("Send a password reset link when the account qualifies."),
    },
    "/auth/password/reset": {
      post: publicOperation("Reset a password and revoke existing sessions."),
    },
    "/auth/me": { get: protectedOperation("Return the authenticated user.") },
    "/users": { get: protectedOperation("List users with filters and pagination.") },
    "/users/{id}": {
      get: { ...protectedOperation("Read an account."), parameters: [idParameter] },
      patch: {
        ...protectedOperation("Update profile or account status."),
        parameters: [idParameter],
      },
      delete: {
        ...protectedOperation("Deactivate an account."),
        parameters: [idParameter],
      },
    },
    "/users/{userId}/roles": {
      put: {
        ...protectedOperation("Replace a user's assigned roles."),
        parameters: [idParameterPath("userId")],
      },
    },
    "/addresses": {
      get: protectedOperation("List the current user's addresses."),
      post: protectedOperation("Create an address."),
    },
    "/addresses/{id}": {
      patch: { ...protectedOperation("Update an address."), parameters: [idParameter] },
      delete: {
        ...protectedOperation("Soft-delete an address."),
        parameters: [idParameter],
      },
    },
    "/roles": {
      get: protectedOperation("List roles and their permissions."),
      post: protectedOperation("Create a role."),
    },
    "/roles/{id}": {
      patch: { ...protectedOperation("Update a role."), parameters: [idParameter] },
      delete: {
        ...protectedOperation("Delete a non-system role."),
        parameters: [idParameter],
      },
    },
    "/roles/{id}/permissions": {
      put: {
        ...protectedOperation("Replace role permissions."),
        parameters: [idParameter],
      },
    },
    "/permissions": {
      get: protectedOperation("List permissions."),
    },
    "/colors": {
      get: protectedOperation("List catalog colors."),
      post: protectedOperation("Create a catalog color."),
    },
    "/colors/{id}": {
      put: { ...protectedOperation("Update a color and its product references."), parameters: [idParameter] },
      delete: { ...protectedOperation("Delete a color that is not used by products."), parameters: [idParameter] },
      post: protectedOperation("Create a permission."),
    },
    "/products": {
      get: publicOperation("Search, filter, sort, and paginate active products; featured order is the default."),
      post: protectedOperation("Create a product with images and variants."),
    },
    "/products/manage/order": {
      get: protectedOperation("Read the full product display order."),
      put: protectedOperation("Save the complete product order with conflict detection."),
    },
    "/products/{slug}": {
      get: {
        ...publicOperation("Read an active product with variants and inventory."),
        parameters: [idParameterPath("slug")],
      },
      patch: {
        ...protectedOperation("Update product details."),
        parameters: [idParameter],
      },
      delete: {
        ...protectedOperation("Archive a product."),
        parameters: [idParameter],
      },
    },
    "/products/{productId}/variants": {
      get: {
        ...publicOperation("List a product's active variants."),
        parameters: [idParameterPath("productId")],
      },
      post: {
        ...protectedOperation("Create a product variant."),
        parameters: [idParameterPath("productId")],
      },
    },
    "/variants/{id}": {
      patch: { ...protectedOperation("Update a variant."), parameters: [idParameter] },
      delete: {
        ...protectedOperation("Archive a variant."),
        parameters: [idParameter],
      },
    },
    "/categories": {
      get: publicOperation("List active categories."),
      post: protectedOperation("Create a category."),
    },
    "/categories/order": {
      put: protectedOperation("Save the complete category order using the previously loaded order for conflict detection."),
    },
    "/size-charts": {
      get: protectedOperation("List reusable size charts."),
      post: protectedOperation("Create a size chart with measurements in inches."),
    },
    "/size-charts/{id}": {
      put: { ...protectedOperation("Update a size chart."), parameters: [idParameter] },
      delete: {
        ...protectedOperation("Delete an unassigned size chart."),
        parameters: [idParameter],
      },
      "/size-charts/{id}/measurement-image": {
        get: {
          ...publicOperation(
            "Read the measurement image for an active category's chart.",
          ),
          parameters: [idParameter],
        },
      },
      "/size-charts/manage/{id}/measurement-image": {
        get: {
          ...protectedOperation("Read a size chart's measurement image for editing."),
          parameters: [idParameter],
        },
      },
    },
    "/categories/{id}": {
      patch: { ...protectedOperation("Update a category."), parameters: [idParameter] },
      delete: {
        ...protectedOperation("Archive a category."),
        parameters: [idParameter],
      },
    },
    "/brands": {
      get: publicOperation("List active brands."),
      post: protectedOperation("Create a brand."),
    },
    "/brands/{id}": {
      patch: { ...protectedOperation("Update a brand."), parameters: [idParameter] },
      delete: { ...protectedOperation("Archive a brand."), parameters: [idParameter] },
    },
    "/inventory": { get: protectedOperation("List inventory and low-stock items.") },
    "/inventory/locations": {
      get: protectedOperation("List active inventory locations."),
      post: protectedOperation("Create an inventory location."),
    },
    "/inventory/transactions": {
      get: protectedOperation("List inventory transactions."),
    },
    "/inventory/adjustments": {
      post: protectedOperation("Apply an audited stock adjustment."),
    },
    "/inventory/{id}": {
      get: {
        ...protectedOperation("Read inventory and recent transactions."),
        parameters: [idParameter],
      },
    },
    "/cart": {
      get: protectedOperation("Read or initialize the current user's cart."),
      delete: protectedOperation("Clear the current cart."),
    },
    "/cart/items": { post: protectedOperation("Add a variant to the cart.") },
    "/cart/items/{id}": {
      patch: {
        ...protectedOperation("Change cart item quantity."),
        parameters: [idParameter],
      },
      delete: {
        ...protectedOperation("Remove a cart item."),
        parameters: [idParameter],
      },
    },
    "/wishlist": { get: protectedOperation("Read the current user's wishlist.") },
    "/wishlist/items": { post: protectedOperation("Add a product to the wishlist.") },
    "/wishlist/items/{productId}": {
      delete: {
        ...protectedOperation("Remove a product from the wishlist."),
        parameters: [idParameterPath("productId")],
      },
    },
    "/checkout": {
      post: protectedOperation("Create an order and reserve stock transactionally."),
    },
    "/orders": { get: protectedOperation("List orders with filters and pagination.") },
    "/orders/{orderNumber}": {
      get: {
        ...protectedOperation("Read order details and status history."),
        parameters: [idParameterPath("orderNumber")],
      },
    },
    "/orders/{orderNumber}/cancel": {
      post: {
        ...protectedOperation("Cancel an eligible order and release reserved stock."),
        parameters: [idParameterPath("orderNumber")],
      },
    },
    "/orders/{id}/status": {
      patch: {
        ...protectedOperation("Apply a valid order status transition."),
        parameters: [idParameter],
      },
    },
    "/payments/config": {
      get: publicOperation("Return the public Razorpay key ID and environment mode."),
    },
    "/payments": { get: protectedOperation("List payments.") },
    "/payments/orders/{orderId}": {
      post: {
        ...protectedOperation("Create a Razorpay or cash-on-delivery payment."),
        parameters: [idParameterPath("orderId")],
      },
    },
    "/payments/verify": {
      post: protectedOperation("Verify a Razorpay payment signature."),
    },
    "/payments/webhook/razorpay": {
      post: publicOperation("Verify and process a Razorpay webhook."),
    },
    "/payments/{id}": {
      get: {
        ...protectedOperation("Read a payment and refunds."),
        parameters: [idParameter],
      },
    },
    "/coupons": {
      get: protectedOperation("List coupons."),
      post: protectedOperation("Create a coupon."),
    },
    "/coupons/validate": {
      post: publicOperation("Validate a coupon against a subtotal."),
    },
    "/coupons/{id}": {
      patch: { ...protectedOperation("Update a coupon."), parameters: [idParameter] },
      delete: {
        ...protectedOperation("Deactivate a coupon."),
        parameters: [idParameter],
      },
    },
    "/reviews": {
      get: publicOperation("List published reviews for a product."),
      post: protectedOperation("Submit a verified-purchase review."),
    },
    "/reviews/eligibility": { get: protectedOperation("Check review eligibility for a product.") },
    "/reviews/moderation": {
      get: protectedOperation("List reviews for moderation."),
      post: protectedOperation("Create a pending review for a delivered customer purchase."),
    },
    "/reviews/moderation/eligible-purchases": {
      get: protectedOperation("Find eligible purchases by exact order number."),
    },
    "/reviews/{id}/content": {
      patch: {
        ...protectedOperation("Edit the rating and text of a pending review."),
        parameters: [idParameter],
      },
    },
    "/reviews/{id}/moderation": {
      patch: {
        ...protectedOperation("Publish or reject a review."),
        parameters: [idParameter],
      },
    },
    "/shipping": {
      get: protectedOperation("List shipments."),
      post: protectedOperation("Create a manual shipment; dispatch=true marks a processing order shipped, with optional tracking."),
    },
    "/shipping/webhook/shiprocket": {
      post: publicOperation("Authenticate and apply Shiprocket tracking callbacks."),
    },
    "/shipping/serviceability": {
      post: protectedOperation("Check Shiprocket courier availability and rates."),
    },
    "/shipping/orders/{orderId}": {
      post: {
        ...protectedOperation("Create an idempotent Shiprocket forward shipment."),
        parameters: [idParameterPath("orderId")],
      },
    },
    "/shipping/{id}/awb": {
      post: {
        ...protectedOperation("Assign a courier and AWB to a Shiprocket shipment."),
        parameters: [idParameter],
      },
    },
    "/shipping/{id}/pickup": {
      post: {
        ...protectedOperation("Schedule or reschedule a Shiprocket pickup."),
        parameters: [idParameter],
      },
    },
    "/shipping/{id}/track": {
      get: {
        ...protectedOperation("Fetch current Shiprocket tracking information."),
        parameters: [idParameter],
      },
    },
    "/shipping/{id}/cancel": {
      post: {
        ...protectedOperation("Cancel an eligible Shiprocket shipment."),
        parameters: [idParameter],
      },
    },
    "/shipping/returns/{returnRequestId}/order": {
      post: {
        ...protectedOperation(
          "Create a Shiprocket return shipment for an approved return.",
        ),
        parameters: [idParameterPath("returnRequestId")],
      },
    },
    "/shipping/returns/{returnRequestId}/awb": {
      post: {
        ...protectedOperation("Assign a courier and AWB to a return shipment."),
        parameters: [idParameterPath("returnRequestId")],
      },
    },
    "/shipping/returns/{returnRequestId}/pickup": {
      post: {
        ...protectedOperation("Schedule or reschedule a return pickup."),
        parameters: [idParameterPath("returnRequestId")],
      },
    },
    "/shipping/returns/{returnRequestId}/track": {
      get: {
        ...protectedOperation("Fetch current return-shipment tracking information."),
        parameters: [idParameterPath("returnRequestId")],
      },
    },
    "/shipping/returns/{returnRequestId}/cancel": {
      post: {
        ...protectedOperation("Cancel an eligible return shipment."),
        parameters: [idParameterPath("returnRequestId")],
      },
    },
    "/shipping/{id}/status": {
      patch: {
        ...protectedOperation("Update shipment status and order history."),
        parameters: [idParameter],
      },
    },
    "/returns": {
      get: protectedOperation("List return requests."),
      post: protectedOperation("Request a return for delivered items."),
    },
    "/returns/{id}/status": {
      patch: {
        ...protectedOperation("Approve, reject, or receive a return."),
        parameters: [idParameter],
      },
    },
    "/refunds": {
      get: protectedOperation("List refunds."),
      post: protectedOperation("Create an idempotent refund."),
    },
    "/refunds/{id}/status": {
      patch: {
        ...protectedOperation("Finalize a manual refund."),
        parameters: [idParameter],
      },
    },
    "/newsletter/subscribe": {
      post: {
        ...publicOperation("Subscribe immediately and send a branded welcome email."),
        responses: {
          "200": { description: "Subscription saved." },
          "400": { description: "Invalid email address." },
          "429": { description: "Too many requests." },
        },
      },
    },
    "/newsletter/confirm": { post: publicOperation("Confirm a pending newsletter subscription with its unexpired token.") },
    "/newsletter/unsubscribe": { post: publicOperation("Unsubscribe using the token from the newsletter email.") },
    "/newsletter/subscribers": { get: protectedOperation("List newsletter subscribers (newsletter.read).") },
    "/appointments": {
      get: protectedOperation("List and search appointment requests (appointments.read)."),
      post: {
        ...publicOperation("Save a customization appointment request and attempt admin email delivery."),
        responses: {
          "201": { description: "Request saved. adminEmailStatus indicates the email delivery outcome." },
          "400": { description: "Invalid appointment details." },
          "409": { description: "Submission key reused with different details." },
          "429": { description: "Too many appointment submissions." },
        },
      },
    },
    "/appointments/{id}": {
      patch: {
        ...protectedOperation("Accept or reject a pending appointment and email the customer (appointments.read and appointments.write)."),
        parameters: [idParameter],
      },
    },
    "/appointments/{id}/retry-email": {
      post: {
        ...protectedOperation("Retry an unsent admin or customer appointment email (appointments.read and appointments.write)."),
        parameters: [idParameter],
      },
    },
    "/notifications": {
      get: protectedOperation("List user notifications."),
      post: protectedOperation(
        "Deliver an email through Resend or create an in-app notification.",
      ),
    },
    "/notifications/{id}/cancel": {
      patch: {
        ...protectedOperation("Cancel a queued notification."),
        parameters: [idParameter],
      },
    },
    "/dashboard/overview": {
      get: protectedOperation("Read dashboard commerce metrics."),
    },
    "/dashboard/analytics": {
      get: {
        ...protectedOperation("Read daily dashboard trends and previous-period totals for an inclusive UTC date range of up to 366 days."),
        parameters: [
          { name: "from", in: "query", required: true, schema: { type: "string", format: "date" } },
          { name: "to", in: "query", required: true, schema: { type: "string", format: "date" } },
        ],
      },
    },
    "/dashboard/sales": { get: protectedOperation("Read daily sales aggregates.") },
    "/banners": {
      get: publicOperation("List active banners."),
      post: protectedOperation("Create a banner."),
    },
    "/banners/manage": { get: protectedOperation("List banners for administration.") },
    "/banners/redirect-options": {
      get: {
        ...protectedOperation("Search active categories, active products or published text pages for banner links."),
        parameters: [
          { name: "type", in: "query", required: true, schema: { type: "string", enum: ["category", "product", "page"] } },
          { name: "q", in: "query", required: false, schema: { type: "string", maxLength: 160 } },
          { name: "page", in: "query", required: false, schema: { type: "integer", minimum: 1 } },
          { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 100 } },
        ],
      },
    },
    "/banners/{id}": {
      patch: { ...protectedOperation("Update a banner."), parameters: [idParameter] },
      delete: { ...protectedOperation("Delete a banner."), parameters: [idParameter] },
    },
    "/settings/public": { get: publicOperation("Read publicly visible settings.") },
    "/settings": { get: protectedOperation("List all store settings.") },
    "/settings/{key}": {
      put: {
        ...protectedOperation("Create or update a store setting."),
        parameters: [idParameterPath("key")],
      },
      delete: {
        ...protectedOperation("Delete a store setting."),
        parameters: [idParameterPath("key")],
      },
    },
  },
};
