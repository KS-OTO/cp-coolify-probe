/**
 * E2E issue #72 · 场景「平行越权」（P0 鉴权与受保护边界）
 *
 * 用户故事：作为普通用户 B，绝不能读取、吊销或影响普通用户 A 的资源
 * （API Key、会话、资料）——垂直越权（普通用户访 /admin）已有覆盖，
 * 本用例补齐水平方向：按会话归属判定的端点必须对「非本人资源」拒绝。
 *
 * 现状语义（2026-09-16 在 main 构建上核实，契约 §11 红线 1「越权/不存在统一 404 模糊」）：
 * - api-keys.list 仅返回本人 Key（B 的列表不含 A 的 Key）
 * - api-keys.revoke 他人 Key → 404 NOT_FOUND（模糊，不泄露存在性）
 * - profile.revokeSession 他人会话 → 404 NOT_FOUND（模糊）
 * - profile.get 永远返回会话本人资料（无水平越权面）
 *
 * 通道：oRPC OpenAPI 通道（/api/rpc/**，会话 Cookie 认证）。
 */
import { describe, it, expect, beforeAll, afterAll } from "bun:test";

/** 环境闸门（W8·A-53 收集安全）：本地缺服务/库 → 显式 skip；CI 缺失 → 硬失败 */
const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

import postgres from "postgres";

import { e2eGate, deleteE2EUser, e2eFetch, provisionUser } from "./helpers";

/** A/B 双用户（beforeAll 制备，afterAll 级联清理） */
let userA: { id: string; email: string; cookie: string };
let userB: { id: string; email: string; cookie: string };
/** A 创建的 API Key id（B 尝试吊销的目标） */
let apiKeyIdOfA: string;
/** A 的当前会话 id（B 尝试吊销的目标） */
let sessionIdOfA: string;

beforeAll(async () => {
  if (!E.ready) return;
  const health = await e2eFetch("/api/health");
  if (health.status !== 200) throw new Error(`Server not healthy: ${health.status}`);

  userA = await provisionUser("hz-a");
  userB = await provisionUser("hz-b");
  expect(userA.cookie).toBeTruthy();
  expect(userB.cookie).toBeTruthy();

  // A 创建一个 API Key（明文仅一次返回，本用例只关心 id）
  const createRes = await e2eFetch("/api/rpc/api-keys", {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: userA.cookie },
    body: JSON.stringify({ name: "e2e-72-horizontal-a" }),
  });
  expect(createRes.status).toBe(201);
  const created = (await createRes.json()) as { key: { id: string } };
  apiKeyIdOfA = created.key.id;

  // 直读 A 的会话 id（数据层制备，避免再打一次登录端点挤占限流窗口）
  const sql = postgres(process.env.DATABASE_URL!, { max: 1, connect_timeout: 20 });
  try {
    const rows = await sql`select id from sessions where user_id = ${userA.id} order by created_at desc limit 1`;
    const sessionId = rows[0]?.id;
    if (typeof sessionId !== "string") throw new Error("未找到 A 的会话行");
    sessionIdOfA = sessionId;
  } finally {
    await sql.end();
  }
});

afterAll(async () => {
  if (!E.ready) return;
  if (userA?.id) await deleteE2EUser(userA.id).catch(() => {});
  if (userB?.id) await deleteE2EUser(userB.id).catch(() => {});
});

describeE2E("E2E #72 平行越权（用户 B → 用户 A 的资源）", () => {
  it("0a. 前置确认：A 的 API Key 已建、B 已登录", () => {
    expect(apiKeyIdOfA).toBeTruthy();
    expect(sessionIdOfA).toBeTruthy();
    expect(userB.cookie).not.toBe("");
  });

  it("B 的 API Key 列表不含 A 的 Key（仅本人作用域）", async () => {
    const res = await e2eFetch("/api/rpc/api-keys", {
      headers: { cookie: userB.cookie },
    });
    expect(res.status).toBe(200);
    const list = (await res.json()) as Array<{ id: string; name: string }>;
    expect(Array.isArray(list)).toBe(true);
    expect(list.some((k) => k.id === apiKeyIdOfA)).toBe(false);
  });

  it("B 吊销 A 的 API Key → 404 模糊（不泄露存在性）", async () => {
    const res = await e2eFetch(`/api/rpc/api-keys/${apiKeyIdOfA}/revoke`, {
      method: "POST",
      headers: { cookie: userB.cookie },
    });
    expect(res.status).toBe(404);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe("NOT_FOUND");
  });

  it("B 吊销 A 的会话 → 404 模糊（会话管理层无水平越权）", async () => {
    const res = await e2eFetch(`/api/rpc/profile/sessions/${sessionIdOfA}/revoke`, {
      method: "POST",
      headers: { cookie: userB.cookie },
    });
    expect(res.status).toBe(404);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe("NOT_FOUND");
  });

  it("B 读取本人资料 → 返回 B 自己（对照：作用域恒为会话本人）", async () => {
    const res = await e2eFetch("/api/rpc/profile", {
      headers: { cookie: userB.cookie },
    });
    expect(res.status).toBe(200);
    const profile = (await res.json()) as { id: string; email: string | null };
    expect(profile.id).toBe(userB.id);
    expect(profile.id).not.toBe(userA.id);
  });

  it("A 的资源未受 B 的越权尝试影响（Key 仍 active、会话仍在）", async () => {
    const listRes = await e2eFetch("/api/rpc/api-keys", {
      headers: { cookie: userA.cookie },
    });
    expect(listRes.status).toBe(200);
    const list = (await listRes.json()) as Array<{ id: string; status: string }>;
    expect(list.find((k) => k.id === apiKeyIdOfA)?.status).toBe("active");

    const sql = postgres(process.env.DATABASE_URL!, { max: 1, connect_timeout: 20 });
    try {
      const rows = await sql`select id from sessions where id = ${sessionIdOfA}`;
      expect(rows.length).toBe(1);
    } finally {
      await sql.end();
    }
  });
});
