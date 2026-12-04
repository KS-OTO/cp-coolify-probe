/**
 * network 契约单测（P2-04，APP API-49）：路由、双通道声明、错误映射与响应键。
 */
import "@orpc/openapi/extensions/route";
import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, expect, it } from "bun:test";

import { NETWORK_ERROR_STATUS_MAP, networkContract } from "./contracts";

/** 文档口径路由表 */
const ROUTE_TABLE = [
  ["getNetworkPolicy", "GET", "/api/v1/policies/{policyId}/network-policy", 200],
  ["putNetworkPolicy", "PUT", "/api/v1/policies/{policyId}/network-policy", 200],
] as const;

describe("networkContract（网络策略域，两端点）", () => {
  it("路由键恰为两端点", () => {
    expect(Object.keys(networkContract).toSorted()).toEqual(["getNetworkPolicy", "putNetworkPolicy"]);
  });

  it("method/path/successStatus 与 APP API-49 一致", () => {
    for (const [name, method, path, successStatus] of ROUTE_TABLE) {
      const meta = getOpenAPIMeta(networkContract[name]);
      expect(meta?.method, name).toBe(method);
      expect(meta?.path, name).toBe(path);
      expect(meta?.successStatus, name).toBe(successStatus);
      expect(meta?.tags, name).toEqual(["network-policy"]);
    }
  });

  it("GET 双通道、PUT 仅账号 JWT", () => {
    const getSpec = getOpenAPIMeta(networkContract.getNetworkPolicy)?.spec as
      | ((current: object) => { security: unknown })
      | undefined;
    expect(getSpec?.({})?.security).toEqual([{ deviceTokenAuth: [] }, { appJwtAuth: [] }]);
    const putSpec = getOpenAPIMeta(networkContract.putNetworkPolicy)?.spec as
      | ((current: object) => { security: unknown })
      | undefined;
    expect(putSpec?.({})?.security).toEqual([{ appJwtAuth: [] }]);
  });

  it("每端点 description ≥20 字符、summary 非空（OpenAPI 门禁）", () => {
    for (const [name, contract] of Object.entries(networkContract)) {
      const meta = getOpenAPIMeta(contract);
      expect(meta?.description?.length ?? 0, name).toBeGreaterThanOrEqual(20);
      expect(meta?.summary?.length ?? 0, name).toBeGreaterThan(0);
    }
  });

  it("错误码 → HTTP 状态映射（`EC-69` 强更 426）", () => {
    expect(NETWORK_ERROR_STATUS_MAP).toEqual({
      "EC-03": 401,
      "EC-29": 403,
      "EC-55": 422,
      "EC-64": 422,
      "EC-66": 422,
      "EC-69": 426,
      "EC-82": 409,
      "EC-98": 409,
      RATE_LIMITED: 429,
    });
  });
});
