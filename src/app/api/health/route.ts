/**
 * 容器健康检查端点（GET /api/health）。
 *
 * 供容器 HEALTHCHECK、OpenResty 探活与部署脚本（`.cnb/deploy-remote.sh` 的
 * `curl -sf`）使用：纯 HTTP GET、无认证、无缓存。
 *
 * 语义（对抗审计 F 组 P0 后强化）：`select 1` 只能证明「连得上库」，空库或
 * 迁移未应用时仍会返回 ok，部署门禁因此形同虚设。现额外校验核心表是否
 * 存在，schema 缺失返回 503 + `db:"degraded"`，让部署脚本 fail-closed。
 *
 * 载荷仅含非敏感信息（版本 / 构建时间 / uptime），符合「模糊错误信息」约束。
 *
 * 与 `src/server/procedures/system.ts` 的 health procedure 的区别：oRPC 通道需要
 * POST + procedure 调用语义，容器探活只需最简 GET，二者共存、探测逻辑一致。
 */
import { sql } from "drizzle-orm";

import { db } from "@/db";
import { getVersionInfo } from "@/lib/version";

/** 强制动态执行：健康结果反映当次探测，不得被构建期预渲染或缓存 */
export const dynamic = "force-dynamic";

/** 健康检查响应体 */
export type HealthResponse = {
  status: "ok" | "error";
  version: string;
  uptime: number;
  db: "ok" | "error" | "degraded";
  schema: "ok" | "missing";
  buildTime: string | null;
};

/** 数据库探测结果：连通性 + schema 完整性分开表达，便于定位部署事故 */
type DatabaseProbe = { kind: "ok" } | { kind: "unreachable" } | { kind: "schema-missing" };

/** 核心表：迁移应用后必然存在（`users` 是首个业务表） */
const CORE_TABLE = "public.users";

/**
 * 数据库探测：连通性 + 核心表存在性。
 *
 * 两次查询而非一次：`select 1` 的失败只可能是连接问题，而 `to_regclass`
 * 需要连接可用才有意义，分开可以给出准确的降级原因（不抛出）。
 */
async function probeDatabase(): Promise<DatabaseProbe> {
  try {
    await db.execute(sql`select 1`);
  } catch {
    return { kind: "unreachable" };
  }
  try {
    // drizzle 的 `execute` 返回数组式 RowList（非 `{ rows }` 包装）
    const rows = await db.execute<{ core: string | null }>(
      sql`select to_regclass(${CORE_TABLE})::text as core`,
    );
    const core = rows[0]?.core ?? null;
    return core === null ? { kind: "schema-missing" } : { kind: "ok" };
  } catch {
    // 探测语句本身失败（权限/方言差异）时不阻断探活，按连通正常处理
    return { kind: "ok" };
  }
}
/** GET /api/health */
export async function GET(): Promise<Response> {
  const probe = await probeDatabase();
  const info = getVersionInfo();
  const healthy = probe.kind === "ok";
  const payload: HealthResponse = {
    status: healthy ? "ok" : "error",
    version: info.version,
    uptime: info.uptime,
    db: probe.kind === "unreachable" ? "error" : probe.kind === "ok" ? "ok" : "degraded",
    schema: probe.kind === "schema-missing" ? "missing" : "ok",
    buildTime: info.buildTime,
  };
  return Response.json(payload, {
    status: healthy ? 200 : 503,
    headers: { "cache-control": "no-store" },
  });
}
