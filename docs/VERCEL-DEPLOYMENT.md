# Production deployment checklist

This guide prepares the storefront and admin for Vercel and the Express API for
a separate, persistent Node.js host. It does not deploy the application.
Production domains, providers and the Vercel plan still need to be chosen.

## Architecture and prerequisites

- [ ] Create separate Vercel projects for `apps/storefront` and `apps/admin`.
      Host the API as an always-on service with HTTPS, Node.js 24, access to
      PostgreSQL and an instance that can run the abandoned-cart worker.
- [ ] Use storefront, admin and API hostnames under the same registrable domain,
      for example `shop.example.com`, `admin.example.com` and `api.example.com`.
      The API uses secure `SameSite=Lax` cookies. Vercel preview hostnames on a
      different site will not necessarily support login or social sign-in;
      provide same-site staging hostnames and isolated staging services.
- [ ] Review the Git status and explicitly add the intended application files,
      workspace packages, lockfile, migrations, public assets and API email
      logo before a Git-based deployment. Many project files were untracked
      during the initial assessment. Do not commit real environment files.
- [ ] Choose the API host, PostgreSQL provider, regions, backups, restore
      procedures, secret storage, monitoring and rollback owner. Keep the
      database in the same or a nearby region as the API.
- [ ] Set Node.js 24 on both Vercel projects and on the API host. Verify the
      Linux production build and runtime: shared workspace packages currently
      export TypeScript source and must be available to Node at runtime.
- [ ] Use a separate staging database and separate test-mode provider
      credentials. Never point preview deployments at production credentials
      or data.

## Build and start

The repository is an npm workspace; retain the root `package-lock.json`,
workspace manifests and `packages/` when installing or packaging an app.
The Next.js configurations already transpile the required shared packages.
The admin About-page editor bundles its three built-in preview images locally;
its build does not depend on storefront banner files. Update the admin copies
when the corresponding storefront defaults change.

| Service | Project root | Build command | Start |
| --- | --- | --- | --- |
| Storefront | `apps/storefront` | `npm run build` | Vercel managed |
| Admin | `apps/admin` | `npm run build` | Vercel managed |
| API | repository root | `npm run db:generate` then `npm run build --workspace @sheetal/api` | `npm run start --workspace @sheetal/api` |

From the repository root, the frontend equivalents are
`npm run build --workspace @sheetal/storefront` and
`npm run build --workspace @sheetal/admin`. Set the public API URL before
building either frontend. Vercel should detect the root workspace and
lockfile; confirm its install and build logs include the shared dependencies.
Do not use a static export: the apps require Next.js server features.

On the API host:

- [ ] Install the lockfile with build dependencies, for example
      `npm ci --include=dev`. Prisma and TypeScript are development dependencies
      needed during generation and compilation.
- [ ] Supply `DATABASE_URL` during Prisma generation: the Prisma config
      requires it even though generation does not apply migrations.
- [ ] Generate Prisma Client on the target Linux platform and build the API.
      Keep the installed workspace packages, generated client, native binaries,
      `apps/api/dist` and `apps/api/assets/newsletter-logo.png` in the runtime
      image. The API build alone does not copy the logo.
- [ ] Start with `NODE_ENV=production` and the host-provided `PORT`. Check
      `/health/live` and `/health/ready`; readiness queries PostgreSQL.
- [ ] Test the actual production artifact on the chosen host before release.
      A successful TypeScript compile alone does not verify Node module
      resolution, native binaries, assets or connectivity.

## Environment variables

Configure values separately for production and staging using each provider's
secret manager. Never put secrets in `NEXT_PUBLIC_*`, logs, examples, Git or
client-side code. Do not copy production secrets into previews.

### Storefront and admin

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_API_BASE_URL` | Public HTTPS API URL ending in `/api/v1`, for example `https://api.example.com/api/v1`. |

