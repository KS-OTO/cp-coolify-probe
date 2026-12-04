/**
 * 零成员存量组织回填 owner member（A-02 / 主代理裁决 §9.1-2，2026-10-30）。
 *
 * 背景：管理端旧 DAL 直写 `organization` 表不建 member（组织建出即空壳，用户无法进入/
 * 被邀请/管理）。新代码改走 `auth.api.createOrganization`（W5）自动 owner；本脚本
 * 负责**存量**零成员组织的一次性回填。
 *
 * 用法：
 *   bun --env-file=.env.local run scripts/backfill-org-members.ts                       # dry-run（默认）
 *   bun --env-file=.env.local run scripts/backfill-org-members.ts --apply               # 写入
 *   bun --env-file=.env.local run scripts/backfill-org-members.ts --apply --admin-user-id <userId>
 *
 * 规则（幂等，重复执行安全）：
 * - 目标：`member` 表计数为 0 的组织；已有任意成员的组织跳过（skippedAlreadyOwned）
 * - owner 归属：`--admin-user-id` 显式指定；缺省取平台 admin——`users.role='admin'`
 *   且 `email_verified=true` 中 `created_at` 最早的一名（Main 2026-10-30 批准口径；
 *   旧 organizations 表无 owner/member 列，不存在历史归属可取）
 * - 无法解析 owner 时**不写任何行**，受影响组织 ID 进 `missingAdmin` 返回集
 * - id 生成用官方 `generateId`（与 adapter 产出同字母表）；role='owner'
 * - 并发安全：ON CONFLICT (organization_id,user_id) DO NOTHING（member 唯一索引）
 *
 * @remarks 一次性数据修复脚本；执行窗口建议紧邻 W5「建组织改走官方 API」上线后，
 * 避免回填期间新空壳组织产生（W5 新路径不会再产生空壳）。
 */
import { generateId } from "better-auth";

import postgres from "postgres";

/** 回填选项 */
export interface BackfillOptions {
  /** 显式指定 owner（平台 admin userId）；缺省自动解析最早验证过的 admin */
  adminUserId?: string;
  /** true（默认）只报告不写入；false 才写 */
  dryRun?: boolean;
  /** 数据库连接串（缺省读 DATABASE_URL） */
  url?: string;
}

/** 回填结果计数 */
export interface BackfillResult {
  /** 零成员组织数（本次候选） */
  scanned: number;
  /** 实际写入的 owner member 数（dry-run 恒 0） */
  created: number;
  /** 已有成员、跳过的组织数 */
  skippedAlreadyOwned: number;
  /** 因解析不到 admin owner 而未处理的组织 ID */
  missingAdmin: string[];
}

/** CLI 参数（纯函数，可单测） */
export function parseArgs(argv: readonly string[]): { apply: boolean; adminUserId?: string } {
  const apply = argv.includes("--apply");
  const idx = argv.indexOf("--admin-user-id");
  const adminUserId = idx >= 0 ? argv[idx + 1] : undefined;
  if (idx >= 0 && (!adminUserId || adminUserId.startsWith("--"))) {
    throw new Error("--admin-user-id 需要紧跟一个非选项值");
  }
  return { apply, ...(adminUserId ? { adminUserId } : {}) };
}

/**
 * 纯函数：从组织全集中筛出零成员组织（保持传入顺序）。
 *
 * @param orgIds - 组织 ID（按 created_at 排序）
 * @param orgIdsWithMembers - 已有成员的组织 ID 集合
 * @returns 需要回填的组织 ID
 */
export function selectZeroMemberOrgs(
  orgIds: readonly string[],
  orgIdsWithMembers: ReadonlySet<string>,
): string[] {
  return orgIds.filter((id) => !orgIdsWithMembers.has(id));
}

/**
 * 纯函数：候选组织 + owner 解析 → 插入计划（dry-run 与写入共用同一计划日志）。
 *
 * @param pendingOrgIds - 零成员组织 ID
 * @param ownerUserId - 解析到的 admin owner（undefined = 解析失败）
 * @returns 计划：missingAdmin（owner 缺失时全部候选）或逐组织 insert 行
 */
