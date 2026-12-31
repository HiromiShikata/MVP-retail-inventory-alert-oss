# retail-inventory-alert-prototype
Prototype: in-stock alert, ordering and stockout screens (React, TypeScript, MUI, Cloudflare)

## Login

The application uses ID and password login. Users are stored in the D1 `users` table and sessions in `sessions`; passwords are salted PBKDF2-SHA256 hashes and sessions use secure HttpOnly cookies.

Deployment fails when no active user exists.

Add or reset a user with `USER_PASSWORD=... node scripts/user-upsert.ts --user-id <id> --display-name <name> --remote --tenant <tenant-id>`. `--remote` requires `--tenant`. Passwords must not be placed on the command line. To generate one, use `--generate-password-file <path>` instead. Add `--local` for the local D1 database.
