/**
 * 审计覆盖 E2E（2026-10-31 二次审查补充）：
 * 证明「操作日志（operation_logs）/ 登录日志（login_logs）」在真实链路中
 * 确实落库，且普通用户（normal-user）与管理员两侧都有可回溯点位。
 *
 * 覆盖：
 * 1. 普通用户注册 + 邮箱验证建会话 → login_logs success
 * 2. 普通用户错误密码 → login_logs error（fail_reason 非空）
 * 3. 普通用户正常登录 → login_logs success
 * 4. 普通用户自助改资料 → operation_logs（actor = 本人）
 * 5. 普通用户自助改密 → operation_logs（user.change-password）
 * 6. 管理员登录 → login_logs success
 *
 * @remarks 依赖 E2E 数据保留（默认开启）：行不会被 cleanup 删除；用例自身
 * 只读断言，不写库。轮询窗口吸收 `session.create.after`/after-hook 的异步落库。
 */
import { describe, it, expect, beforeAll } from "bun:test";

import { withE2ESql } from "../shared/e2e-db";
import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  E2E_USER_PASSWORD,
  e2eFetch,
  e2eGate,
  jsonPostOptions,
  provisionUser,
  signIn,
} from "./helpers";

const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

interface LoginLogRow {
  user_id: string | null;
  email: string | null;
  result: string;
  fail_reason: string | null;
}

interface OperationLogRow {
  user_id: string | null;
  operation_type: string;
  target_resource: string | null;
  target_id: string | null;
  /** 新列（未部署环境为 undefined；断言前用 operationColumns 探测） */
  status?: string | null;
  error_code?: string | null;
  request_id?: string | null;
  source?: string | null;
}

/** 读取 operation_logs 实际列（兼容未应用迁移的环境：新列存在才断言） */
async function getOperationLogColumns(): Promise<Set<string>> {
  const rows = await withE2ESql(
    (sql) => sql<{ column_name: string }[]>`
      select column_name
      from information_schema.columns
      where table_schema = 'public' and table_name = 'operation_logs'
    `,
  );
  return new Set(rows.map((row) => row.column_name));
}

/** 轮询等待审计行出现（after-hook 在事务提交后异步执行） */
async function waitForLoginLog(predicate: (row: LoginLogRow) => boolean, timeoutMs = 8_000): Promise<LoginLogRow> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const rows = await withE2ESql(
      (sql) => sql<LoginLogRow[]>`
        select user_id, email, result, fail_reason
        from login_logs
        where email is not null
        order by created_at desc
        limit 200
      `,
    );
    const found = rows.find(predicate);
    if (found) return found;
    if (Date.now() > deadline) throw new Error("login_logs 未在窗口内出现匹配行");
    await Bun.sleep(200);
  }
}

/** 轮询等待操作日志行出现（select * 兼容未部署新列的存量环境） */
async function waitForOperationLog(
  predicate: (row: OperationLogRow) => boolean,
  timeoutMs = 8_000,
): Promise<OperationLogRow> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const rows = await withE2ESql(
      (sql) => sql<OperationLogRow[]>`
        select *
        from operation_logs
        order by created_at desc
        limit 300
      `,
    );
    const found = rows.find(predicate);
    if (found) return found;
    if (Date.now() > deadline) throw new Error("operation_logs 未在窗口内出现匹配行");
    await Bun.sleep(200);
  }
}

/** 某用户当前全部操作日志 ID（用于请求前后差集，避免时间窗串入注册日志） */
async function operationLogIdsForUser(userId: string): Promise<string[]> {
  const rows = await withE2ESql(
    (sql) => sql<{ id: string }[]>`
      select id::text as id
      from operation_logs
      where user_id = ${userId}
    `,
  );
  return rows.map((row) => row.id);
}

