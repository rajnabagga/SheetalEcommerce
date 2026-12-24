# Sheetal E-commerce Platform

Monorepo for Sheetal's storefront, administration app, and
TypeScript/Express API. See the architecture documents in
[`docs/`](./docs/).
For production preparation, see the
[Vercel deployment checklist](./docs/VERCEL-DEPLOYMENT.md).

## Workspace layout

```text
apps/
  storefront/       Next.js App Router customer storefront
  admin/            Next.js App Router admin application
  api/              Express REST API
packages/
  database/         Prisma schema, client, and migrations
  shared/           Shared runtime constants
  validation/       Shared Zod schemas
  types/            Shared TypeScript types
  ui/               Reusable React UI primitives
docs/               Approved architecture documentation
```

The storefront and admin applications are under `apps/storefront` and
`apps/admin`. The Express API is a modular monolith with versioned REST routes,
Prisma/PostgreSQL persistence, JWT authentication, permission-based access
control, OpenAPI documentation, request validation, structured logging, and
rate limits.

The global footer uses the supplied repeating background texture and payment
badge artwork. Its payment strip also retains the configurable payment note.
Payment badges are informational and do not configure checkout.
The storefront header lists all active categories managed in admin, in their
configured order. Desktop navigation opens a mega menu and moves categories into
a More dropdown only when they no longer fit; mobile navigation lists the same
categories. New category pages show
active products assigned in admin. Shop, search, category, product and wishlist
pages use the live catalog rather than prototype products.
Category URLs use `/<category-slug>`; old `/category/<category-slug>` links
redirect to the new address. Storefront page names are reserved for new category
slugs; existing categories with a conflicting slug retain their old URL.
The footer links to public `/privacy-policy` and `/data-deletion` pages. Account
and personal data deletion requests are handled by email, not automatically.
Categories with either new reserved slug remain accessible under `/category/`;
the corresponding root URLs now open the legal pages.
Product URLs use `/<category-slug>/<product-name>` with a unique suffix for
duplicate names. One active category is chosen consistently; products without a
usable category keep their `/products/<slug>` address. Product URL slugs remain
stable if names change, and existing product links continue to redirect.
The storefront shows a back-to-top arrow when the page is scrolled.
The Shop all page has a category filter drawer, sorting, and grid or list view;
its category and sort options continue to filter the live catalog.
The homepage Trending This Week and New Arrivals sections display each product's
published-review rating above its price; products without reviews show empty stars.
The header account icon opens the account menu when signed in and takes guests
to login. Signing out through the API returns the shopper to the home page with
a confirmation message.
In Admin → Homepage, users with banner editing permission can show or hide each
homepage section. Changes save automatically without deleting section content.
The top info bar switch applies sitewide; its message, link label and internal
destination can be edited in the same page. The info bar scrolls away while the
navigation remains at the top.
In Admin → Storefront → Banners, add desktop and mobile hero images by upload
or URL. Recommended sizes are 1920×720 (8:3) and 800×1000 (4:5) respectively;
other dimensions and aspect ratios are accepted. Uploads up to 20 MB are resized
and compressed in the browser; image URLs must be reachable by the admin browser.
Images fill the banner area without stretching, so their edges may be cropped. Existing
desktop-only banners remain editable and use their desktop image on mobile.
Choose the home page, an active category or product, a built-in or published
text page, or an optional custom HTTP(S) URL or internal path as the redirect.
Selections are saved as paths; if a destination slug changes, update the banner.
Active banners
are shown within their optional start and expiration dates, using UTC; the
expiration includes the entire day. Scheduled, draft and archived banners
do not appear until their status is changed to Active.
The hero displays an animated logo mark while banners and the first image load.
If no banners are
active, the existing default slides appear; a loading failure displays an error.
Category pages show their configured banner edge to edge and provide a filter
drawer with sizes, colors, published-review ratings, availability, category
attributes and base-price filters, plus server-side sorting and grid or list
view. Sizes and colors must match the same active variant. Stock uses unreserved
units at active locations; with size or color selected, availability applies
to matching variants. Color and rating counts cover active products in the
category; ratings group products by their rounded average of published reviews.
Multiple selected colors or ratings match any selection within that group.
Only one category attribute can be selected at a time;
prices use the product base price rather than variant-specific prices.

