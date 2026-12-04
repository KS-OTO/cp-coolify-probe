/**
 * 测试全局设置（在 bun test 启动前加载）
 *
 * - mock `server-only`（避免 Next.js 构建时依赖）
 * - 注册 happy-dom（用于 DOM 相关测试）
 */
import { mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

// 测试环境 env 兜底：CI workflow 会注入空字符串 env（如 DATABASE_URL=""），
// `??=` 拦不住空串（非 nullish）——必须用 falsy 判定（postgres 客户端惰性
// 连接，import 不会建立真实连接）
//
// ⚠️ Bun 在 NODE_ENV=test（bun test）下【不加载】.env.local——本地 e2e 直连
// DB 的助手（insertE2EUser 等）会落到无凭据兜底串并以 OS 用户认证失败
// （2026-09-19 实证 18 fail）。此处显式从 cwd 的 .env.local 提取 DATABASE_URL：
// 仅在 env 缺失时兜底读取，CI 注入值与空串行为不受影响（本地文件在 CI 不存在）
try {
  const localEnv = await Bun.file(`${import.meta.dir}/.env.local`).text();
  if (!process.env.DATABASE_URL) {
    const match = localEnv.match(/^DATABASE_URL=(.+)$/m);
    if (match?.[1]) process.env.DATABASE_URL = match[1].trim();
  }
  // BETTER_AUTH_SECRET 独立兜底：e2e 本地铸造的验证令牌（HS256）必须与 dev
  // server（读 .env.local）使用同一 secret，否则 verify-email 一律
  // INVALID_TOKEN（2026-09-19 实证 Flow 3b 三语全挂的根因之二）
  if (!process.env.BETTER_AUTH_SECRET) {
    const secretMatch = localEnv.match(/^BETTER_AUTH_SECRET=(.+)$/m);
    if (secretMatch?.[1]) process.env.BETTER_AUTH_SECRET = secretMatch[1].trim();
  }
} catch {
  // .env.local 不存在（CI/纯单测环境）→ 走下方占位兜底
}
if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = "postgres://localhost:5432/test";
}
if (!process.env.BETTER_AUTH_SECRET) {
  process.env.BETTER_AUTH_SECRET = "test-only fixture secret, not a real credential!!";
}
if (!process.env.EMAIL_CREDENTIALS_KEY) {
  process.env.EMAIL_CREDENTIALS_KEY = Buffer.alloc(32, 7).toString("base64");
}
if (!process.env.CURSOR_SECRET) {
  process.env.CURSOR_SECRET = "test-only cursor secret, not a real credential";
}

// Mock server-only（Next.js 构建时依赖，测试环境中需 mock）
mock.module("server-only", () => ({}));

// happy-dom 的 TransformStream 与原生 ReadableStream 不兼容（pipeThrough 抛
// "transform's 'readable' property must be a ReadableStream"），会让
// @orpc RequestLimit 等基于 Web Streams 的官方插件在测试中失效。
// 只恢复 TransformStream，其余 DOM 全局保持 happy-dom 实现。
const nativeTransformStream = globalThis.TransformStream;
await GlobalRegistrator.register({
  url: "http://localhost:3000",
  width: 1920,
  height: 1080,
});
globalThis.TransformStream = nativeTransformStream;

console.log("✅ Test setup: happy-dom registered");
