import { chmodSync, existsSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { webcrypto } from "node:crypto";

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const escapeSql = (value: string): string => `'${value.replaceAll("'", "''")}'`;
export const buildUserUpsertSql = (userId: string, displayName: string, passwordHash: string, roleId = "field-staff", tenantId: string|null = "T-SAMPLE", orgUnitIds: string[] = []): string => { const tenantValue = tenantId === null ? "NULL" : escapeSql(tenantId); const statements = [`INSERT INTO users (id, display_name, password_hash, role_id, tenant_id) VALUES (${escapeSql(userId)}, ${escapeSql(displayName)}, ${escapeSql(passwordHash)}, ${escapeSql(roleId)}, ${tenantValue}) ON CONFLICT(id) DO UPDATE SET password_hash=${escapeSql(passwordHash)}, display_name=${escapeSql(displayName)}, role_id=${escapeSql(roleId)}, tenant_id=${tenantValue}, disabled_at=NULL`]; if (orgUnitIds.length) { statements.push(`DELETE FROM user_org_units WHERE user_id=${escapeSql(userId)}`); statements.push(...orgUnitIds.map(orgUnitId => `INSERT INTO user_org_units (user_id, org_unit_id) VALUES (${escapeSql(userId)}, ${escapeSql(orgUnitId)})`)); } return statements.join(";") + ";"; };
export const generatePassword = (length: number): string => { const characters: string[] = []; while (characters.length < length) { const bytes = webcrypto.getRandomValues(new Uint8Array(length - characters.length)); for (const byte of bytes) if (byte < 248) characters.push(alphabet[byte % alphabet.length]); } return characters.join(""); };
const base64Encode = (value: Uint8Array): string => btoa(String.fromCharCode(...value));
const hashPassword = async (password: string): Promise<string> => { const salt = webcrypto.getRandomValues(new Uint8Array(16)); const key = await webcrypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]); const bits = new Uint8Array(await webcrypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" }, key, 256)); return `pbkdf2-sha256$100000$${base64Encode(salt)}$${base64Encode(bits)}`; };
const argument = (name: string): string | undefined => { const index = process.argv.indexOf(name); return index >= 0 ? process.argv[index + 1] : undefined; };
const repeatedArgument = (name: string): string[] => process.argv.flatMap((value, index) => value === name && process.argv[index + 1] ? [process.argv[index + 1]] : []);
export const resolveTenantId = (argv: readonly string[], mode: string | undefined): string | null => {
  const index = argv.indexOf("--tenant");
  if (index < 0 || argv[index + 1] === undefined) {
    if (mode === "--remote") throw new Error("--remote requires --tenant <tenant-id>");
    return index < 0 ? "T-SAMPLE" : null;
  }
  return argv[index + 1];
};
const main = async () => { const userId = argument("--user-id"); const displayName = argument("--display-name"); const mode = process.argv.includes("--remote") ? "--remote" : process.argv.includes("--local") ? "--local" : undefined; const passwordFile = argument("--generate-password-file"); const roleId = argument("--role") ?? "field-staff"; const tenantId = resolveTenantId(process.argv, mode); const orgUnitIds = repeatedArgument("--org-unit"); if (!userId || displayName === undefined || !mode || (passwordFile && process.env.USER_PASSWORD)) throw new Error("Usage requires --user-id, --display-name, --remote or --local, and USER_PASSWORD or --generate-password-file"); const password = passwordFile ? generatePassword(32) : process.env.USER_PASSWORD; if (!password) throw new Error("USER_PASSWORD is required"); if (passwordFile) { writeFileSync(passwordFile, `${password}\n`, { mode: 0o600 }); chmodSync(passwordFile, 0o600); } const sql = buildUserUpsertSql(userId, displayName, await hashPassword(password), roleId, tenantId, orgUnitIds); const config = existsSync("wrangler.generated.jsonc") ? "wrangler.generated.jsonc" : "wrangler.jsonc"; execFileSync("npx", ["wrangler", "d1", "execute", "DB", "--command", sql, mode, "--config", resolve(config)], { stdio: "inherit" }); };
if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) void main();