Customer order history, order details and shipment information use the signed-in
customer's orders. Admin order management supports date, status and search
filters, CSV export, order processing and shipment updates. Revenue excludes
cancelled and fully refunded orders; the status cards use the selected date
range. Refunds are not available from this screen.
In an order's details, admins can move individual confirmed items to processing
or cancel an item, and can update all active items together. The order remains
confirmed until all remaining items are processing; shipping stays order-wide.
Item cancellation releases its stock, but does not automatically refund payment.
To ship an order, open **Orders > View / edit**, move all active items to
processing, then use **Shipping**. Manual shipping can mark it shipped with an
optional courier and tracking number; mark it delivered once it arrives. Delivery
fulfills the reserved inventory and enables verified-purchase reviews. Existing
out-of-sync manual shipments can be repaired using **Sync shipped status**.
Alternatively, choose Shiprocket, enter the packed dimensions, create the
shipment, assign an AWB and schedule pickup. These actions contact Shiprocket
and may incur carrier charges. Use **Refresh tracking** or configured webhooks
to update the shipment and order. The API requires `SHIPROCKET_EMAIL`,
`SHIPROCKET_PASSWORD`, `SHIPROCKET_PICKUP_LOCATION` and
`SHIPROCKET_WEBHOOK_TOKEN`; configure the Shiprocket webhook for
`/api/v1/shipping/webhook/shiprocket` with the token in `x-api-key`.
Carrier updates are not guaranteed without a working webhook or a manual
tracking refresh. A second shipment cannot be created for the same order.
The **Shipping** tab lists existing outgoing shipments with search and status
and provider filters. Open a shipment to review it and use the existing manual
or Shiprocket actions; create new shipments from the order's Shipping section.
Viewing the tab requires `orders.read`; shipment actions require `orders.write`.
Manual orders can be linked to an existing customer (requires customer read
permission) or entered with new customer details without creating an account.
The admin reviews server-calculated prices and store fees before ordering.
Coupon codes can be applied subject to their normal date, usage, product and
payment restrictions. Coupons with a per-customer limit require a linked customer.
COD is recorded as pending; manually prepaid orders require the
`payments.record` permission, an external payment reference and confirmation
that payment was already received. The order and
stock reservations are created atomically. No online payment or refund is
initiated by this workflow.

### Payments

The Payments tab requires `payments.read` and supports searching and filtering
payments and reviewing their refund history. Staff with `payments.record` can
record the full COD collection, with a reference, once the order is delivered.
This only records money already collected.

Staff with `orders.write` can initiate refunds up to the remaining payment
balance. Razorpay refunds are sent to the provider and may remain processing
until its verified webhook arrives. If the provider response is uncertain,
check the provider and refund history before taking further action; do not
repeat the refund blindly. COD, bank-transfer and manual refunds create a
pending record only: staff must return the money externally before confirming
repayment in the Payments tab.

### Returns

The Returns tab requires `orders.read`; `orders.write` is required to approve
or reject requests, mark items received, arrange Shiprocket return pickups and
issue linked refunds. Search by order, customer email or tracking number and
open a request to review its items, reason and tracking events. Marking items
received does not restock inventory automatically.

Shiprocket return bookings require the `SHIPROCKET_RETURN_WAREHOUSE_ID`,
`SHIPROCKET_RETURN_WAREHOUSE_NAME`, `SHIPROCKET_RETURN_WAREHOUSE_EMAIL`,
`SHIPROCKET_RETURN_WAREHOUSE_PHONE`, `SHIPROCKET_RETURN_WAREHOUSE_ADDRESS`,
`SHIPROCKET_RETURN_WAREHOUSE_CITY`, `SHIPROCKET_RETURN_WAREHOUSE_STATE` and
`SHIPROCKET_RETURN_WAREHOUSE_PINCODE` settings, in addition to the Shiprocket
settings above. Booking and pickup can incur charges. If a booking response is
uncertain, verify it in Shiprocket; a retry only reconciles an existing booking
and will not automatically create another. Verify uncertain AWB and pickup
requests with the provider before retrying.

For a received return, staff choose a captured payment and refund amount. Only
one pending, processing or successful refund can be linked to a return; a
failed or cancelled refund can be retried. Any successful linked refund marks
the return refunded, even if the amount is partial. COD and other manual
refunds require external repayment and confirmation in Payments. The system
checks the payment's remaining balance, not an item-specific refund entitlement;
staff must determine the correct amount.

Admin modules that
previously showed temporary preview records now indicate when management is not
available.

### Newsletter subscriptions

