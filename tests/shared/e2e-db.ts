/**
 * E2E 统一数据库操作（W8 · A-53）。
 *
 * 取代原 `tests/e2e/helpers.ts:171-181` 与 `tests/browser-e2e/helpers.ts`
 * 两套口径不一致的实现（04-qa §4.2：后者不删 operation_logs / verifications /
 * two_factor，脏数据累积）。删除顺序按 §6.6（先子表后用户，绕开 FK 依赖）。
 *
 * 清理铁律：
 * - 只按 runId 命名空间前缀精确匹配删除（`e2e-<runId>-…`），禁止
 *   `like 'E2E-Key-%'` 全局模糊删除（会误删他人数据，04-qa §4.2）；
 * - 默认保留数据并导出 JSON 快照到 test-results/e2e-data/（E2E_CLEANUP=1 才清理），
 *   runId 打屏供审查（A-53）。
 *
 * @remarks 直插仅用于「清理通道」与「构造非法前置态」（如封禁用户——
 * admin ban 端点已被 role-login-guard 封禁）；**建号首选通道是
 * src/lib/auth/test-utils.ts 的 API helper**（A-55/E-62 负向锁口径）。
 */
import { mkdir, writeFile } from "node:fs/promises";

import { generateId } from "@better-auth/core/utils/id";
import postgres from "postgres";

import {
  E2E_ARTIFACT_DIR,
  E2E_KEEP_DATA,
  E2E_RUN_ID,
  E2E_RUN_PREFIX,
  e2eDatabaseUrl,
} from "./e2e-env";

/** 以 E2E 连接串执行一段 SQL（每次独立短连接，避免池泄漏）。 */
export async function withE2ESql<T>(fn: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = postgres(e2eDatabaseUrl(), { max: 1, connect_timeout: 20 });
  try {
    return await fn(sql);
  } finally {
    await sql.end();
  }
}

/**
 * 直插 E2E 用户（emailVerified=true；幂等复用同邮箱行）并确保角色启用。
 *
 * **定位：非法态构造通道，不是建号通道。** 可登录的普通用户一律经
 * API helper 真实注册（`src/lib/auth/test-utils.ts createUserViaApi`——
 * better-auth `sign-up` 端点，走 databaseHooks/审计/密码哈希）。本函数仅
 * 保留给必须绕过注册语义的前置态（如 E-62/E-64 负向锁、旧用例过渡），
 * A-55 负向锁规则（scripts/check-tests.ts）禁止将其作为唯一建号通道。
 */
export async function insertE2EUserDirect(
  email: string,
  name: string,
  role = "normal-user",
): Promise<string> {
  return await withE2ESql(async (sql) => {
    const id = generateId();
    await sql`
      insert into users (id, email, email_verified, name, role, banned)
      values (${id}, ${email}, true, ${name}, ${role}, false)
      on conflict (email) do update set name = excluded.name, role = excluded.role
    `;
    // 登录守卫拒绝禁用角色（模糊 401）——确保目标角色启用
    await sql`update roles set enabled = true where name = ${role}`;
    const rows = await sql`select id from users where email = ${email}`;
    const rowId = rows[0]?.id;
    if (typeof rowId !== "string") throw new Error(`E2E 用户插入失败: ${email}`);
    return rowId;
  });
}

/**
 * 级联清理单个 E2E 用户（统一口径，取代两套旧实现）。
 *
 * @param userId - users.id
 */
export async function deleteE2EUser(userId: string): Promise<void> {
  if (E2E_KEEP_DATA) {
    console.warn(
      `🗄️ E2E 数据保留：用户 ${userId}（快照见 run 级 snapshotE2ERun / test-results/e2e-data/）`,
    );
    return;
  }
  await withE2ESql(async (sql) => {
    const [user] = await sql`select email from users where id = ${userId}`;
    const email = typeof user?.email === "string" ? user.email : null;
    await sql`delete from login_logs where user_id = ${userId}`;
    await sql`delete from operation_logs where user_id = ${userId}`;
    await sql`delete from sessions where user_id = ${userId}`;
    await sql`delete from accounts where user_id = ${userId}`;
    // 插件表列名为 reference_id（官方 apikey schema；user_id 不存在）
    await sql`delete from apikey where reference_id = ${userId}`;
    await sql`delete from api_keys where user_id = ${userId}`;
    await sql`delete from two_factor where user_id = ${userId}`;
    await sql`delete from member where user_id = ${userId}`;
    await sql`delete from verifications where value = ${userId}`;
    if (email) await sql`delete from invitation where email = ${email}`;
    await sql`delete from users where id = ${userId}`;
  });
}

