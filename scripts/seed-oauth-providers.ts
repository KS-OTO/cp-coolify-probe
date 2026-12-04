/**
 * 初始化 Casdoor OAuth 提供方（写入 oauth_providers 表）
 *
 * 用法：
 *   bun run scripts/seed-oauth-providers.ts
 *
 * 前置条件：
 *   - .env.local 中配置了 DATABASE_URL 与 BETTER_AUTH_SECRET
 *
 * 说明：
 * - clientSecret 使用 AES-256-GCM 加密存储，加密参数与
 *   `src/data/oauth-providers.ts`（deriveKey/encrypt）完全一致，
 *   保证 better-auth 初始化时能正常解密
 * - 幂等：providerId=casdoor 已存在则跳过（不覆盖）
 * - 显式写入 scopes 数组（避免表默认值 `["{openid,profile,email}"]`
 *   单元素序列化缺陷，见第 1 轮审计报告_数据模型.md P1-12）
 */
import postgres from "postgres";

import { asRecord } from "@/lib/json";
/**
 * 环境变量缺失即终止脚本。
 *
 * 返回 never 并配合 `??` 使用，使变量类型在两种类型检查器（tsc 与 next build
 * 内置检查）下都能收窄为 string——不依赖 process.exit 的返回类型标注。
 */
function failEnv(name: string): never {
  console.error(`❌ ${name} 未设置，请检查 .env.local`);
  process.exit(1);
}

const DATABASE_URL = process.env.DATABASE_URL ?? failEnv("DATABASE_URL / BETTER_AUTH_SECRET");
const BETTER_AUTH_SECRET =
  process.env.BETTER_AUTH_SECRET ?? failEnv("DATABASE_URL / BETTER_AUTH_SECRET");

// Casdoor 凭据：一律从环境变量读取（密钥禁止入库；见 .env.example）
// 注：CLIENT_ID / ENDPOINT 为公开标识符，保留默认值便于测试环境快速使用
const CASDOOR_ENDPOINT = process.env.CASDOOR_ENDPOINT ?? "https://casdoor.18bit.cn";
const CASDOOR_CLIENT_ID = process.env.CASDOOR_CLIENT_ID ?? "712caed9d9597cf89d37";
const CASDOOR_CLIENT_SECRET = process.env.CASDOOR_CLIENT_SECRET ?? failEnv("CASDOOR_CLIENT_SECRET");

// ─── 加密（与 src/data/oauth-providers.ts 同参数） ────────────────

/** 从 BETTER_AUTH_SECRET 派生 AES-256 密钥（PBKDF2） */
async function deriveKey(): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(BETTER_AUTH_SECRET),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: encoder.encode("open-template-oauth-salt"),
      iterations: 100_000,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** AES-GCM 加密 → `base64(iv):base64(ct)` */
async function encrypt(plaintext: string): Promise<string> {
  const key = await deriveKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plaintext),
  );
  return `${Buffer.from(iv).toString("base64")}:${Buffer.from(encrypted).toString("base64")}`;
}

/** AES-GCM 解密（验证用） */
async function decrypt(encrypted: string): Promise<string> {
  const key = await deriveKey();
  const [ivB64, ctB64] = encrypted.split(":");
  if (!ivB64 || !ctB64) throw new Error("Invalid encrypted format");
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: Buffer.from(ivB64, "base64") },
    key,
    Buffer.from(ctB64, "base64"),
  );
  return new TextDecoder().decode(decrypted);
}

// ─── 主流程 ───────────────────────────────────────────────────────

async function main() {
  console.log("\n🔐 初始化 Casdoor OAuth 提供方...\n");

  const sql = postgres(DATABASE_URL, { prepare: false });
  try {
    // 幂等检查
    const existing = await sql`
      SELECT id, provider_id, enabled FROM oauth_providers WHERE provider_id = 'casdoor'
    `;
    if (existing.length > 0) {
      const first = asRecord<{ id: string; enabled: boolean }>(existing[0]);
      console.log(
        `ℹ️  providerId=casdoor 已存在（id=${first.id}, enabled=${first.enabled}），跳过插入`,
      );
      return;
    }

    const clientSecret = CASDOOR_CLIENT_SECRET;
    const encryptedSecret = await encrypt(clientSecret);

    // 解密自检：确保加密格式可被 DAL 解密（格式错误将导致 better-auth 启动失败）
    const decrypted = await decrypt(encryptedSecret);
    if (decrypted !== clientSecret) {
      throw new Error("加密/解密自检失败");
    }

    const inserted = await sql`
      INSERT INTO oauth_providers (
        id, provider_id, name, type, client_id, client_secret,
        discovery_url, scopes, pkce, enabled, icon, sort_order,
        supports_roles, role_claim, created_at, updated_at
      ) VALUES (
        ${crypto.randomUUID().replace(/-/g, "").slice(0, 21)},
        'casdoor',
        'Casdoor',
        'oidc',
        ${CASDOOR_CLIENT_ID},
        ${encryptedSecret},
        ${`${CASDOOR_ENDPOINT}/.well-known/openid-configuration`},
        ${["openid", "profile", "email"]},
        true,
        true,
        'globe',
        0,
        true,
        -- OCR-M1：全新环境显式声明角色来源（实证 Casdoor userinfo.roles 为空、
        -- type 可用）；迁移 M6 回填仅覆盖存量行，seed 需自带保证
        'type',
        now(),
        now()
      )
      RETURNING id, provider_id, name, type, enabled, sort_order
    `;

    console.log(`✅ Casdoor 提供方已写入: ${JSON.stringify(inserted[0])}`);
    console.log(`   发现URL: ${CASDOOR_ENDPOINT}/.well-known/openid-configuration`);
    console.log(`   scopes: openid, profile, email | pkce: true | enabled: true`);
    console.log(`   clientSecret 已加密存储（格式校验通过）`);
    console.log(
      `\n⚠️  生效说明：better-auth 实例为启动时快照，需重启应用进程后登录页按钮与 OAuth 流程生效\n`,
    );
  } catch (err) {
    console.error("❌ 写入失败:", err);
    process.exitCode = 1;
  } finally {
    await sql.end();
  }
}

void main();