The newsletter form subscribes a valid address immediately and sends a branded
welcome email; no confirmation is required. The welcome email does not contain
an unsubscribe link, so new subscribers do not receive a self-service
unsubscribe link. Previously issued links remain usable unless a new signup
replaces them. Tokens are stored only as hashes. Repeated requests for an
already subscribed address do not send another email or change its status.
Welcome email delivery happens after the subscription is saved; failures are
logged and do not undo the subscription. Delivery is not queued for retry.
The API deployment must include `apps/api/assets/newsletter-logo.png` for the
inline email logo.

**Admin > Growth > Newsletter subscribers** lists pending, subscribed and
unsubscribed addresses with search and status filters. It requires the
`newsletter.read` permission, granted to ADMIN by migration. This feature stores
subscriptions; it does not send newsletter campaigns or export addresses to an
external mailing service. Use only subscribed, non-unsubscribed addresses for
future newsletters and include an unsubscribe link in every marketing email.

### Abandoned cart reminders

Under **Admin > Website settings > Abandoned Cart Reminders**, staff with
`settings.write` can enable multiple reminders with unique delays of 1–720 hours
after the last cart change; `settings.read` is required to view the settings.
Reminders are disabled by default. Only active signed-in customers with a
verified account email and an active newsletter subscription are eligible.
Guest carts and accounts without verified email are excluded.

The API must be running with a configured email provider and `STOREFRONT_URL`.
It checks for eligible carts approximately once a minute and sends the branded
email with product links and an unsubscribe link. The links do not restore a
cart on another device. When several reminder times have passed, only the latest
due reminder is sent; older missed times are skipped. Checkout suppresses reminders for the submitted cart;
newsletter opt-out or a new subscription invalidates older reminder eligibility.
The settings screen shows delivery counts. Failed or interrupted sends are not
retried automatically because delivery may already have occurred; investigate
the API logs and email provider before taking further action.

### Customization appointments

The floating **Book Appointment** button is available throughout the storefront,
except `/checkout` and its nested routes. It opens an accessible, responsive form
for name, email, contact, address, city, six-digit Indian pincode and an optional
requirement. Sign-in is not required. No appointment date/time is requested;
the team arranges those details after accepting the request.

Requests are stored in `appointments`. **Admin > Sales > Appointments** supports
search, status filters, request details and accepting/rejecting pending requests.
Access requires `appointments.read`; decisions and email retries additionally
require `appointments.write`. The migration grants both permissions to ADMIN.
Decisions are final and concurrent conflicting decisions are rejected.

Configure `APPOINTMENTS_ADMIN_EMAIL` and one email provider in the API's private
environment. For Gmail, set `EMAIL_PROVIDER=gmail`, `GMAIL_USER` to the Gmail
address, and `GMAIL_APP_PASSWORD` to a Google App Password (not the Gmail login
password). Enable Google 2-Step Verification and create the password at
https://myaccount.google.com/apppasswords. Restart the API after changing its
environment. Do not commit credentials. Gmail may impose sending limits or block
sign-ins, and App Passwords may be unavailable on some accounts.

The default provider remains Resend: use `EMAIL_PROVIDER=resend` (or omit it),
`RESEND_API_KEY` and a verified `EMAIL_FROM`. Gmail selection is used by
authentication and appointment emails; the separate Notifications API still uses
Resend and its own existing settings.

Newsletter, authentication, staff invitation, appointment and email notification
messages share the newsletter's branded layout and embedded logo. Notification
HTML is placed inside that layout; plain-text email content remains available.

New requests email the admin inbox; acceptance or
rejection emails the address supplied in the form. Email failures never discard
the request or decision: the admin sees the failure code and can retry each
unsent email after resolving the configuration/provider issue. Pending email
attempts can also be retried if the server stopped during delivery. For Gmail,
an interrupted attempt must be at least two minutes old before it can be retried.
SMTP cannot guarantee duplicate-free delivery after an interruption: check the
Gmail sent folder before confirming a retry. Resend retries reuse the original
recipient and provider idempotency key. There is no background retry worker.
The public endpoint returns only the request reference, status and admin
email status, and allows five submissions per IP per 15 minutes. A submission
UUID prevents an identical network retry from creating another request.

