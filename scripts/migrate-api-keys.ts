/**
 * legacy `api_keys` → better-auth api-key 插件表 `apikey` 一次性迁移（A-15/A-26）。
 *
 * 背景：项目曾有两套 API Key 事实源——自建 `api_keys`（`otb_live_` 前缀、SHA-256 **hex**
 * 摘要）与 api-key 插件表 `apikey`（插件随机串、SHA-256 **base64url** 摘要）。§6.4 裁决
 * 收敛为「插件为唯一事实源 + 一次性数据迁移 + Bearer 走统一解析器」。
 *
 * 用法：
 *   bun --env-file=.env.local run scripts/migrate-api-keys.ts                       # dry-run（默认，只报告）
 *   bun --env-file=.env.local run scripts/migrate-api-keys.ts --apply               # 写入
 *   bun --env-file=.env.local run scripts/migrate-api-keys.ts --apply --include-revoked
 *
 * 规则：
 * - **不改明文**：`key_hash`（hex）与插件摘要是同一段 SHA-256 字节，只是编码不同，
 *   故 `hex → base64url`（无填充）重编码后，**外部仍在使用的旧明文 Key 依然可验证**
 *   （00-summary §6.4 黑盒验收项）；
 * - **幂等**：按 `apikey.key`（重编码摘要）查重，已存在即跳过，重复执行安全；
 * - 默认只迁 `status='active'`；`--include-revoked` 连历史吊销行一起迁（`enabled=false`），
 *   便于双读窗口内管理台只看一张表；
 * - `config_id='default'`、`reference_id=user_id`，`metadata` 记
 *   `{"createdBy":<userId>,"migratedFrom":"api_keys","legacyId":<旧行 ID>}`；
 * - `permissions` 迁移为 **NULL**（=未声明子集）：迁移前后语义一致，不在数据搬迁中
 *   悄悄收紧既有集成；A-15 的最小权限子集只对**新签发** Key 生效
 *   （`permissions.defaultPermissions`），需收窄的历史 Key 由持有者改签；
 * - per-Key 限流按插件档位落库（100 req/min，与 `KEY_RATE_LIMIT` 同口径）；
 * - **不删除 `api_keys` 行**：验证侧保留只读双读窗口（A-26，见
 *   `src/lib/auth/api-key-server-plugin.ts` 的 `resolveLegacyFallback` 移除条件）；
 *   旧表下线由 schema 流（W6）在窗口结束后处理。
 *
 * @remarks 与 `scripts/backfill-org-members.ts` 同构：纯函数可单测，CLI 入口仅在直接
 * 执行时触发；数据访问在本文件内用 `postgres` 直连（不引 `@/data/**`，避免
 * `server-only` 链在脚本上下文抛错）。
 */
import postgres from "postgres";

import { dbRows } from "@/db/rows";

/** 迁移 CLI 参数 */
export interface MigrateArgs {
  /** 是否真正写入（缺省 false=dry-run） */
  apply: boolean;
  /** 是否连已吊销行一起迁（缺省只迁 active） */
  includeRevoked: boolean;
}

/** 单条 legacy Key 行（仅迁移所需列） */
export interface LegacyApiKeyRow {
  id: string;
  user_id: string;
  name: string;
  prefix: string;
  key_hash: string;
  last_used_at: Date | null;
  expires_at: Date | null;
  status: "active" | "revoked";
  created_at: Date;
  revoked_at: Date | null;
}

/** 待写入的插件表行（列名对齐 `src/db/schema/api-key.ts`） */
export interface PluginApiKeyRow {
  id: string;
  config_id: string;
  name: string | null;
  start: string | null;
  prefix: string | null;
  reference_id: string;
  key: string;
  enabled: boolean;
  rate_limit_enabled: boolean;
  rate_limit_time_window: number | null;
  rate_limit_max: number | null;
  request_count: number;
  remaining: number | null;
  refill_amount: number | null;
  refill_interval: number | null;
  last_refill_at: Date | null;
  last_request: Date | null;
  expires_at: Date | null;
  created_at: Date;
  updated_at: Date;
  permissions: string | null;
  metadata: string;
}

/** 迁移计划与计数 */
export interface MigrationPlan {
  /** 写入行（dry-run 也生成，仅不落库） */
  inserts: PluginApiKeyRow[];
  /** 已存在同摘要、跳过（幂等） */
  skippedExisting: number;
  /** 因 status=revoked 且未开 --include-revoked 而跳过 */
  skippedRevoked: number;
  /** 摘要非法（非 64 位 hex）而跳过——绝不静默写入坏数据 */
  skippedInvalidHash: string[];
}

