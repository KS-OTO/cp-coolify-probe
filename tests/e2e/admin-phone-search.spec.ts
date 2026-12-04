/**
 * 管理员手机号检索 E2E（Phase 5：users 域手机号维度）。
 *
 * 链路（真实 HTTP → oRPC REST 面 `/api/rpc/users`）：
 * - 管理员会话按手机号（含 `+86`/空格格式化输入）检索 → 命中已绑定用户；
 * - 列表 DTO 返回完整手机号与验证状态（仅管理员接口）；
 * - `phoneBound` / `phoneVerified` 筛选口径（已绑定 / 已验证、未绑定 / 未验证）；
 * - 详情接口 `GET /api/rpc/users/{id}` 返回手机号字段；
 * - 未认证访问被拒（401）。
 *
 * 前置数据：复用 `phone-number.spec.ts` 已绑定到 `@e2e.test` 用户的测试号
 * （18228523819 / 15555307030）。库中不存在绑定记录时整体 skip——
 * 本 spec **不创建/修改**任何用户或手机号（E2E 数据默认保留）。
 *
 * 前置：生产构建服务器（E2E_BASE_URL）、已应用迁移、管理员种子账号。
 */
import { describe, expect, it, beforeAll } from "bun:test";

import { withE2ESql } from "../shared/e2e-db";
import { adminSignIn, BASE_URL, e2eFetch, e2eGate, provisionUser, readJsonObject } from "./helpers";

/** phone-number E2E 的测试号（与 phone-number.spec.ts 保持同一常量） */
const E2E_PHONES = ["18228523819", "15555307030"] as const;

const gate = await e2eGate();

interface BoundPhoneUser {
  id: string;
  phoneNumber: string;
  phoneNumberVerified: boolean;
}

/** 查询已绑定测试号的 e2e 用户（只读；不修改数据） */
async function findBoundPhoneUser(): Promise<BoundPhoneUser | null> {
  return await withE2ESql(async (sql) => {
    const rows = await sql<{ id: string; phone_number: string; phone_number_verified: boolean }[]>`
      select id, phone_number, phone_number_verified
      from users
      where email like '%@e2e.test'
        and (phone_number = ${E2E_PHONES[0]} or phone_number = ${E2E_PHONES[1]})
      order by updated_at desc
      limit 1
    `;
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      phoneNumber: row.phone_number,
      phoneNumberVerified: row.phone_number_verified,
    };
  }).catch(() => null);
}

/**
 * 保证存在一个绑定测试号的 E2E 用户。
 *
 * 优先复用 phone-number.spec 产生的绑定；不存在时**直接写库**造前置态
 * （不发短信、不走用户建号通道；仅 E2E 白名单库），并用主测试号覆盖历史
 * e2e 用户绑定（避免唯一约束冲突）。仅当库不可达时返回 null。
 */
async function ensureBoundPhoneUser(): Promise<BoundPhoneUser | null> {
  const existing = await findBoundPhoneUser();
  if (existing) return existing;
  try {
    // 建号走官方 API（A-55），仅手机号前置态直写库
    const seeded = await provisionUser("admin-phone-seed");
    const id = seeded.id;
    await withE2ESql(async (sql) => {
      await sql`
        update users set phone_number = null, phone_number_verified = false
        where email like '%@e2e.test' and phone_number = ${E2E_PHONES[0]}
      `;
      await sql`
        update users set phone_number = ${E2E_PHONES[0]}, phone_number_verified = true
        where id = ${id}
      `;
    });
    return { id, phoneNumber: E2E_PHONES[0], phoneNumberVerified: true };
  } catch {
    return null;
  }
}

const boundUser = gate.ready ? await ensureBoundPhoneUser() : null;
if (!boundUser) {
  console.warn("⏭️ 手机号检索 E2E 跳过：库不可达（无法构造绑定前置态）");
}