In Admin → Categories, edit the main image, separate desktop and mobile
banners, banner headline, description, status, parent category, SEO fields,
HSN code, GST override, and attribute tags. Create subcategories by selecting
a parent category. The category list shows all categories, including
subcategories, and can be searched by name or slug and filtered by status.
The total, active and inactive counts cover all non-deleted categories and do
not change with the filters. Clear the filters to drag categories into a new
order, or use the move buttons; changes save automatically and apply to the
storefront category list. Header menu order remains separate in **Navbar & Footer**.
Tags are displayed in the category mega menu; in Products,
select categories when creating or editing a product, then assign their matching
attributes in **Basic info** (or use **Categories and attributes**). Those
menu links filter the product list. Removing a product category removes its
assigned attributes. Removing a category attribute also removes its product
assignments.

In Admin → Colors, search, add, edit and delete catalog colors and their
hex codes using a color picker or hex input. The catalog starts with predefined colors; existing variant and
image colors are imported, with unknown hex codes left unset until edited.
Choose catalog colors by name and swatch in a product's Variant & Stock tab. Renaming a color
updates its variant options, generated variant names and color images;
deletion is blocked while any product uses it. Category filters show the
catalog swatch for colors used by active products in that category.

In Admin → Products, upload product images and enter available stock for each
variant and active inventory location. Drag the handles in the product table to
save a new sequence automatically. The image column shows the primary product
image, or the first image when no primary is set. The header checkbox selects
the current page; selections remain when changing pages or filters. Moving filtered products changes their
position in the full catalog. **Reorder products** opens
the full catalog, including products beyond the main list's 500-item limit;
use its position control to move a product to any number, then save. This sets the default **Featured** storefront
order across product and category listings. New, unordered products appear
first until the next reorder; explicit sorts such as Newest and price remain
available. A new product starts with a default
variant; additional variants have their own SKU and stock. Existing images are
kept when adding more. Stock adjustments require inventory permissions and retain
reserved quantities; if stock changed while editing, refresh before saving again.
Set a global low-stock threshold in Admin → Settings (default 10), or enter
product and size overrides in each product's Variant & Stock tab. A blank size
threshold uses the product threshold, then the global value. A blank product
threshold uses the global value; zero is a valid override. Stock is low when
available units are at or below the applicable threshold. Product pages show
the remaining quantity on each in-stock size when its available stock across
active locations is low. In Admin → Inventory,
search by product, variant or SKU, filter by location or low availability for
each variant and location, and review
on-hand, reserved and available quantities. Use Adjust to record a restock, correction,
return or damaged stock with a reason; reserved stock cannot be removed. The
movement history includes order reservations and fulfillment as well as manual
adjustments. Add inventory locations under Locations, then enter initial variant
stock for them in the product editor. Inventory read and write permissions apply.
In Admin → Customers, search customer-only accounts by name, email or profile
phone and view their profile and saved addresses. Orders and returns require
`orders.read`; reviews require `reviews.read`. These histories include only
records linked to the account, not guest orders matched by email. Staff with
`customers.write` can edit profile names and phone or suspend/reactivate an
account. Editing the profile phone does not change a verified sign-in identity.
Uploaded images are resized in the browser, with up to 20 images per product.
The product editor separates basic information, variant and stock, specification
and delivery and returns, SEO, media, and similar products into tabs. Enter a
colors with multiple sizes, each with a unique SKU, location-specific stock,
regular price and optional discounted selling price. Leave both size prices
empty to use the product price. Use **Upload images** to select multiple images
for each color and preview them before saving; these
share the 20-image product limit with general media. The storefront shows the
selected color's images, falling back to general images when none are assigned.
Each color also supports MP4 and WebM videos up to 6 MB each. Preview new
videos before saving, or remove saved videos in the product editor. Up to 20
videos may be stored per product, separately from the image limit. The
storefront gallery shows videos for the selected color with a preview frame
and play indicator. Upload large batches
across multiple saves if the combined product request exceeds 13 MB.
Each color choice shows its first assigned image without a visible color name,
when available; colors without an assigned image remain labeled.
After a color is selected, size choices show only sizes assigned to that color,
including sizes that are out of stock.
The first variant is selected by default, including when it is out of stock.
Products whose variants cannot be distinguished by their options show a compact
variant dropdown so each variant remains selectable.
Existing variants, general images, and unchanged prices are retained.
The Basic info tab supports a short description (up to 500 characters), formatted
full descriptions, material, care instructions, and category attributes. The
short description appears below the product code; the full description appears
in the Description tab. Existing products have no short description until added.
Specification & Delivery & Returns
contains editable specification name/value rows and separate free-form product
tags (press Enter to add each tag). Its delivery and returns editor supports
tables and policy links; its content and specifications appear on that product's
page.
Existing plain text is retained until edited.
In SEO & Meta, set optional comma-separated keywords and an absolute canonical
URL, upload an OG image, and enable automatic Product structured data. The OG
image is publicly served only for active products. In production,
`NEXT_PUBLIC_API_BASE_URL` must be a publicly reachable HTTPS address so social
crawlers can fetch it. Structured data reflects saved variant prices and stock;
it does not guarantee a search-engine rich result.
Choose similar products manually; active selections appear first and remain
directional. Up to eight more active products in the same active category and
currency are suggested automatically, ranked by shared category attributes,
product tags, specifications and name words, then by closest price. Products
without a matching category are not suggested. The icon beside the product image's
wishlist button scrolls to these products, or an empty-state message when none
are available.
Product pages also show up to four recently viewed active products below similar
products. Viewing history stays in the shopper's browser and is not shared
between devices; clearing browser storage removes it.
Product counts cover the full non-deleted catalog. Low stock counts active
products whose total available units, summed across active variants and active
inventory locations after reservations, are at or below their applicable
threshold. Inventory and dashboard low-stock counts instead compare each
variant/location record's available units with its size threshold, falling back
to the product threshold and then the global threshold.
Active catalog products have product-detail pages using their saved images,
variants, active-location stock and published reviews. The review stars show the
average across all published reviews, or an unrated state when there are none.
Signed-in customers can review a product once after a non-cancelled order item
is delivered, from the product page or their order list. Reviews are pending
until an administrator with `reviews.write` approves them in **Reviews**;
administrators can also reject or change a moderation decision. Only published
reviews appear publicly or contribute to ratings. Sign in with the account
associated with the delivered order.
In **Reviews**, administrators with `reviews.write` can add customer-provided
feedback by finding the exact delivered order number and selecting a purchased
product linked to a customer account. The one-review-per-customer-and-product
rule still applies. They can also edit the rating, title and text of pending
reviews before approving them. Admin creation and edits are recorded in the
audit log; edits replace the visible review text.
Catalog and category cards show the same review averages, any base-price
discount, and a link to the product details.
Buy now adds the selected
variant to the existing bag and continues to checkout. Pincode checks, COD availability, chat and
appointments are not configured and are shown as unavailable.
Adding a product to the bag displays a confirmation by the header cart, with a
link to view the cart.
Adding a variant or increasing its quantity checks currently available stock at
active locations, including units already in the bag, and shows the maximum when
that limit would be exceeded. A variant is limited to 100 units per bag. Stock
is not reserved until checkout, which checks availability again.
The checkout uses a separate header and three steps: bag, delivery address, and
payment. Customers can add, edit, delete, and select saved delivery addresses,
choose the same or a different saved billing address, and provide a contact
email. The address form includes separate name fields, optional address labels,
and independent delivery and billing defaults. The order summary offers online
payment and cash on delivery. The address step displays the additional COD
charge; selecting COD validates the address and places the order directly.
The server checks that the displayed COD charge has not changed before creating
the order. Other displayed prices are estimates and may change at checkout;
delivery availability is checked manually by staff. COD payment
remains pending and is not marked paid merely because the order is confirmed.
The confirmation screen shows the order reference; invoice download is not yet available.
Customers can cancel a whole order or a single item (`POST /orders/:orderNumber/items/:itemId/cancel`)
until it is handed to shipping. Item cancellation releases only that item's stock,
prorates any coupon discount and reduces the order total; shipping, platform and COD
fees are not refunded, and cancelling the last item cancels the order. Refunds for
prepaid orders are still issued by an admin (the status history records the amount due).

