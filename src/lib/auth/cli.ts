import { randomBytes } from "node:crypto";

import { betterAuth } from "better-auth";

import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { drizzle } from "drizzle-orm/postgres-js";
/**
 * Better Auth 官方 CLI 的 schema 入口（仅供 `bunx @better-auth/cli@latest <cmd>` 加载，
 * 运行时实例在 ./index.ts——本模块【不得】被应用代码 import）。
 *
 * 用途（00-summary §6.6 DoD；命令为 2026-10-30 本地实测可用——注意
 * npm `@better-auth/cli` 已废弃停留在 1.4.x，官方 CLI 现发布为 `auth` 包）：
 *   bun x auth@latest generate --adapter drizzle --dialect postgresql \
 *     --config src/lib/auth/cli.ts --output schema.generated.ts        # 无需数据库连接
 *   bun x auth@latest check schema --config src/lib/auth/cli.ts        # 实测 "Schema check passed"
 *
 * 与运行时 options 的 schema 相关子集保持同源：
 * - `user.additionalFields` = buildAdditionalFields()（本仓 W6 所有权）
 * - `plugins` = buildAuthPlugins()（W1 plugins.ts 单一来源；OAuth 提供方与 emailOutbox
 *   不改变任何表结构，CLI 侧以空数组/缺省传入）
 * - `database` = drizzleAdapter + 模型→表映射（与 config.ts authAdapterSchema 同构；
 *   漂移由 scripts/auth-schema-check.ts 在 CI 兜底）
 *
 * env 最小 fallback：CLI 可能在没有 .env.local 的机器上运行。secret/url 用占位值
 * （generate/check 不落任何数据）；DATABASE_URL 占位串仅满足构造——postgres-js
 * 构造不连接，drizzle 的 generate/check 路径不触库。真实运行实例必须设 env（index.ts 抛错守护）。
 */
import postgres from "postgres";

import * as schema from "@/db/schema";
import { authAdapterSchema } from "@/lib/auth/adapter-schema";
import { buildAdditionalFields } from "@/lib/auth/additional-fields";
import { buildAuthPlugins } from "@/lib/auth/plugins";

/** CLI 专用占位连接串（postgres-js 惰性连接，schema 生成不执行 SQL） */
const cliDatabaseUrl =
  process.env.DATABASE_URL ?? "postgres://127.0.0.1:5432/better_auth_schema_cli";
/** ≥32 字符占位 secret（better-auth 构造校验；CLI 不产生凭据数据） */
const cliSecret = process.env.BETTER_AUTH_SECRET ?? randomBytes(32).toString("hex");
const cliUrl = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";

/**
 * better-auth 模型 → drizzle 表映射（与 src/lib/auth/config.ts `authAdapterSchema` 同构）。
 * `apikey` 必须小写键（better-auth 对模型名做小写归一）。
 */
export const cliAdapterSchema = authAdapterSchema;

/** CLI 专用惰性 drizzle 客户端（schema 生成/校验不执行 SQL；不影响运行时连接池） */
const cliDb = drizzle(postgres(cliDatabaseUrl, { max: 1 }), { schema });

/** CLI 加载的 better-auth options（schema 相关子集，测试可直接断言） */
export const cliAuthOptions = {
  secret: cliSecret,
  baseURL: cliUrl,
  database: drizzleAdapter(cliDb, {
    provider: "pg",
    schema: cliAdapterSchema,
    transaction: false,
  }),
  user: {
    additionalFields: buildAdditionalFields(),
  },
  plugins: buildAuthPlugins({ oauthProviders: [], url: cliUrl }),
} as const;

/** 官方 CLI default export（betterAuth 实例；同步构造） */
export default betterAuth(cliAuthOptions);
