# retail-inventory-alert-prototype
Prototype: in-stock alert, ordering and stockout screens (React, TypeScript, MUI, Cloudflare)

## Login

The application uses ID and password login. Users are stored in the D1 `users` table and sessions in `sessions`; passwords are salted PBKDF2-SHA256 hashes and sessions use secure HttpOnly cookies.

Deployment fails when no active user exists.

Add or reset a user with `USER_PASSWORD=... node scripts/user-upsert.ts --user-id <id> --display-name <name> --remote --tenant <tenant-id>`. `--remote` requires `--tenant`. Passwords must not be placed on the command line. To generate one, use `--generate-password-file <path>` instead. Add `--local` for the local D1 database.

## Billing (SaaS mode)

Set `SAAS_ENABLED` to `"true"` in `wrangler.jsonc` to enable Stripe monthly prepayment. The secrets below are set with `wrangler secret put`; none is stored in the repository.

- `STRIPE_SECRET_KEY`: the Stripe secret key used for Checkout, the customer portal and price lookup
- `STRIPE_PRICE_ID`: the monthly fixed-amount recurring price; its amount and currency come from Stripe
- `STRIPE_TAX_RATE_ID`: the Stripe tax rate (10%, tax-inclusive) attached to the Checkout line item, so the invoice shows the consumption tax rate and amount
- `STRIPE_WEBHOOK_SECRET`: the signing secret of the webhook endpoint `/api/billing/webhook`

A missing secret fails the billing request that needs it and is logged. Tenants without a `tenant_billing` row are not affected by billing state.

When a subscription ends, its end date starts the 90-day tenant data retention period. A new Checkout or a paid invoice before deletion clears the end date, so the deletion clock does not continue from the earlier end. A duplicate paid Checkout is recorded for audit and is not cancelled automatically; the owner handles it manually.