Admins manage information pages under **Text pages** (Storefront group in the admin menu).
Pages are stored in `text_pages`, edited with the rich-text editor, sanitized by the API,
and served at `/pages/<url>` on the storefront (`GET /text-pages/slug/:slug`). Pages with the
URLs `terms-of-use` and `privacy-policy` also replace the built-in copy on `/terms`, `/privacy`
and the My Account Terms/Privacy pages. Link to pages from the footer settings.
The homepage About SBS button links to `/pages/about-us`; edit the published **About us**
text page while keeping its URL `about-us` to update that destination. A data migration
adds initial content only if no page already uses that URL.
Edit that page to manage its banner, journey, story and craftsmanship images, headings
and text. Images are resized on upload; the initial images are placeholders. The journey
uses the page's existing content. Both `/about` and `/pages/about-us` show the same page;
unpublishing it hides it from both storefront URLs.
The same editor includes **Homepage About Us section** controls for its heading,
subtitle, description, image/alternative text and button label. These save separately
from the full page's copy and use the existing Homepage visibility toggle. Homepage
content remains visible when the full page is a draft; publish the page for the
button destination to be available. The button continues to link to `/pages/about-us`.
Older saved layouts retain the original homepage content until edited.
Storefront text uses the locally bundled Montserrat font. Homepage section
headings use locally bundled Belleza, a free Optima-style alternative; the
requested Optima/Candara stack remains a fallback. The bundled fonts and their
licenses are in `apps/storefront/src/app/fonts`, so builds do not need to fetch
them from Google.
Body text and headings on other pages are unchanged.
Each About Us image field shows its current preview and an **Upload image** button,
including previews for built-in images before a replacement is uploaded.
Text-page rich-text editors also offer **Text color**, **Apply color**, **Reset color**
and **Insert image**. Select text to color it, or place the cursor to insert an uploaded
image with optional alternative text. Images are resized/compressed before insertion.
Image-only content is supported. Each rich-text field allows up to 2 million HTML
characters. The API retains supported formatting, allowed text colors and validated
JPEG uploads while removing unsafe markup.
Orders and payment attempts are created only after address validation. Cart
totals are estimates until the server confirms the order. Coupon entry is not
available in the storefront checkout. Website settings configure the platform
fee, shipping fee, COD charge, and optional free-shipping threshold. The threshold is based
on the merchandise subtotal after discounts; no additional GST is calculated on
these fees, including the COD charge. Checkout snapshots the fees in the order and includes them in the
server-verified payment total. Unconfigured fees are zero. The global HSN code
is stored for future reporting and is not currently applied to order items.
Customers who are not signed in are directed to `/login` and return to
the delivery step after signing in with a mobile number, Google, or Facebook.
New social identities create customer accounts. To use an existing account,
sign in first and link the provider under My account; accounts are never linked
automatically by email. If a social provider supplies an email already associated
with an account, sign in to that account and link the provider first. Facebook
may not supply an email, so sign in and link first to avoid creating a separate
account. Existing unverified phone fields are not linked automatically. Customers
without an account email enter a contact email at
the delivery step for order fulfillment; this does not become a login email.
Checkout requires a customer account; an admin or staff session is not treated as
a customer login. Admin and storefront sign-ins share a browser session, so
signing in as a customer replaces an existing admin session in that browser.

