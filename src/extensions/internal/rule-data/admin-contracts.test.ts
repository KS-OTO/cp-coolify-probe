/**
 * Admin 端规则数据契约单测（issue #110 Part 2 文档合规）：route 表对齐 +
 * description/summary/successDescription/spec 声明 + 错误契约键 + 输入边界。
 *
 * 注意：`.route()` 是 @orpc/openapi/extensions/route 的 side-effect 扩展
 * （./contracts.test.ts 同款约定），测试需显式注册一次。
 */
import "@orpc/openapi/extensions/route";
import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, expect, it } from "bun:test";

import { commonErrors } from "@/server/schemas/common";

import { ruleDataAdminContract } from "./admin-contracts";

/** 文档 REST 映射表（method + path + tags；RPC 通道路径不受此影响） */
const ADMIN_ROUTE_TABLE = [
  ["stats", "GET", "/rule-data/stats"],
  ["list", "GET", "/rule-data"],
  ["preview", "GET", "/rule-data/{id}/preview"],
  ["downloadUrl", "GET", "/rule-data/{id}/download-url"],
  ["remove", "DELETE", "/rule-data/{id}"],
] as const;

type ContractKey = keyof typeof ruleDataAdminContract;

function metaOf(name: ContractKey) {
  return getOpenAPIMeta(ruleDataAdminContract[name]);
}

describe("ruleDataAdminContract（Admin 五操作）", () => {
  it("路由键恰为五操作", () => {
    expect(Object.keys(ruleDataAdminContract).toSorted()).toEqual([
      "downloadUrl",
      "list",
      "preview",
      "remove",
      "stats",
    ]);
  });

  it("每操作 method/path/tags 与 REST 映射表一致（域标签 rule-data）", () => {
    for (const [name, method, path] of ADMIN_ROUTE_TABLE) {
      const meta = metaOf(name as ContractKey);
      expect(meta?.method, name).toBe(method);
      expect(meta?.path, name).toBe(path);
      expect(meta?.tags, name).toEqual(["rule-data"]);
    }
  });

  it("每操作声明 summary（≤30 字）+ description（≥20 字符，含权限点口径）", () => {
    for (const name of Object.keys(ruleDataAdminContract) as ContractKey[]) {
      const meta = metaOf(name);
      expect(meta?.summary?.length ?? 0, name).toBeGreaterThan(0);
      expect(meta?.summary?.length ?? 99, name).toBeLessThanOrEqual(30);
      expect(meta?.description?.length ?? 0, name).toBeGreaterThanOrEqual(20);
      // 权限点与副作用口径：read/manage fail-closed 语义必须在 description 中可检索
      expect(meta?.description, name).toContain("internal:rule-data:");
    }
  });

  it("每操作声明 protectedSpec 双通道 security（无公开操作）", () => {
    for (const name of Object.keys(ruleDataAdminContract) as ContractKey[]) {
      const meta = metaOf(name);
      expect(typeof meta?.spec, name).toBe("function");
      const operation = (meta?.spec as (current: object) => { security: unknown })?.({});
      expect(operation?.security, name).toEqual([{ cookieAuth: [] }, { apiKeyAuth: [] }]);
    }
  });

  it("错误契约挂 commonErrors 全集（存储类码由 RPC 通道承载，REST 面不声明）", () => {
    for (const name of Object.keys(ruleDataAdminContract) as ContractKey[]) {
      expect(Object.keys(ruleDataAdminContract[name]["~orpc"].errorMap ?? {}), name).toEqual(Object.keys(commonErrors));
    }
  });
});

describe("ruleDataAdminContract 输入边界", () => {
  it("list 入参 limit 越界拒绝（1..50）", () => {
    const listInput = ruleDataAdminContract.list["~orpc"].inputSchemas![0]!;
    expect(listInput["~standard"].validate({ limit: 0 }).issues).toBeDefined();
    expect(listInput["~standard"].validate({ limit: 51 }).issues).toBeDefined();
    expect(listInput["~standard"].validate({ limit: 20 }).issues).toBeUndefined();
  });

  it("remove 入参 reason 超长拒绝（≤256）", () => {
    const removeInput = ruleDataAdminContract.remove["~orpc"].inputSchemas![0]!;
    expect(removeInput["~standard"].validate({ id: "f-1", reason: "x".repeat(257) }).issues).toBeDefined();
    expect(removeInput["~standard"].validate({ id: "f-1", reason: "违规内容" }).issues).toBeUndefined();
  });

  it("preview/downloadUrl 入参 id 必填", () => {
    const previewInput = ruleDataAdminContract.preview["~orpc"].inputSchemas![0]!;
    const downloadInput = ruleDataAdminContract.downloadUrl["~orpc"].inputSchemas![0]!;
    expect(previewInput["~standard"].validate({}).issues).toBeDefined();
    expect(previewInput["~standard"].validate({ id: "f-1" }).issues).toBeUndefined();
    expect(downloadInput["~standard"].validate({}).issues).toBeDefined();
    expect(downloadInput["~standard"].validate({ id: "f-1" }).issues).toBeUndefined();
  });
});
