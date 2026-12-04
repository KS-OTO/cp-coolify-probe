/**
 * `policiesAdminContract` 单测：路由表、文档必填项、安全声明、错误契约、入参边界。
 */
import "@orpc/openapi/extensions/route";
import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, expect, it } from "bun:test";

import { deactivatePolicyInputSchema, listPolicyEntriesInputSchema, policiesAdminContract } from "./admin-contracts";

/** 管理面路由表（与设计稿 §4.8 一致） */
const ROUTE_TABLE = [
  ["get", "GET", "/policies/{policyId}"],
  ["listEntries", "GET", "/policies/{policyId}/entries"],
  ["getNetwork", "GET", "/policies/{policyId}/network"],
  ["listReceipts", "GET", "/policies/{policyId}/receipts"],
  ["deactivate", "POST", "/policies/{policyId}/deactivate"],
] as const;

describe("policiesAdminContract", () => {
  it("路由键恰为五个端点", () => {
    expect(Object.keys(policiesAdminContract).toSorted()).toEqual([
      "deactivate",
      "get",
      "getNetwork",
      "listEntries",
      "listReceipts",
    ]);
  });

  it("method/path/tags 与设计稿一致", () => {
    for (const [name, method, path] of ROUTE_TABLE) {
      const meta = getOpenAPIMeta(policiesAdminContract[name]);
      expect(meta?.method, name).toBe(method);
      expect(meta?.path, name).toBe(path);
      expect(meta?.tags, name).toEqual(["policies"]);
    }
  });

  it("description 声明权限点且长度 ≥20", () => {
    const expected: Record<string, string> = {
      get: "internal:policies:view",
      listEntries: "internal:policies:view",
      getNetwork: "internal:policies:view",
      listReceipts: "internal:devices:view",
      deactivate: "internal:policies:manage",
    };
    for (const [name, token] of Object.entries(expected)) {
      const description =
        getOpenAPIMeta(policiesAdminContract[name as keyof typeof policiesAdminContract])?.description ?? "";
      expect(description.length, name).toBeGreaterThanOrEqual(20);
      expect(description, name).toContain(token);
    }
  });

  it("spec 回调注入 cookie 会话与 API Key 双通道", () => {
    for (const [name, contract] of Object.entries(policiesAdminContract)) {
      const spec = getOpenAPIMeta(contract as typeof policiesAdminContract.get)?.spec;
      expect(typeof spec, name).toBe("function");
      const operation = (spec as (current: object) => { security: unknown })({});
      expect(operation.security, name).toEqual([{ cookieAuth: [] }, { apiKeyAuth: [] }]);
    }
  });

  it("错误契约覆盖 NOT_FOUND 与 CONFLICT", () => {
    for (const [name, contract] of Object.entries(policiesAdminContract)) {
      const codes = Object.keys(contract["~orpc"].errorMap);
      expect(codes, name).toContain("NOT_FOUND");
      expect(codes, name).toContain("CONFLICT");
    }
  });

  it("deactivate 限制确认名长度且必填", () => {
    expect(deactivatePolicyInputSchema.safeParse({ policyId: "pol_01" }).success).toBe(false);
    expect(deactivatePolicyInputSchema.safeParse({ policyId: "pol_01", confirmName: "x".repeat(31) }).success).toBe(
      false,
    );
    expect(deactivatePolicyInputSchema.safeParse({ policyId: "pol_01", confirmName: "Alice 的防护配置" }).success).toBe(
      true,
    );
  });

  it("listEntries 默认不含墓碑、页大小默认 20", () => {
    expect(listPolicyEntriesInputSchema.parse({ policyId: "pol_01" })).toMatchObject({
      includeDeleted: false,
      limit: 20,
    });
  });

  it("listEntries 接受 q/entryType/origin/enabled 并去掉 q 首尾空白", () => {
    const parsed = listPolicyEntriesInputSchema.parse({
      policyId: "pol_01",
      q: "  Example.COM  ",
      entryType: "wildcard",
      origin: "source",
      enabled: false,
    });

    expect(parsed).toMatchObject({
      q: "Example.COM",
      entryType: "wildcard",
      origin: "source",
      enabled: false,
    });
  });

  it("listEntries 拒绝非法 entryType / origin", () => {
    expect(listPolicyEntriesInputSchema.safeParse({ policyId: "pol_01", entryType: "url" }).success).toBe(false);
    expect(listPolicyEntriesInputSchema.safeParse({ policyId: "pol_01", origin: "system" }).success).toBe(false);
  });

  it("listEntries 的 q 长度边界为 1~64（trim 后计）", () => {
    expect(listPolicyEntriesInputSchema.safeParse({ policyId: "pol_01", q: "" }).success).toBe(false);
    expect(listPolicyEntriesInputSchema.safeParse({ policyId: "pol_01", q: "   " }).success).toBe(false);
    expect(listPolicyEntriesInputSchema.safeParse({ policyId: "pol_01", q: "a".repeat(64) }).success).toBe(true);
    expect(listPolicyEntriesInputSchema.safeParse({ policyId: "pol_01", q: "a".repeat(65) }).success).toBe(false);
  });

  it("listEntries 文档声明服务端筛选与 cursor 兼容", () => {
    const description = getOpenAPIMeta(policiesAdminContract.listEntries)?.description ?? "";
    expect(description).toContain("q/entryType/origin/enabled");
    expect(description).toContain("cursor");
  });
});