Mobile verification requires `MSG91_AUTH_KEY` and `MSG91_TEMPLATE_ID` in the
API's private environment. Use an approved MSG91 OTP template containing
`##OTP##` and enable the provider account for Indian mobile numbers. Without
both settings, checkout displays an unavailable message. Never put the key in
frontend configuration or commit it. The API limits OTP requests and attempts;
real SMS delivery depends on the provider configuration.

For social sign-in, configure `API_PUBLIC_URL`, `STOREFRONT_URL`, and the
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `FACEBOOK_CLIENT_ID`, and
`FACEBOOK_CLIENT_SECRET` values privately in the API environment. Register
`<API_PUBLIC_URL>/api/v1/auth/social/google/callback` in the Google OAuth
client and `<API_PUBLIC_URL>/api/v1/auth/social/facebook/callback` in
Facebook Login's valid OAuth redirect URIs. For local development these are
`http://localhost:4000/api/v1/auth/social/google/callback` and
`http://localhost:4000/api/v1/auth/social/facebook/callback`. Use HTTPS for
production and ensure the storefront and API can share the app's same-site
cookies. Enable the provider apps for the relevant test users or publish them
as required. Facebook Login may require app review, a privacy policy, and
data-deletion configuration before public use. Social-only customers provide a
contact email at checkout; provider email addresses do not become account
login emails. Missing credentials show an explicit unavailable message.

In Admin → Size charts, create and edit reusable charts with up to eight columns
and 100 sizes. The first column holds unique size labels; other cells accept
positive measurements in inches or ranges such as `32-34`. Reorder columns by
dragging or using the arrows. Assign one chart per category in Admin →
Categories. Products show the charts for all their active categories, labelled
by category; charts are not inherited from parent categories. Remove category
assignments before deleting a chart.
The product page shows the chart link beside the size selector and opens the
charts in a panel with inch/centimetre conversion
and general measuring guidance. Chart rows do not select product variants.
Optionally upload an image to a size chart; its assigned categories show that
image in the How to Measure tab alongside the general guidance. Images can be
replaced or removed in the chart editor.