export function buildOwnerPlan(
  pendingOrgIds: readonly string[],
  ownerUserId: string | undefined,
): {
  missingAdmin: string[];
  inserts: Array<{ id: string; organizationId: string; userId: string; role: "owner" }>;
} {
  if (!ownerUserId) {
    return { missingAdmin: [...pendingOrgIds], inserts: [] };
  }
  return {
    missingAdmin: [],
    inserts: pendingOrgIds.map((organizationId) => ({
      id: generateId(),
      organizationId,
      userId: ownerUserId,
      role: "owner" as const,
    })),
  };
}

/**
 * 执行回填（可被运维入口 import；当前调用方为本脚本 CLI）。
 *
 * @param opts - 回填选项
 * @returns 计数结果
 */
export async function backfillOrganizationMembers(
  opts: BackfillOptions = {},
): Promise<BackfillResult> {
  const dryRun = opts.dryRun ?? true;
  const url = opts.url ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL 未设置（或经 opts.url 传入）");
  }

  const sql = postgres(url, { max: 1, onnotice: () => undefined });
  try {
    const orgs = await sql<{ id: string }[]>`
      SELECT id FROM organization ORDER BY created_at, id
    `;
    const owned = await sql<{ organization_id: string }[]>`
      SELECT DISTINCT organization_id FROM member
    `;
    const pending = selectZeroMemberOrgs(
      orgs.map((row) => row.id),
      new Set(owned.map((row) => row.organization_id)),
    );
    const result: BackfillResult = {
      scanned: pending.length,
      created: 0,
      skippedAlreadyOwned: orgs.length - pending.length,
      missingAdmin: [],
    };
    if (pending.length === 0) {
      return result;
    }

    let ownerId = opts.adminUserId;
    if (!ownerId) {
      const rows = await sql<{ id: string }[]>`
        SELECT id FROM users
        WHERE role = 'admin' AND email_verified = true
        ORDER BY created_at, id
        LIMIT 1
      `;
      ownerId = rows[0]?.id;
    }

    const plan = buildOwnerPlan(pending, ownerId);
    result.missingAdmin = plan.missingAdmin;

    for (const insert of plan.inserts) {
      console.log(
        `${dryRun ? "·" : "→"} org ${insert.organizationId} ← owner user ${insert.userId}` +
          (opts.adminUserId ? "  (--admin-user-id)" : ""),
      );
      if (dryRun) continue;
      await sql`
        INSERT INTO member (id, organization_id, user_id, role, created_at)
        VALUES (${insert.id}, ${insert.organizationId}, ${insert.userId}, ${insert.role}, NOW())
        ON CONFLICT (organization_id, user_id) DO NOTHING
      `;
      result.created += 1;
    }
    return result;
  } finally {
    await sql.end();
  }
}

/* CLI 入口：仅在直接执行脚本时运行（import 不触发） */
if (import.meta.main) {
  const { apply, adminUserId } = parseArgs(process.argv.slice(2));
  if (apply && process.env.BACKFILL_CONFIRMED !== "1") {
    console.error(
      "❌ --apply 需要显式确认：BACKFILL_CONFIRMED=1 bun ... backfill-org-members.ts --apply",
    );
    process.exit(1);
  }
  try {
    const result = await backfillOrganizationMembers({
      dryRun: !apply,
      ...(adminUserId ? { adminUserId } : {}),
    });
    console.log(
      `\n${apply ? "✅ 回填完成" : "🔍 dry-run（加 --apply 写入）"}：` +
        `零成员组织 ${result.scanned}；写入 owner ${result.created}；` +
        `已有成员跳过 ${result.skippedAlreadyOwned}；owner 缺失未处理 ${result.missingAdmin.length}`,
    );
    if (result.missingAdmin.length > 0) {
      console.error(
        `❌ 未找到平台 admin（role=admin 且 email_verified）且未指定 --admin-user-id；受影响组织：`,
      );
      for (const id of result.missingAdmin) console.error(`   ${id}`);
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(`❌ 回填失败：${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
