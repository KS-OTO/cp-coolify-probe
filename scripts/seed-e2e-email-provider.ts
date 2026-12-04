/**
 * 在 CI 的 E2E 服务启动前播种 Mailpit SMTP provider。
 *
 * `isEmailDeliveryReady()` 在 auth 实例构建时查询启用中的 better_auth SMTP；
 * 没有 provider 时会关闭邮箱验证注册。集成/E2E 必须先播种，再启动服务并注册 admin。
 *
 * 仅用于一次性 CI 数据库；本地请使用 `tests/shared/email-harness.ts`。
 */
import postgres from "postgres";

const DATABASE_URL = process.env.DATABASE_URL;
const KEY = Buffer.from(process.env.EMAIL_CREDENTIALS_KEY ?? "", "base64");
const HOST = process.env.E2E_SMTP_HOST ?? "127.0.0.1";
const PORT = Number(process.env.E2E_SMTP_PORT ?? "2525");
const RUN_ID = process.env.E2E_RUN_ID ?? `seed-${Date.now().toString(36)}`;
const PROVIDER_ID = `e2e-${RUN_ID}-mailpit`;

if (!DATABASE_URL) throw new Error("DATABASE_URL is required");
if (KEY.length !== 32) throw new Error("EMAIL_CREDENTIALS_KEY must decode to 32 bytes");

const SCENARIOS = [
  "email_verification",
  "password_reset",
  "change_email_confirmation",
  "delete_account_verification",
  "password_changed",
  "magic_link",
  "organization_invitation",
  "email_otp",
] as const;

function base64url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

async function encrypt(plaintext: string, context: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey("raw", KEY, "AES-GCM", false, ["encrypt"]);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(context) },
    key,
    new TextEncoder().encode(plaintext),
  );
  return `v2.${base64url(iv)}.${base64url(new Uint8Array(ciphertext))}`;
}

const passwordEncrypted = await encrypt("mailpit", `email-provider:${PROVIDER_ID}:password`);
const sql = postgres(DATABASE_URL);
try {
  await sql.begin(async (tx) => {
    await tx`update email_providers set enabled = false where enabled = true`;
    await tx`
      insert into email_providers
        (id, source_id, name, host, port, secure, username, password_encrypted,
         from_address, from_name, reply_to, enabled, created_at, updated_at)
      values
        (${PROVIDER_ID}, 'better_auth', ${`E2E Mailpit ${RUN_ID}`}, ${HOST}, ${PORT},
         false, 'e2e', ${passwordEncrypted}, 'e2e@mailpit.test', 'E2E Mailpit', null, true,
         now(), now())
      on conflict (id) do update set
        host = excluded.host, port = excluded.port, password_encrypted = excluded.password_encrypted,
        enabled = true, updated_at = now()
    `;
    // 网关路由是新的投递事实源：只写 enabled 不会再触发任何发送
    await tx`insert into email_gateways (id, timezone) values ('default', 'UTC') on conflict (id) do nothing`;
    await tx`delete from email_gateway_routes where gateway_id = 'default'`;
    await tx`
      insert into email_gateway_routes
        (id, gateway_id, provider_id, priority, daily_limit, max_retries, created_at, updated_at)
      values
        (${`${PROVIDER_ID}-route`}, 'default', ${PROVIDER_ID}, 1, 100000, 2, now(), now())
    `;
    for (const scenario of SCENARIOS) {
      await tx`
        update email_scenarios
        set enabled = true, updated_at = now()
        where scenario_key = ${scenario}
      `;
    }
  });
  console.log(`✅ E2E Mailpit provider ready: ${PROVIDER_ID}`);
} finally {
  await sql.end();
}