In Admin → Website settings, **Global GST** sets the default percentage.
An empty category GST uses the global rate; `0` overrides it as No GST. For a
product assigned to multiple active categories, the lowest applicable rate
is used. Prices include GST; the included tax is calculated per order line
before discounts and is not added again to the payment total. An unset global
rate is zero. This pre-discount tax rule can show tax on a fully discounted
order; review the setting and rule with your tax adviser before live use.

## Requirements

- Node.js 24 LTS (or a supported Node.js version accepted by the installed
  Next.js and Prisma releases)
- npm 11
- PostgreSQL 16+ and Redis 7+ for database/cache development

## Install

From the repository root:

```powershell
npm install
Copy-Item apps\storefront\.env.example apps\storefront\.env.local
Copy-Item apps\admin\.env.example apps\admin\.env.local
Copy-Item apps\api\.env.example apps\api\.env
Copy-Item packages\database\.env.example packages\database\.env
```

Replace local placeholder values with your own development services. The three
apps can start without connecting to PostgreSQL/Redis; database commands
require a reachable PostgreSQL instance. Never commit real `.env` files.

## Development

Start all applications:

```powershell
npm run dev
```

Or start them separately:

```powershell
npm run dev:storefront
npm run dev:admin
npm run dev:api
```

| App             | Local URL                         |
| --------------- | --------------------------------- |
| Storefront      | http://localhost:3000             |
| Admin dashboard | http://localhost:3001             |
| API liveness    | http://localhost:4000/health/live |
| API reference   | http://localhost:4000/api-docs    |

The admin dashboard accepts an inclusive UTC date range of up to 366 days and
compares it with the preceding period of equal length. Daily charts and the
expandable table use order creation dates and active account creation dates.
Revenue excludes orders currently pending or cancelled; account and order
statuses reflect their current state, not their state on the selected dates.
Active products and low-stock inventory are current snapshots and do not
change with the selected range. Sales trends count all orders, while revenue
excludes pending and cancelled orders. Week, month and year shortcuts select
rolling ranges of 7, 30 and 365 days. Best sellers rank non-cancelled items by
units ordered, excluding pending and cancelled orders; their revenue is the sum
of item line totals, not the order grand total. New users are currently active
accounts created in the range. User names and order customer names require
customer and order read permissions respectively.
Top Reviews shows up to five published, non-deleted reviews created in the
selected range, ranked by rating and then newest first. The dashboard section
and read-only Reviews list require `reviews.read`; the dashboard shows a
reviewer's last name only with `customers.read`. The Reviews list includes
pending and rejected reviews as well as published ones, and moderation requires
`reviews.write`.

Use **Export report** to download a PDF or Excel workbook for the applied
dashboard range (not unapplied date inputs). It includes dashboard summaries
and daily trends, the dashboard's five best sellers and, with `reviews.read`,
up to five top reviews. With `orders.read` it also includes all orders created
in the range and their items; with `customers.read` it includes all currently
active, non-deleted accounts created in the range. Sections without permission
are omitted and noted in the report. Records are fetched while the report is
prepared, so concurrent changes can affect the results. Large exports may take
time and use browser memory. PDF sections use tables with repeated column
headings across pages and are rendered as images; Excel amounts
that cannot safely retain their precision are stored as text.

### Reports

The **Reports** tab provides separate Orders, Products, Inventory, Customers,
Payments, Refunds, Shipments and Returns tables. Select an inclusive UTC date
range of up to 366 days and download the selected table as CSV or Excel.
Orders, customers, payments, refunds and shipments use their creation dates;
returns use the request date. Products and inventory are current snapshots and
ignore the date range. Statuses are current rather than historical.

Reports require their existing module read permissions: `orders.read` for
orders, refunds, shipments and returns; `catalog.read` for products;
`inventory.read` for inventory; `customers.read` for customers; and
`payments.read` for payments. Order amounts include all statuses and are not
the same as collected revenue. Inventory includes inactive locations; available
stock is on hand minus reserved. Customer reports include non-deleted active or
suspended customer-only accounts. Each report describes its scope in the UI.

Exports fetch all pages of the selected report, up to 100,000 rows, and can be
affected by concurrent changes. Choose a smaller date range if the limit is
exceeded; product and inventory snapshots cannot be narrowed by date. CSV
neutralizes spreadsheet formulas, and Excel values are stored as text to
preserve precision and prevent formula execution.