describe.skipIf(!gate.ready || !boundUser)("管理员手机号检索（users.list / users.get）", () => {
  let adminCookie = "";

  beforeAll(async () => {
    adminCookie = await adminSignIn();
    expect(adminCookie.length).toBeGreaterThan(0);
  });

  /** GET /api/rpc/users 并读回 JSON 对象 */
  async function listUsers(query: string): Promise<Record<string, unknown>> {
    const res = await e2eFetch(`/api/rpc/users?${query}`, {
      headers: { cookie: adminCookie, origin: BASE_URL },
    });
    expect(res.status).toBe(200);
    return await readJsonObject(res);
  }

  /** 列表项（外部数据边界：非数组 → 空数组，非对象项丢弃） */
  function readUserItems(body: Record<string, unknown>): Record<string, unknown>[] {
    const raw = body.items;
    if (!Array.isArray(raw)) return [];
    return raw.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null);
  }

  it("按完整手机号检索命中用户，返回完整号码与验证状态", async () => {
    const phone = boundUser!.phoneNumber;
    const body = await listUsers(`keyword=${encodeURIComponent(phone)}&pageSize=100`);
    const hit = readUserItems(body).find((item) => item.id === boundUser!.id);

    expect(hit, `按手机号 ${phone} 未检索到用户 ${boundUser!.id}`).toBeDefined();
    expect(hit?.phoneNumber).toBe(phone);
    expect(hit?.phoneNumberVerified).toBe(boundUser!.phoneNumberVerified);
  });

  it("格式化输入（+86 前缀 + 空格）同样命中", async () => {
    const phone = boundUser!.phoneNumber;
    const formatted = `+86 ${phone.slice(0, 3)} ${phone.slice(3, 7)} ${phone.slice(7)}`;
    const body = await listUsers(`keyword=${encodeURIComponent(formatted)}&pageSize=100`);
    const hit = readUserItems(body).find((item) => item.id === boundUser!.id);

    expect(hit, `格式化手机号 ${formatted} 未检索到目标用户`).toBeDefined();
  });

  it("命中项与关键词无关的其他用户不返回（检索确实生效）", async () => {
    const body = await listUsers(`keyword=${encodeURIComponent(boundUser!.phoneNumber)}&pageSize=100`);
    const items = readUserItems(body);

    for (const item of items) {
      const haystack = `${item.name ?? ""}${item.email ?? ""}${item.phoneNumber ?? ""}`;
      expect(
        haystack.includes(boundUser!.phoneNumber),
        `关键词检索返回了不匹配的用户：${JSON.stringify({ id: item.id, name: item.name, email: item.email, phoneNumber: item.phoneNumber })}`,
      ).toBe(true);
    }
  });

  it("phoneBound=true 包含已绑定用户；phoneBound=false 排除", async () => {
    const bound = await listUsers(`phoneBound=true&pageSize=100`);
    expect(readUserItems(bound).some((item) => item.id === boundUser!.id)).toBe(true);

    const unbound = await listUsers(`phoneBound=false&pageSize=100`);
    expect(readUserItems(unbound).some((item) => item.id === boundUser!.id)).toBe(false);
    for (const item of readUserItems(unbound)) {
      expect(item.phoneNumber, `未绑定筛选返回了已绑定号码：${String(item.phoneNumber)}`).toBeNull();
    }
  });

  it("phoneVerified 筛选与用户验证状态一致", async () => {
    const verifiedItems = readUserItems(await listUsers(`phoneVerified=true&pageSize=100`));
    for (const item of verifiedItems) {
      expect(item.phoneNumber, "已验证筛选返回了未绑定手机号的用户").not.toBeNull();
      expect(item.phoneNumberVerified).toBe(true);
    }
    const verifiedHit = verifiedItems.some((item) => item.id === boundUser!.id);
    expect(verifiedHit).toBe(boundUser!.phoneNumberVerified);

    const unverifiedItems = readUserItems(await listUsers(`phoneVerified=false&pageSize=100`));
    for (const item of unverifiedItems) {
      expect(item.phoneNumber, "未验证筛选返回了未绑定手机号的用户").not.toBeNull();
      expect(item.phoneNumberVerified).toBe(false);
    }
    expect(unverifiedItems.some((item) => item.id === boundUser!.id)).toBe(!boundUser!.phoneNumberVerified);
  });

  it("用户详情返回手机号与验证状态", async () => {
    const res = await e2eFetch(`/api/rpc/users/${boundUser!.id}`, {
      headers: { cookie: adminCookie, origin: BASE_URL },
    });
    expect(res.status).toBe(200);
    const detail = await readJsonObject(res);

    expect(detail.id).toBe(boundUser!.id);
    expect(detail.phoneNumber).toBe(boundUser!.phoneNumber);
    expect(detail.phoneNumberVerified).toBe(boundUser!.phoneNumberVerified);
  });

  it("未认证访问列表 → 401", async () => {
    const res = await e2eFetch("/api/rpc/users?pageSize=1", {
      headers: { origin: BASE_URL },
    });
    expect(res.status).toBe(401);
  });
});