Set this on **each** Vercel project for every environment before building.
Next.js embeds the value in browser bundles at build time; changing it requires
a rebuild. Production builds reject missing, loopback, non-HTTPS, malformed or
credential-bearing API URLs. Local development still defaults to
`http://localhost:4000/api/v1`.

### API core

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | Set to `production` on the persistent API host. |
| `PORT` | Listening port; normally supplied by the host. |
| `DATABASE_URL` | PostgreSQL runtime connection string, with provider-recommended TLS and pooling. |
| `JWT_SECRET` | Private authentication secret of at least 32 characters. |
| `STOREFRONT_URL` | Production HTTPS storefront origin used for links. |
| `CORS_ORIGINS` | Comma-separated exact HTTPS storefront and admin origins, including `STOREFRONT_URL` without its trailing slash. No paths, wildcards or localhost. |
| `COOKIE_DOMAIN` | Optional shared parent domain such as `.example.com`; omit unless needed and verified with the selected hostnames. |
| `TRUST_PROXY_CIDRS` | Optional comma-separated trusted proxy IP addresses or CIDR ranges. Leave unset unless the network topology and proxy sanitization have been verified. |
| `LOG_LEVEL` | Optional structured log level; defaults to `info`. |

The service defaults to trusting no proxy. Configure `TRUST_PROXY_CIDRS` only
with the actual upstream proxy addresses provided by the API host, and ensure
the upstream overwrites untrusted forwarded headers and direct access cannot
bypass it. Broad trust can let clients spoof their IP; leaving it unset behind
a proxy can make unrelated clients share a rate-limit key. Verify client IP
handling and rate limits on the actual host before accepting traffic.

The current rate-limit stores are process-local. Run a single API instance
initially and account for overlap during deploys; limits are not shared across
replicas or restarts. A production multi-instance rollout requires a tested
shared rate-limit store and an appropriate worker strategy. `REDIS_URL` exists
in older documentation, but no Redis client or cache is implemented; do not
assume Redis is connected or protecting rate limits.

### Email, authentication and integrations

Configure only the services in use, but complete each required group:

| Feature | API-only variables |
| --- | --- |
| Email | `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM`; or `EMAIL_PROVIDER=gmail`, `GMAIL_USER`, `GMAIL_APP_PASSWORD`. |
| Appointment notices | `APPOINTMENTS_ADMIN_EMAIL` and a configured email provider. |
| Social login | `API_PUBLIC_URL`; `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`; `FACEBOOK_CLIENT_ID`, `FACEBOOK_CLIENT_SECRET` for enabled providers. |
| Mobile OTP | `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`. |
| Razorpay | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`. The key ID is returned to the browser; the secrets are not. |
| Shiprocket | `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`, `SHIPROCKET_PICKUP_LOCATION`, `SHIPROCKET_WEBHOOK_TOKEN`. |
| Shiprocket returns | `SHIPROCKET_RETURN_WAREHOUSE_ID`, `SHIPROCKET_RETURN_WAREHOUSE_NAME`, `SHIPROCKET_RETURN_WAREHOUSE_EMAIL`, `SHIPROCKET_RETURN_WAREHOUSE_PHONE`, `SHIPROCKET_RETURN_WAREHOUSE_ADDRESS`, `SHIPROCKET_RETURN_WAREHOUSE_CITY`, `SHIPROCKET_RETURN_WAREHOUSE_STATE`, `SHIPROCKET_RETURN_WAREHOUSE_PINCODE`; optional `SHIPROCKET_RETURN_WAREHOUSE_ADDRESS_2` and `SHIPROCKET_RETURN_WAREHOUSE_COUNTRY`. |

Configure provider groups together. For Resend production startup requires the
API key and sender; verify the sending domain. `SEED_ADMIN_EMAIL` and
`SEED_ADMIN_PASSWORD` are for a separately reviewed seed operation, not
frontend variables or routine application startup. `AUTH_SECRET` and
`ADMIN_URL` in older examples are not used by the inspected application
runtime.

## PostgreSQL and migrations

- [ ] Preserve PostgreSQL. Choose an appropriate managed connection pool and
      connection cap for the API, background work and provider limits. Test
      transactions and the provider's recommended pool mode with Prisma.
- [ ] Take and test a backup. Review all migrations and compare their status
      against the target database. The repository currently has 41 migration
      directories; their production application status has not been checked.
- [ ] On staging, generate the client and run `npm run db:migrate:deploy` as a
      controlled release step. If the provider requires a direct migration
      connection rather than a pooled URL, supply that connection as
      `DATABASE_URL` only to the migration process; use the runtime connection
      for the API process.
- [ ] Verify staging data, authentication, transactions, uploads and rollback.
      Approve the production migration separately; never run `migrate dev`,
      reset or seed automatically against production. A code rollback may not
      reverse a schema change, so review each migration's compatibility.

## Provider setup and smoke tests

- [ ] Register the exact Google and Facebook callbacks:
      `https://api.example.com/api/v1/auth/social/google/callback` and
      `https://api.example.com/api/v1/auth/social/facebook/callback`.
      Set `API_PUBLIC_URL` to the API origin, without `/api/v1`. Verify login,
      account linking, redirects, cookies and logout from the real hostnames.