### User management

The **User management** tab requires `access.manage`. It lists staff and
administrators separately from customers, and supports profile edits, account
suspension, reactivation and role assignment. Create a custom role in this
tab and choose its permissions before assigning it. The built-in `STAFF` role
only enables dashboard sign-in and grants no permissions; `ADMIN` includes
`access.manage` and its other configured permissions. Anyone with
`access.manage` can grant administrator access. Role assignment changes revoke
existing sessions, and the last active
administrator cannot be suspended or stripped of the administrator role.

The **Roles & permissions** tab also requires `access.manage`. It lists roles,
assigned-account counts and permissions, and supports creating roles, editing
role details and permissions, and deleting unassigned custom roles. Assign
roles to staff in **User management**. Permission changes apply to all
assigned accounts on their next request. System role keys cannot be renamed or
deleted; `STAFF` cannot grant permissions, existing `CUSTOMER` permissions can
only be removed, and `ADMIN` must retain `access.manage`. To grant staff
permissions, create a separate staff role and assign it in User management.
The API prevents removing the current
user's last `access.manage` grant. Role edits, permission changes and deletions
are audited.

Inviting staff requires a configured transactional email provider and the API's
`STOREFRONT_URL` pointing to the public storefront (HTTPS in production). Staff receive a single-use,
one-hour link to set their own password, then sign in through the admin
dashboard. An existing customer email cannot be converted into a staff account
through this workflow. If delivery cannot be confirmed, the account still
exists: check email delivery and use **Resend invitation** rather than creating
it again. Resending invalidates earlier links; suspended accounts cannot accept
invitations. No more than three links can be issued per account in 15 minutes.

In Admin → Homepage management, use **Collection promotion** to edit the centre
text and button and upload or remove images in the left and right galleries.
Images appear in upload order and are resized before saving.
Use **Instagram Diaries** on the same page to upload images and set an internal
site path or a website address for each card. Website addresses without a
scheme are saved as HTTPS links.
Use **Customer testimonials** to add, edit, or remove customer names, quotes,
and optional photos. The form previews the selected photo before saving and the
current photo when editing; removing the photo hides its preview.
Testimonials appear below Instagram Diaries in the order
added; customers can select a story using the carousel dots.
Use **Articles & blogs** to publish, edit, or remove articles with a cover image,
title, and plain-text body. The homepage shows the three most recently added
articles below testimonials; older articles remain available via **View all
articles**. Editing an article does not change its position.
In Admin → Website settings, use **Footer settings** to edit the footer logo,
branding, link groups, newsletter text, and copyright. Links accept site paths
or HTTP(S) website addresses. Newsletter subscribers are managed separately in
**Growth > Newsletter subscribers**.

## Checks and database commands

```powershell
npm run lint
npm run typecheck
npm run format:check
npm run build
npm run db:generate
npm run db:format
npm run db:validate
npm run db:migrate
npm run db:migrate:deploy
npm run db:seed
npm run db:studio
```

Prisma uses the schema in `packages/database/prisma/schema.prisma` and reads
`DATABASE_URL` from `packages/database/.env`. Migrations must be reviewed and
committed; do not use database reset commands on shared or production data.
The recommendation ranking database test runs only when
`SIMILAR_PRODUCTS_TEST_DATABASE_URL` points to a migrated test database; its
synthetic records are rolled back. Run it with
`npm exec --workspace @sheetal/api -- tsx --test src\modules\products\similar-products.database.test.ts`.
The seed command requires `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` in the
database package environment file and refuses to run when `NODE_ENV=production`.

## Configuration

Each app/package has an `.env.example` describing its local configuration.
Only browser-safe values use the `NEXT_PUBLIC_` prefix. Keep database,
authentication, Redis, and provider credentials server-side. The shared
root `.env.example` is a reference, not a loaded configuration file.

The API requires `DATABASE_URL` and a randomly generated `JWT_SECRET` of at
least 32 characters. Configure provider secrets only when enabling those
integrations. Apply reviewed Prisma migrations before serving database-backed
routes.

## Architecture

This is a modular-monolith direction with independent web/admin/API processes
and a shared PostgreSQL database. The approved boundaries, data model, API
conventions, security guidance, integrations, and roadmap are documented in
[`docs/project-overview.md`](./docs/project-overview.md) and its linked
architecture documents.