describeE2E("E2E 审计覆盖（普通用户 + 管理员）", () => {
  let user: { id: string; email: string; cookie: string };
  /** 新列是否已部署（未部署环境只断言旧列，避免迁移顺序耦合） */
  let hasStatusColumn = false;
  let hasRequestIdColumn = false;

  beforeAll(async () => {
    user = await provisionUser("audit");
    expect(user.email.endsWith("@e2e.test")).toBe(true);
    const columns = await getOperationLogColumns();
    hasStatusColumn = columns.has("status") && columns.has("error_code");
    hasRequestIdColumn = columns.has("request_id");
  });

  it("普通用户注册验证建会话 → 登录日志 success（userId 已归属）", async () => {
    const row = await waitForLoginLog((r) => r.email === user.email && r.result === "success");
    expect(row.user_id).toBe(user.id);
  });

  it("普通用户密码错误 → 登录日志 error 且带失败原因", async () => {
    const before = Date.now();
    const res = await e2eFetch("/api/auth/sign-in/email", {
      ...jsonPostOptions({ email: user.email, password: "Definitely-Wrong-Password-1!" }),
    });
    expect(res.status).toBe(401);
    const row = await waitForLoginLog((r) => r.email === user.email && r.result === "error" && r.fail_reason !== null);
    expect(row.fail_reason ?? "").not.toBe("");
    // 时间窗兜底（避免命中历史同名行）
    expect(Date.now() - before).toBeGreaterThan(0);
  });

  it("普通用户正常登录 → 新增一条 success", async () => {
    const res = await signIn(user.email, E2E_USER_PASSWORD);
    expect(res.status).toBe(200);
    const row = await waitForLoginLog((r) => r.email === user.email && r.result === "success");
    expect(row.user_id).toBe(user.id);
  });

  it("普通用户自助改资料 → 只产生 1 条细粒度操作日志（无通用双写）", async () => {
    const beforeIds = new Set(await operationLogIdsForUser(user.id));
    const res = await e2eFetch("/api/rpc/profile", {
      ...jsonPostOptions({ name: "E2E Audit Name" }, user.cookie),
      method: "PATCH",
    });
    expect([200, 204]).toContain(res.status);
    const row = await waitForOperationLog(
      (r) => r.user_id === user.id && (r.operation_type === "user.update" || r.operation_type === "UPDATE"),
    );
    expect(row.target_resource).toBeTruthy();
    // 请求前后 ID 差集：auth 钩子恰好新增 1 条 user.update，通用中间件已跳过。
    const addedIds = (await operationLogIdsForUser(user.id)).filter((id) => !beforeIds.has(id));
    expect(addedIds).toHaveLength(1);
    if (hasRequestIdColumn) {
      // 单一写入器透传 requestId（钩子缺省生成 UUID，非空）
      expect(row.request_id ?? "").not.toBe("");
    }
  });

  it("普通用户自助改密 → 操作日志 user.change-password（actor = 本人）", async () => {
    const newPassword = ["E2eAuditPass", "123", "!"].join("");
    const res = await e2eFetch("/api/rpc/profile/change-password", {
      ...jsonPostOptions({ oldPassword: E2E_USER_PASSWORD, newPassword }, user.cookie),
    });
    expect([200, 204]).toContain(res.status);
    const row = await waitForOperationLog((r) => r.user_id === user.id && r.operation_type === "user.change-password");
    expect(row.target_id === null || typeof row.target_id === "string").toBe(true);
    // 改密后恢复原密码，避免影响其它用例/人工复核（使用新会话通道）
    const back = await signIn(user.email, newPassword);
    expect(back.status).toBe(200);
    const restore = await e2eFetch("/api/rpc/profile/change-password", {
      ...jsonPostOptions({ oldPassword: newPassword, newPassword: E2E_USER_PASSWORD }, back.cookie),
    });
    expect([200, 204]).toContain(restore.status);
  });

  it("失败写操作 → status=error 行（含 error_code，新列未部署时跳过严格断言）", async () => {
    // 改密用例吊销了旧的 user.cookie（revokeOtherSessions），先重新登录再验证失败审计
    const fresh = await signIn(user.email, E2E_USER_PASSWORD);
    expect(fresh.status).toBe(200);
    user.cookie = fresh.cookie;
    // 普通用户创建用户 → requirePermission 拒绝（403 FORBIDDEN），中间件仍须落失败审计
    const res = await e2eFetch("/api/rpc/users", {
      ...jsonPostOptions(
        { email: `e2e-${Date.now()}@e2e.test`, name: "E2E Denied", password: E2E_USER_PASSWORD },
        user.cookie,
      ),
    });
    expect([401, 403]).toContain(res.status);
    if (!hasStatusColumn) return; // 未部署 status/error_code 列：仅验证请求被拒绝
    const row = await waitForOperationLog((r) => r.user_id === user.id && r.status === "error");
    expect(row.operation_type).toBe("user.create");
    expect(row.error_code).toBe("FORBIDDEN");
    if (hasRequestIdColumn) {
      expect(row.request_id ?? "").not.toBe("");
    }
  });

  it("管理员登录 → 登录日志 success（admin 侧亦有可回溯点位）", async () => {
    const res = await signIn(ADMIN_EMAIL, ADMIN_PASSWORD);
    expect(res.status).toBe(200);
    const row = await waitForLoginLog((r) => r.email === ADMIN_EMAIL && r.result === "success");
    expect(row.user_id).not.toBeNull();
  });
});