/** 迁移结果（计划 + 是否已落库） */
export interface MigrationResult extends MigrationPlan {
  /** 扫描到的 legacy 行数 */
  scanned: number;
  /** 是否真正写入 */
  applied: boolean;
  /** 本次被吊销的 legacy 源行数（含历史已迁移行） */
  reconciledLegacy?: number;
}

/** 插件配置 ID（用户级；与 `buildApiKeyServerPlugin()` 一致） */
const PLUGIN_CONFIG_ID = "default";

/** per-Key 限流档位（与 src/lib/auth/api-key-server-plugin.ts 的 KEY_RATE_LIMIT 同口径） */
const RATE_LIMIT_TIME_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 100;

/**
 * 解析 CLI 参数。
 *
 * @param argv - `process.argv.slice(2)`
 * @returns 迁移参数
 */
export function parseArgs(argv: readonly string[]): MigrateArgs {
  return { apply: argv.includes("--apply"), includeRevoked: argv.includes("--include-revoked") };
}

/**
 * SHA-256 摘要 hex → base64url（无填充）重编码。
 *
 * 官方 `defaultKeyHasher` = `base64Url.encode(sha256(明文))`；legacy 存的是同一段字节的
 * hex。因此本函数让迁移后的行能被明文命中——迁移不需要明文。
 * @param hex - 64 位十六进制摘要
 * @returns base64url 摘要；输入非 64 位 hex 时返回 null
 */
export function base64UrlEncode(hex: string): string | null {
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) return null;
  return Buffer.from(hex, "hex").toString("base64url");
}

/**
 * 由 legacy 行构造插件表行。
 *
 * @param row - legacy `api_keys` 行
 * @param key - 重编码后的摘要（{@linkcode base64UrlEncode} 产出）
 * @param now - 写入时间（`updated_at` 兜底，测试注入确定性时钟）
 * @returns 待插入的 `apikey` 行
 */
export function buildPluginKeyRow(row: LegacyApiKeyRow, key: string, now: Date): PluginApiKeyRow {
  return {
    // 沿用旧行 ID：迁移可追溯，且与 legacy 行一一对应
    id: row.id,
    config_id: PLUGIN_CONFIG_ID,
    name: row.name,
    // start 仅用于 UI 展示（legacy prefix 即明文前 13 字符，含 "otb_live_"）
    start: row.prefix,
    // prefix 列语义是「Key 配置前缀」，legacy 无可信配置值 → 留空，展示走 start
    prefix: null,
    reference_id: row.user_id,
    key,
    enabled: row.status === "active",
    rate_limit_enabled: true,
    rate_limit_time_window: RATE_LIMIT_TIME_WINDOW_MS,
    rate_limit_max: RATE_LIMIT_MAX_REQUESTS,
    request_count: 0,
    remaining: null,
    refill_amount: null,
    refill_interval: null,
    last_refill_at: null,
    last_request: row.last_used_at,
    expires_at: row.expires_at,
    created_at: row.created_at,
    updated_at: row.revoked_at ?? now,
    // 迁移期保持既有语义：不声明子集（详见文件头规则）
    permissions: null,
    metadata: JSON.stringify({
      createdBy: row.user_id,
      migratedFrom: "api_keys",
      legacyId: row.id,
    }),
  };
}

/**
 * 生成迁移计划（纯函数，幂等判定在内存完成）。
 *
 * @param rows - legacy 行
 * @param existingKeys - 已存在的 `apikey.key` 摘要集合
 * @param options - 迁移开关
 * @param now - 写入时间
 * @returns 计划与计数
 */
export function planMigration(
  rows: readonly LegacyApiKeyRow[],
  existingKeys: ReadonlySet<string>,
  options: { includeRevoked: boolean },
  now: Date,
): MigrationPlan {
  const inserts: PluginApiKeyRow[] = [];
  // 复制入参集合：本函数内还需记录「本批次已生成的摘要」，不得回写调用方
  const seenKeys = new Set(existingKeys);
  let skippedExisting = 0;
  let skippedRevoked = 0;
  const skippedInvalidHash: string[] = [];

  for (const row of rows) {
    if (row.status === "revoked" && !options.includeRevoked) {
      skippedRevoked += 1;
      continue;
    }
    const key = base64UrlEncode(row.key_hash);
    if (!key) {
      skippedInvalidHash.push(row.id);
      continue;
    }
    if (seenKeys.has(key)) {
      skippedExisting += 1;
      continue;
    }
    inserts.push(buildPluginKeyRow(row, key, now));
    // 同批次内同摘要（同明文重复入库的历史脏数据）也只写一次
    seenKeys.add(key);
  }
  return { inserts, skippedExisting, skippedRevoked, skippedInvalidHash };
}

