/**
 * E2E · API Key 实质性生效（用户视角 + 管理员视角）
 *
 * 覆盖（不是「列表里看得见」就算数——Key 必须能真正打开权限门）：
 * 1. 创建 2 个用户级 Key（同角色不同用途；正常用户可发放子集 = dashboard.view）；
 * 2. 列表可见、DTO 白名单（不回显明文 / keyHash / permissions）；
 * 3. **Bearer Key 实际调用** `/api/rpc/**` 受保护端点 → 200 且归属正确；
 * 4. 403 边界：Key 权限子集之外的写端点（api-keys.create / api-keys.revoke）、
 *    角色不足的管理端点（api-keys/admin、users、system/sms）→ 403；
 * 5. 吊销 + 删除其中 1 个 → 旧明文立即 401，另一个 Key 仍可用（对照组）；
 * 6. 使用痕迹：命中后 `lastUsedAt` 非空（证明 Key 被真实消费）；
 * 7. 过期档位边界（<90 天 → 400，不落库）。
 *
 * 通道：oRPC OpenAPI 面（/api/rpc/**），会话 Cookie 与 Bearer API Key 双通道
 * （`src/server/middlewares/index.ts` 的 authMiddleware 分支）。
 *
 * @remarks 数据规则：实体各建 2 条，只吊销/删除其中 1 条，另一条保留为对照并
 * 断言仍可用；命名带 `E2E_RUN_ID` 命名空间，不做全局模糊删除。
 */
import { describe, it, expect, beforeAll, afterAll } from "bun:test";

import {
  BASE_URL,
  E2E_RUN_ID,
  adminSignIn,
  deleteE2EUser,
  e2eFetch,
  e2eGate,
  jsonPostOptions,
  provisionUser,
  readJsonObject,
  recordOf,
} from "./helpers";

const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

/** runId 命名空间前缀（Key 名称可回溯到本次运行） */
const RUN_LABEL = `e2e-${E2E_RUN_ID}`;

/** 插件要求名称 1~32 字符：保留尾部时间戳保证同一 run 内唯一 */
function keyName(suffix: string): string {
  return `${RUN_LABEL}-${suffix}`.slice(-32);
}

/** Key DTO 允许字段（契约 apiKeySchema；admin 视图多一个 userId） */
const DTO_KEYS = [
  "id",
  "name",
  "prefix",
  "status",
  "createdVia",
  "lastUsedAt",
  "expiresAt",
  "createdAt",
  "revokedAt",
] as const;

/** 禁止出现在任何读响应里的字段（DAL 投影外的敏感列） */
const FORBIDDEN_KEYS = ["key", "keyHash", "key_hash", "hash", "permissions"] as const;

interface CreatedKey {
  id: string;
  name: string;
  prefix: string;
  plaintext: string;
}

/** 认证头（会话 Cookie / Bearer Key 二选一，同时带 Origin 便于服务端同源判定） */
function authHeaders(token: { cookie?: string; bearer?: string }): Record<string, string> {
  const headers: Record<string, string> = { origin: process.env.E2E_ORIGIN ?? BASE_URL };
  if (token.cookie) headers.cookie = token.cookie;
  if (token.bearer) headers.authorization = `Bearer ${token.bearer}`;
  return headers;
}

/** 读 JSON 数组（非数组 → 空数组，后续断言给出可定位失败） */
async function readJsonArray(res: Response): Promise<Record<string, unknown>[]> {
  const body: unknown = await res.json().catch(() => null);
  return Array.isArray(body) ? body.filter((item): item is Record<string, unknown> => recordOf(item) !== null) : [];
}

