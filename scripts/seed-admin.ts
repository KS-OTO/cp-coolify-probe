/**
 * 初始化 Admin 账户（Email + Password）
 *
 * 用法：
 *   bun run scripts/seed-admin.ts
 *
 * 前置条件：
 *   - 开发服务器运行中（localhost:3000）
 *   - .env.local 中配置了 DATABASE_URL
 *
 * 此脚本通过 better-auth API 注册 admin 用户，并通过 pg 直连 SQL 将其角色提升为 admin。
 *
 * @remarks
 * - 默认凭据见脚本末尾常量；也支持 ADMIN_EMAIL / ADMIN_PASSWORD 环境变量覆盖
 * - 服务地址经 E2E_BASE_URL 注入（issue #78：本地多端口 / CI 与生产编排复用），
 *   未配置时回退 `http://localhost:3000`
 * - 若用户已存在则跳过（不抛出错误）
 */
import postgres from "postgres";

// `||` 而非 `??`：CI 顶层 env 会把未配置的 secret 透传为空字符串，需回落到 fixture 默认值
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "admin@local.dev";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "Admin12345!";
// E2E_BASE_URL 优先（本地多端口 / CI 注入），回退 3000 默认端口（issue #78）
const BASE_URL = process.env.E2E_BASE_URL || "http://localhost:3000";
const DATABASE_URL = process.env.DATABASE_URL;

if (!DATABASE_URL) {
  console.error("❌ DATABASE_URL 未设置，请检查 .env.local");
  process.exit(1);
}

async function main() {
  console.log(`\n🔐 初始化 Admin 账户...\n`);

  // Step 1: 通过 better-auth API 注册
  const signUpRes = await fetch(`${BASE_URL}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
      name: "Admin",
    }),
  });

  if (signUpRes.status === 200 || signUpRes.status === 302 || signUpRes.status === 303) {
    console.log(`✅ 用户 ${ADMIN_EMAIL} 注册成功`);
  } else {
    const body = await signUpRes.text();
    if (body.includes("already exists") || body.includes("已存在")) {
      console.log(`ℹ️  用户 ${ADMIN_EMAIL} 已存在，跳过注册`);
    } else {
      console.warn(`⚠️  注册返回 ${signUpRes.status}: ${body.slice(0, 200)}`);
    }
  }

  if (!DATABASE_URL) {
    console.error("DATABASE_URL is not set");
    process.exit(1);
  }
  const sql = postgres(DATABASE_URL);
  try {
    const result = await sql`
      UPDATE users SET role = 'admin', email_verified = true WHERE email = ${ADMIN_EMAIL}
      RETURNING id, email, role
    `;
    if (result.length > 0) {
      console.log(`✅ 角色已提升为 admin: ${JSON.stringify(result[0])}\n`);
    } else {
      console.warn(`⚠️  未找到用户 ${ADMIN_EMAIL}\n`);
    }
  } catch (err) {
    console.error("❌ SQL 操作失败:", err);
  } finally {
    await sql.end();
  }

  console.log(`--------------------------------------------------`);
  console.log(`  Admin 登录凭据（妥善保管）`);
  console.log(`--------------------------------------------------`);
  console.log(`  邮箱:    ${ADMIN_EMAIL}`);
  console.log(`  密码:    ${ADMIN_PASSWORD}`);
  console.log(`  登录页:  ${BASE_URL}/zh-CN/auth/login`);
  console.log(`  管理页:  ${BASE_URL}/zh-CN/admin`);
  console.log(`--------------------------------------------------\n`);
}

void main();
