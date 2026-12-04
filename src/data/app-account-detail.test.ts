/**
 * `src/data/app-account-detail.ts` 单元测试（A13 详情）。
 *
 * 覆盖：完整行映射（`casdoorSub` 恒空、策略集摘要、计数）、无策略集、
 * 账号不存在、旧 ULID → users.id 兜底映射。
 */
import { describe, expect, it } from "bun:test";

import type { AdminQueryClient } from "@/data/app-accounts-admin";

import { findAppAccountIdByLegacyUserId, getAdminAppAccount } from "./app-account-detail";

/** 造一个固定返回行的客户端 */
function fakeClient(rows: unknown[]): AdminQueryClient & { calls: number } {
  const client = {
    calls: 0,
    execute: () => {
      client.calls += 1;
      return Promise.resolve(rows);
    },
  };
  return client;
}

/** 完整行（与 SQL 别名对齐） */
const fullRow = {
  accountId: "acc_01",
  displayName: "Alice",
  emailMasked: "a***@example.com",
  locale: "zh-CN",
  timezone: "Asia/Shanghai",
  idpIssuer: "casdoor",
  casdoorSub: "",
  lastAuthAt: new Date("2026-11-20T08:00:00Z"),
  createdAt: new Date("2026-11-01T00:00:00Z"),
  updatedAt: new Date("2026-11-19T00:00:00Z"),
  activeDevices: 2,
  totalDevices: 3,
  policyId: "pol_01",
  policyName: "Alice 的主策略集",
  policyStatus: "active",
  policyRevision: 7,
  entriesRevision: 5,
  networkPolicyRevision: 2,
  mergeSpecVersion: "1",
  policyUpdatedAt: new Date("2026-11-21T02:44:57Z"),
  grantedConsents: 2,
  revokedConsents: 1,
  notificationUnread: 2,
  feedbackOpen: 1,
  diagnostics: 1,
  legacyUserId: null,
};

describe("getAdminAppAccount", () => {
  it("映射账号、策略集摘要与各计数", async () => {
    const client = fakeClient([fullRow]);
    const detail = await getAdminAppAccount("acc_01", client);

    expect(detail?.account.accountId).toBe("acc_01");
    expect(detail?.account.casdoorSubSuffix).toBe("");
    expect(detail?.account.idpIssuer).toBe("casdoor");
    expect(detail?.devices).toEqual({ active: 2, total: 3 });
    expect(detail?.policy?.policyId).toBe("pol_01");
    expect(detail?.policy?.entriesRevision).toBe(5);
    expect(detail?.consent).toEqual({ granted: 2, revoked: 1 });
    expect(detail?.counts).toEqual({ notificationUnread: 2, feedbackOpen: 1, diagnostics: 1 });
    expect(detail?.legacyUserId).toBeNull();
    expect(client.calls).toBe(1);
  });

  it("无策略集时 policy 为 null", async () => {
    const client = fakeClient([
      { ...fullRow, policyId: null, policyName: null, policyStatus: null, policyUpdatedAt: null },
    ]);
    const detail = await getAdminAppAccount("acc_02", client);

    expect(detail?.policy).toBeNull();
    expect(detail?.account.accountId).toBe("acc_01");
  });

  it("账号不存在返回 null", async () => {
    const client = fakeClient([]);
    expect(await getAdminAppAccount("acc_missing", client)).toBeNull();
  });
});

describe("findAppAccountIdByLegacyUserId", () => {
  it("has_app=true 返回 users.id；false 返回 null", async () => {
    const linked = fakeClient([{ hasApp: true }]);
    await expect(findAppAccountIdByLegacyUserId("usr_legacy", linked)).resolves.toBe("usr_legacy");
    const plain = fakeClient([{ hasApp: false }]);
    await expect(findAppAccountIdByLegacyUserId("usr_legacy", plain)).resolves.toBeNull();
  });
});