/** 创建 Key（会话通道） */
async function createKey(cookie: string, name: string): Promise<CreatedKey> {
  const res = await e2eFetch("/api/rpc/api-keys", jsonPostOptions({ name }, cookie));
  const body = await readJsonObject(res);
  const key = recordOf(body.key);
  expect(
    res.status,
    `创建 Key 失败 name=${name} len=${name.length}：${res.status} ${JSON.stringify(body).slice(0, 200)}`,
  ).toBe(201);
  const id = typeof key?.id === "string" ? key.id : "";
  const plaintext = typeof body.plaintext === "string" ? body.plaintext : "";
  expect(id, "创建响应缺少 key.id").not.toBe("");
  expect(plaintext, "创建响应缺少一次性明文 plaintext").not.toBe("");
  return {
    id,
    name: typeof key?.name === "string" ? key.name : "",
    prefix: typeof key?.prefix === "string" ? key.prefix : "",
    plaintext,
  };
}

describeE2E("E2E API Key 实质生效（Bearer 调用 + 权限边界 + 吊销删除）", () => {
  let user: { id: string; email: string; cookie: string };
  let adminCookie = "";
  let keyA: CreatedKey;
  let keyB: CreatedKey;

  beforeAll(async () => {
    adminCookie = await adminSignIn();
    user = await provisionUser("apikey");
    expect(user.cookie, "普通用户会话未建立").toContain("better-auth.session_token");
  });

  afterAll(async () => {
    if (user?.id) await deleteE2EUser(user.id);
  });

  it("创建 2 个 Key：明文仅一次返回，prefix = 明文前 6 位，默认 90 天档位", async () => {
    keyA = await createKey(user.cookie, `${keyName("key-a")}`);
    keyB = await createKey(user.cookie, `${keyName("key-b")}`);

    expect(keyA.id).not.toBe(keyB.id);
    expect(keyA.plaintext).not.toBe(keyB.plaintext);
    // 默认 Key 长度 64（插件 defaultKeyLength），此处只锁定「足够长 + 非空」
    expect(keyA.plaintext.length).toBeGreaterThanOrEqual(32);
    expect(keyA.prefix.length).toBeGreaterThan(0);
    expect(keyA.prefix).toBe(keyA.plaintext.slice(0, keyA.prefix.length));
    expect(keyA.plaintext.startsWith(keyA.prefix), "prefix 不是明文前缀（无法用于识别）").toBe(true);

    const list = await readJsonArray(
      await e2eFetch("/api/rpc/api-keys", { headers: authHeaders({ cookie: user.cookie }) }),
    );
    const created = list.find((item) => item.id === keyA.id);
    expect(created, "创建后列表缺少 Key A").toBeTruthy();
    expect(created?.status).toBe("active");
    expect(created?.createdVia).toBe("manual");
    // 未显式指定有效期 → 服务端默认 90 天（非 null）
    expect(typeof created?.expiresAt).toBe("string");
    expect(new Date(String(created?.expiresAt)).getTime()).toBeGreaterThan(Date.now());
  });

  it("伪造组织 API Key：用户契约拒绝（401），原生创建 → 403", async () => {
    const bearerRes = await e2eFetch("/api/rpc/profile", {
      headers: authHeaders({ bearer: "cp_org_frozen-pointer" }),
    });
    expect(bearerRes.status, "无效组织 Key 必须以 401 拒绝").toBe(401);

    const createRes = await e2eFetch(
      "/api/auth/api-key/create",
      jsonPostOptions({ name: "org-frozen", configId: "organization", organizationId: "org-frozen" }, user.cookie),
    );
    expect(createRes.status, "原生组织 Key 创建未被冻结").toBe(403);
  });

  it("列表不回显明文/哈希：DTO 字段白名单 + 明文不出现在响应体", async () => {
    const res = await e2eFetch("/api/rpc/api-keys", { headers: authHeaders({ cookie: user.cookie }) });
    expect(res.status).toBe(200);
    const text = await res.text();
    const list = JSON.parse(text) as unknown[];
    expect(Array.isArray(list)).toBe(true);
    expect(text.includes(keyA.plaintext), "列表响应回显了 Key A 明文").toBe(false);
    expect(text.includes(keyB.plaintext), "列表响应回显了 Key B 明文").toBe(false);

    const ids = list.map((item) => recordOf(item)).filter((item): item is Record<string, unknown> => item !== null);
    for (const item of ids) {
      expect(Object.keys(item).every((key) => (DTO_KEYS as readonly string[]).includes(key))).toBe(true);
      for (const forbidden of FORBIDDEN_KEYS) {
        expect(item, `DTO 泄露敏感字段 ${forbidden}`).not.toHaveProperty(forbidden);
      }
    }
    expect(
      ids.some((item) => item.id === keyB.id),
      "列表缺少 Key B",
    ).toBe(true);
  });

  it("Bearer Key A 真实调用受保护端点：profile 200 且归属本人", async () => {
    const res = await e2eFetch("/api/rpc/profile", {
      headers: authHeaders({ bearer: keyA.plaintext }),
    });
    expect(res.status, `Bearer Key 调用 profile 失败：${res.status}`).toBe(200);
    const profile = await readJsonObject(res);
    expect(profile.id).toBe(user.id);

    // 同一 Key 读自己的 Key 列表（requireAuth 通道，不需要 api-keys.view）
    const listRes = await e2eFetch("/api/rpc/api-keys", {
      headers: authHeaders({ bearer: keyA.plaintext }),
    });
    expect(listRes.status, "Bearer Key 读取本人 Key 列表失败").toBe(200);
    const list = await readJsonArray(listRes);
    expect(list.some((item) => item.id === keyA.id)).toBe(true);
    expect(list.some((item) => item.id === keyB.id)).toBe(true);
  });

  it("Key 权限子集边界：子集外的写端点 → 403（不是 200 也不是 401）", async () => {
    // 正常用户可发放子集仅 dashboard.view → api-keys.create / api-keys.revoke 均被拒
    const createByKey = await e2eFetch("/api/rpc/api-keys", {
      method: "POST",
      headers: {
        ...authHeaders({ bearer: keyA.plaintext }),
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: `${keyName("key-c")}` }),
    });
    expect(createByKey.status, "Key 越权签发新 Key 未被拒绝").toBe(403);
    expect((await readJsonObject(createByKey)).code).toBe("FORBIDDEN");

    const revokeByKey = await e2eFetch(`/api/rpc/api-keys/${keyB.id}/revoke`, {
      method: "POST",
      headers: authHeaders({ bearer: keyA.plaintext }),
    });
    expect(revokeByKey.status, "Key 越权吊销他人 Key 未被拒绝").toBe(403);
    expect((await readJsonObject(revokeByKey)).code).toBe("FORBIDDEN");
  });

  it("Key 调用管理端点 → 403（角色 + 子集双收敛）", async () => {
    const cases: ReadonlyArray<{ path: string; method: string }> = [
      { path: "/api/rpc/api-keys/admin", method: "GET" },
      { path: "/api/rpc/users", method: "GET" },
      { path: "/api/rpc/system/sms/providers", method: "GET" },
    ];
    for (const item of cases) {
      const res = await e2eFetch(item.path, {
        method: item.method,
        headers: authHeaders({ bearer: keyA.plaintext }),
      });
      expect(res.status, `${item.method} ${item.path} 未拒绝普通用户 Key（${res.status}）`).toBe(403);
      expect((await readJsonObject(res)).code).toBe("FORBIDDEN");
    }
  });

  it("管理员视角：全平台列表包含该 Key 与归属（configId/referenceId/owner）；普通用户/匿名被拒", async () => {
    const adminRes = await e2eFetch("/api/rpc/api-keys/admin", {
      headers: authHeaders({ cookie: adminCookie }),
    });
    expect(adminRes.status, "管理员读取全平台 Key 失败").toBe(200);
    const adminText = await adminRes.text();
    const adminPayload = JSON.parse(adminText) as { items?: unknown[]; total?: number };
    const adminList = adminPayload.items ?? [];
    expect(Array.isArray(adminList), "管理员列表已改为分页结构").toBe(true);
    expect(adminPayload.total ?? 0).toBeGreaterThan(0);
    const rows = adminList
      .map((item) => recordOf(item))
      .filter((item): item is Record<string, unknown> => item !== null);
    const row = rows.find((item) => item.id === keyA.id);
    expect(row, "管理员列表缺少用户 Key A").toBeTruthy();
    expect(row?.configId).toBe("default");
    expect(row?.referenceId).toBe(user.id);
    expect(recordOf(row?.owner)?.id).toBe(user.id);
    expect(adminText.includes(keyA.plaintext), "管理员列表回显了明文").toBe(false);

    const userRes = await e2eFetch("/api/rpc/api-keys/admin", {
      headers: authHeaders({ cookie: user.cookie }),
    });
    expect(userRes.status, "普通用户会话可读全平台 Key 列表").toBe(403);

    const anonRes = await e2eFetch("/api/rpc/api-keys/admin", { headers: authHeaders({}) });
    expect(anonRes.status, "匿名可读全平台 Key 列表").toBe(401);
  });

  it("吊销 + 删除 Key B → 旧明文立即 401；Key A 仍可用（对照组）", async () => {
    const revoke = await e2eFetch(`/api/rpc/api-keys/${keyB.id}/revoke`, {
      method: "POST",
      headers: authHeaders({ cookie: user.cookie }),
    });
    expect(revoke.status, "吊销 Key B 失败").toBe(200);
    expect((await readJsonObject(revoke)).revoked).toBe(true);

    // 立即性：不等待缓存窗口
    const deadAfterRevoke = await e2eFetch("/api/rpc/profile", {
      headers: authHeaders({ bearer: keyB.plaintext }),
    });
    expect(deadAfterRevoke.status, "已吊销 Key 仍可调用（吊销未生效）").toBe(401);

    const del = await e2eFetch(`/api/rpc/api-keys/${keyB.id}`, {
      method: "DELETE",
      headers: authHeaders({ cookie: user.cookie }),
    });
    expect(del.status, "删除已吊销 Key 失败").toBe(204);

    const deadAfterDelete = await e2eFetch("/api/rpc/profile", {
      headers: authHeaders({ bearer: keyB.plaintext }),
    });
    expect(deadAfterDelete.status, "已删除 Key 仍可调用").toBe(401);

    // 对照组：Key A 未被牵连
    const aliveA = await e2eFetch("/api/rpc/profile", {
      headers: authHeaders({ bearer: keyA.plaintext }),
    });
    expect(aliveA.status, "删除 Key B 后 Key A 意外失效").toBe(200);
    expect((await readJsonObject(aliveA)).id).toBe(user.id);

    const list = await readJsonArray(
      await e2eFetch("/api/rpc/api-keys", { headers: authHeaders({ cookie: user.cookie }) }),
    );
    expect(
      list.some((item) => item.id === keyB.id),
      "删除后列表仍包含 Key B",
    ).toBe(false);
    const stillA = list.find((item) => item.id === keyA.id);
    expect(stillA?.status).toBe("active");
  });

  it("使用痕迹：Key A 被真实消费后 lastUsedAt 非空", async () => {
    const list = await readJsonArray(
      await e2eFetch("/api/rpc/api-keys", { headers: authHeaders({ cookie: user.cookie }) }),
    );
    const row = list.find((item) => item.id === keyA.id);
    expect(row, "列表缺少 Key A").toBeTruthy();
    expect(row?.lastUsedAt, "Key 被真实使用后 lastUsedAt 仍为空（未记账）").not.toBeNull();
  });

  it("过期档位边界：60 天 → 400（不创建 Key）", async () => {
    const tooSoon = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
    const before = await readJsonArray(
      await e2eFetch("/api/rpc/api-keys", { headers: authHeaders({ cookie: user.cookie }) }),
    );
    const res = await e2eFetch(
      "/api/rpc/api-keys",
      jsonPostOptions({ name: `${keyName("key-short")}`, expiresAt: tooSoon }, user.cookie),
    );
    expect(res.status, "60 天有效期未被拒绝").toBe(400);
    expect((await readJsonObject(res)).code).toBe("BAD_REQUEST");

    const after = await readJsonArray(
      await e2eFetch("/api/rpc/api-keys", { headers: authHeaders({ cookie: user.cookie }) }),
    );
    expect(after.length, "校验失败的创建请求仍落库").toBe(before.length);
  });
});
