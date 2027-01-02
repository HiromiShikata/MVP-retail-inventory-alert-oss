# retail-inventory-alert-prototype
Prototype: in-stock alert, ordering and stockout screens (React, TypeScript, MUI, Cloudflare)

## Login

The application uses ID and password login. Users are stored in the D1 `users` table and sessions in `sessions`; passwords are salted PBKDF2-SHA256 hashes and sessions use secure HttpOnly cookies.

Deployment fails when no active user exists.

Add or reset a user with `USER_PASSWORD=... node scripts/user-upsert.ts --user-id <id> --display-name <name> --remote --tenant <tenant-id>`. `--remote` requires `--tenant`. Passwords must not be placed on the command line. To generate one, use `--generate-password-file <path>` instead. Add `--local` for the local D1 database.

## Tenant single sign-on

Tenant Owners configure an issuer, client ID and client secret for OIDC single sign-on. Store the `SSO_SECRET_ENCRYPTION_KEY` secret as base64-encoded 32 random bytes with `wrangler secret put`. Register `{origin}/api/sso/callback` as the identity provider redirect URI.

The endpoints are `GET`, `PUT` and `DELETE /api/tenant-sso` with `x-tenant-id`, `POST /api/sso/start`, `GET /api/sso/callback`, and `GET /api/sso/status`. They exist only when `SAAS_ENABLED` is `"true"`.

For local development only, `SSO_LOOPBACK_ISSUER_ALLOWED_FOR_LOCAL_DEVELOPMENT` permits loopback issuers.

When two-factor authentication is required after SSO, the challenge is returned in the URL fragment `#ssoTwoFactor=...`; Microsoft Entra ID tokens without `email_verified` are accepted only for a single-directory issuer.