- [ ] Configure the Razorpay webhook at
      `/api/v1/payments/webhook/razorpay` and verify successful and failed
      payments, signatures, retries, duplicate events and refunds using test
      mode before using live credentials.
- [ ] Configure the Shiprocket webhook at
      `/api/v1/shipping/webhook/shiprocket` with the configured token in
      `x-api-key`. Verify serviceability, shipment creation, tracking, returns
      and duplicate webhook delivery in an appropriate test environment.
- [ ] Test registration, password reset, email delivery, OTP, customer and
      admin permissions, CSRF, checkout, inventory, order processing, image
      uploads and the maximum-size product video including range playback.
- [ ] Verify the API remains running without incoming requests. Its existing
      worker checks abandoned carts approximately once a minute and sends
      emails. Monitor failures, interruptions and duplicate delivery; do not
      run an additional worker unless overlap and recovery are designed.
- [ ] Check logs, alerting, certificate renewal, provider quotas, backup
      restore and rollback. Ensure logs and deployment artifacts contain no
      credentials.

## Why the API is not a Vercel Function in this design

Vercel can host Express, but the current API starts a listener and an in-process
worker. Serverless instances cannot be relied on to run that timer continuously.
The API also accepts JSON bodies up to 13 MB and 6 MB videos encoded as base64,
and serves buffered video responses. Vercel Functions normally limit request
and buffered response bodies to 4.5 MB. A larger request limit is a paid-plan
public beta with additional requirements and does not by itself solve video
responses. An all-Vercel API would require a separately designed scheduler,
direct uploads/media delivery, a serverless entrypoint that retains config
validation, shared rate limits, database connection controls and end-to-end
testing. Hobby cron's daily schedule is not equivalent to the current
one-minute worker.

## Local verification and outstanding checks

The storefront and admin production builds succeeded in an isolated Windows
workspace using a placeholder HTTPS API URL. The storefront build logged a
`DYNAMIC_SERVER_USAGE` message during homepage data collection and completed
with the homepage marked dynamic; verify this with the real staging API.
The API was compiled and its production configuration, CORS and email asset
were smoke-tested locally. Linux native binaries, actual hosting, PostgreSQL
pooling, provider integrations, domain cookies and production migrations
remain unverified. Standard linting of some existing UI files reports missing
`@next/next/no-img-element` rule definitions in the repository's ESLint
configuration; linting those files with inline directives disabled succeeds.

References: [Vercel monorepos](https://vercel.com/docs/monorepos),
[Express on Vercel](https://vercel.com/docs/frameworks/backend/express),
[Function limits](https://vercel.com/docs/functions/limitations), and
[Cron limits](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing).