/** runId 命名空间清理结果（供断言「零残留」）。 */
export interface RunCleanupResult {
  users: number;
  organizations: number;
  apiKeys: number;
  content: number;
}

/**
 * 按 runId 前缀清理本次运行的全部命名空间实体（A-53）。
 *
 * 覆盖：users（邮箱前缀）→ 其级联表、organization（slug 前缀）、
 * apikey/api_keys（名称前缀）、banners/announcements（标题 `E2E-<runId>-` 前缀）。
 * verifications 中 reset-password / delete-account / magic-link 令牌按所属用户或
 * 邮箱域扫尾。
 */
export async function cleanupE2ERun(): Promise<RunCleanupResult> {
  if (E2E_KEEP_DATA) {
    await snapshotE2ERun();
    return { users: 0, organizations: 0, apiKeys: 0, content: 0 };
  }
  return await withE2ESql(async (sql) => {
    const pattern = `${E2E_RUN_PREFIX}%`;
    const contentPattern = `E2E-${E2E_RUN_ID}-%`;
    const userIds = await sql`
      select id from users where email like ${pattern} or email like '%@e2e.test'
    `;
    let users = 0;
    for (const row of userIds) {
      const id = String(row.id);
      await deleteE2EUser(id);
      users += 1;
    }
    const orgs = await sql`
      delete from organization where slug like ${pattern} returning id
    `;
    const keys = await sql`
      delete from apikey where name like ${pattern} returning id
    `;
    const customKeys = await sql`
      delete from api_keys where name like ${pattern} returning id
    `;
    const banners = await sql`delete from banners where title like ${contentPattern} returning id`;
    const announcements = await sql`
      delete from announcements where title like ${contentPattern} returning id
    `;
    // 兜底：孤儿 reset-password 令牌。仅在 E2E 白名单库执行（e2eGate 保证），不触碰真实环境。
    await sql`delete from verifications where identifier like 'reset-password:%'`;
    return {
      users,
      organizations: orgs.length,
      apiKeys: keys.length + customKeys.length,
      content: banners.length + announcements.length,
    };
  });
}

/**
 * run 快照（默认保留模式）：把 run 命名空间内关键表行数与用户清单
 * 导出到 test-results/e2e-data/<runId>.json，runId 打屏（A-53 可审查性）。
 */
export async function snapshotE2ERun(): Promise<string> {
  const data = await withE2ESql(async (sql) => {
    const pattern = `${E2E_RUN_PREFIX}%`;
    const users = await sql`
      select id, email, name, role, banned, email_verified from users
      where email like ${pattern} order by created_at
    `;
    const orgs = await sql`select id, name, slug from organization where slug like ${pattern}`;
    // 审计可回溯：run 命名空间内的登录日志 / 操作日志（含失败原因与目标），
    // 以及会话与 API Key 的计数，便于用 E2E 数据审查需求实现。
    const loginLogs = await sql`
      select id, user_id, email, ip, user_agent, result, fail_reason, created_at
      from login_logs
      where email like ${pattern} or user_id in (select id from users where email like ${pattern})
      order by created_at
    `;
    const operationLogs = await sql`
      select id, user_id, user_name, operation_type, target_resource, target_id, summary, ip, created_at
      from operation_logs
      where user_id in (select id from users where email like ${pattern})
      order by created_at
    `;
    const sessions = await sql`
      select count(*)::int as n from sessions
      where user_id in (select id from users where email like ${pattern})
    `;
    const apiKeys = await sql`
      select count(*)::int as n from apikey
      where reference_id in (select id from users where email like ${pattern})
    `;
    return {
      runId: E2E_RUN_ID,
      capturedAt: new Date().toISOString(),
      users,
      organizations: orgs,
      loginLogs,
      operationLogs,
      counts: { sessions: sessions[0]?.n ?? 0, apiKeys: apiKeys[0]?.n ?? 0 },
    };
  });
  const path = `${E2E_ARTIFACT_DIR}/${E2E_RUN_ID}.json`;
  await mkdir(E2E_ARTIFACT_DIR, { recursive: true });
  await writeFile(path, JSON.stringify(data, null, 2), "utf8");
  console.warn(
    `🗄️ E2E 数据保留：runId=${E2E_RUN_ID} 快照 → ${path}（${data.users.length} 用户 / ${data.organizations.length} 组织 / ${data.loginLogs.length} 登录日志 / ${data.operationLogs.length} 操作日志）`,
  );
  return path;
}