/**
 * 执行迁移（读取 legacy 与插件表 → 计划 → 可选写入）。
 *
 * @param options - `apply`（缺省 false）/ `includeRevoked` / `url`
 * @returns 计划与计数
 */
export async function migrateLegacyApiKeys(options: {
  apply?: boolean;
  includeRevoked?: boolean;
  url?: string;
}): Promise<MigrationResult> {
  const url = options.url ?? process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL 未设置");
  const apply = options.apply === true;
  const sql = postgres(url, { max: 1, onnotice: () => undefined });
  try {
    const [rows, existing] = await Promise.all([
      sql`select id, user_id, name, prefix, key_hash, last_used_at, expires_at, status, created_at, revoked_at
            from api_keys order by created_at`,
      sql`select key from apikey where config_id = ${PLUGIN_CONFIG_ID}`,
    ]);
    const plan = planMigration(
      dbRows<LegacyApiKeyRow>(rows),
      new Set(existing.map((row) => String(row.key))),
      { includeRevoked: options.includeRevoked === true },
      new Date(),
    );
    if (apply) {
      // 单事务写入：要么全成，要么全不动（幂等重跑由摘要查重保证）
      await sql.begin(async (tx) => {
        for (const row of plan.inserts) {
          await tx`
            insert into apikey (id, config_id, name, start, prefix, reference_id, "key", enabled,
                                rate_limit_enabled, rate_limit_time_window, rate_limit_max,
                                request_count, remaining, refill_amount, refill_interval,
                                last_refill_at, last_request, expires_at, created_at, updated_at,
                                permissions, metadata)
            values (${row.id}, ${row.config_id}, ${row.name}, ${row.start}, ${row.prefix},
                    ${row.reference_id}, ${row.key}, ${row.enabled}, ${row.rate_limit_enabled},
                    ${row.rate_limit_time_window}, ${row.rate_limit_max}, ${row.request_count},
                    ${row.remaining}, ${row.refill_amount}, ${row.refill_interval},
                    ${row.last_refill_at}, ${row.last_request}, ${row.expires_at}, ${row.created_at},
                    ${row.updated_at}, ${row.permissions}, ${row.metadata}
            on conflict (id) do nothing`;
          // 迁移成功即吊销 legacy 源行：防止插件行被删除/禁用后经双读回退复活。
          await tx`
            update api_keys set status = 'revoked', revoked_at = now()
            where id = ${row.id} and status = 'active'
          `;
        }
      });
      // 幂等收口：即使本次无新插入，也吊销所有已被插件表接管的 legacy 源行。
      // 双读回退只应服务未迁移行；插件行被物理删除后不得从 legacy 复活。
      const [reconciled] = await sql`
        with revoked as (
          update api_keys set status = 'revoked', revoked_at = now()
          where status = 'active'
            and id in (select id from apikey)
          returning id
        )
        select count(*)::int as n from revoked
      `;
      return {
        ...plan,
        scanned: rows.length,
        applied: apply,
        reconciledLegacy: Number(reconciled?.n ?? 0),
      };
    }
    return { ...plan, scanned: rows.length, applied: apply, reconciledLegacy: 0 };
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/* CLI 入口：仅在直接执行脚本时运行（import 不触发） */
if (import.meta.main) {
  const { apply, includeRevoked } = parseArgs(process.argv.slice(2));
  try {
    const result = await migrateLegacyApiKeys({ apply, includeRevoked });
    console.log(
      `\n${apply ? "✅ 迁移完成" : "🔍 dry-run（加 --apply 写入）"}：扫描 ${result.scanned}；` +
        `待写/已写 ${result.inserts.length}；摘要已存在跳过 ${result.skippedExisting}；` +
        `吊销行跳过 ${result.skippedRevoked}；非法摘要跳过 ${result.skippedInvalidHash.length}；` +
        `legacy 源行收口 ${result.reconciledLegacy ?? 0}`,
    );
    if (result.skippedInvalidHash.length > 0) {
      console.error(`❌ 以下 legacy 行 key_hash 非 64 位 hex，需人工核查：`);
      for (const id of result.skippedInvalidHash) console.error(`   ${id}`);
      process.exitCode = 1;
    }
    if (!apply && result.inserts.length > 0) {
      console.log(`   下一步：bun --env-file=.env.local run scripts/migrate-api-keys.ts --apply`);
    }
  } catch (error) {
    console.error(`❌ 迁移失败：${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
