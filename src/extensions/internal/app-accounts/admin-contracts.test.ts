/**
 * `appAccountsAdminContract` 单测：路由表、文档必填项、错误契约键、入参边界。
 */
import "@orpc/openapi/extensions/route";
import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, expect, it } from "bun:test";

import {
  accountActivityInputSchema,
  appAccountsAdminContract,
  listAccountDevicesInputSchema,
  listAppAccountsInputSchema,
  listAccountRuleFilesInputSchema,
} from "./admin-contracts";

/** 管理面路由表（与设计稿 §2.8 / §3.8 一致） */
const ROUTE_TABLE = [
  ["list", "GET", "/app-accounts"],
  ["get", "GET", "/app-accounts/{accountId}"],
  ["listDevices", "GET", "/app-accounts/{accountId}/devices"],
  ["listConsents", "GET", "/app-accounts/{accountId}/consents"],
  ["recentActivity", "GET", "/app-accounts/{accountId}/activity"],
  ["listLegacyRuleFiles", "GET", "/app-accounts/{accountId}/rule-files"],
] as const;

describe("appAccountsAdminContract", () => {
  it("路由键恰为六个端点", () => {
    expect(Object.keys(appAccountsAdminContract).toSorted()).toEqual([
      "get",
      "list",
      "listConsents",
      "listDevices",
      "listLegacyRuleFiles",
      "recentActivity",
    ]);
  });

  it("method/path/tags 与设计稿一致", () => {
    for (const [name, method, path] of ROUTE_TABLE) {
      const meta = getOpenAPIMeta(appAccountsAdminContract[name]);
      expect(meta?.method, name).toBe(method);
      expect(meta?.path, name).toBe(path);
      expect(meta?.tags, name).toEqual(["app-accounts"]);
    }
  });

  it("description 声明权限点且长度 ≥20", () => {
    const expected: Record<string, string> = {
      list: "internal:app-accounts:view",
      get: "internal:app-accounts:detail",
      listDevices: "internal:devices:view",
      listLegacyRuleFiles: "internal:app-accounts:view",
      listConsents: "internal:stats:view",
      recentActivity: "internal:feedback:view",
    };
    for (const [name, token] of Object.entries(expected)) {
      const description =
        getOpenAPIMeta(appAccountsAdminContract[name as keyof typeof appAccountsAdminContract])?.description ?? "";
      expect(description.length, name).toBeGreaterThanOrEqual(20);
      expect(description, name).toContain(token);
    }
  });

  it("spec 回调注入 casdoor security", () => {
    for (const [name, contract] of Object.entries(appAccountsAdminContract)) {
      const spec = getOpenAPIMeta(contract as typeof appAccountsAdminContract.list)?.spec;
      expect(typeof spec, name).toBe("function");
      const operation = (spec as (current: object) => { security: unknown })({});
      expect(operation.security, name).toEqual([{ cookieAuth: [] }, { apiKeyAuth: [] }]);
    }
  });

  it("list 入参：关键词长度与页大小边界", () => {
    expect(listAppAccountsInputSchema.safeParse({ q: "a".repeat(65) }).success).toBe(false);
    expect(listAppAccountsInputSchema.safeParse({ limit: 51 }).success).toBe(false);
    expect(listAppAccountsInputSchema.parse({})).toMatchObject({
      sort: "lastAuthAt",
      order: "desc",
      limit: 20,
    });
  });

  it("listDevices 入参：状态枚举与默认页大小", () => {
    expect(listAccountDevicesInputSchema.safeParse({ accountId: "acc_01", status: "removed" }).success).toBe(true);
    expect(listAccountDevicesInputSchema.safeParse({ accountId: "acc_01", status: "bogus" }).success).toBe(false);
    expect(listAccountDevicesInputSchema.parse({ accountId: "acc_01" })).toMatchObject({ limit: 20 });
  });

  it("listLegacyRuleFiles 入参：页大小边界与默认值", () => {
    expect(listAccountRuleFilesInputSchema.safeParse({ accountId: "acc_01", limit: 51 }).success).toBe(false);
    expect(listAccountRuleFilesInputSchema.safeParse({ accountId: "acc_01", limit: 0 }).success).toBe(false);
    expect(listAccountRuleFilesInputSchema.parse({ accountId: "acc_01" })).toMatchObject({ limit: 20 });
  });

  it("recentActivity 入参：反馈条数上限 20", () => {
    expect(accountActivityInputSchema.safeParse({ accountId: "acc_01", limit: 21 }).success).toBe(false);
    expect(accountActivityInputSchema.parse({ accountId: "acc_01" })).toMatchObject({ limit: 15 });
  });
});
