/**
 * 统计域契约单测（P3-01）：路由表、设备令牌 security、错误映射。
 *
 * `.route()` 需要显式注册 side-effect 扩展（与 devices/rule-data 同款）。
 */
import "@orpc/openapi/extensions/route";
import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, expect, it } from "bun:test";

import { SECURITY_DEVICE_TOKEN } from "@/extensions/internal/rule-data/openapi-base";

import { STATS_ERROR_CODES, STATS_ERROR_STATUS_MAP, statsContract } from "./contracts";

/** 文档口径路由表 */
const ROUTE_TABLE = [
  ["logUplink", "GET", "/api/v1/privacy/log-uplink", 200],
  ["uploadAggregate", "POST", "/api/v1/stats/aggregate", 200],
] as const;

describe("statsContract（上行边界 + 聚合上传）", () => {
  it("路由键恰为两端点", () => {
    expect(Object.keys(statsContract).toSorted()).toEqual(["logUplink", "uploadAggregate"]);
  });

  it("method/path/successStatus/tags 与 APP API-71/API-72 一致", () => {
    for (const [name, method, path, successStatus] of ROUTE_TABLE) {
      const meta = getOpenAPIMeta(statsContract[name]);
      expect(meta?.method, name).toBe(method);
      expect(meta?.path, name).toBe(path);
      expect(meta?.successStatus, name).toBe(successStatus);
      expect(meta?.tags, name).toEqual(["stats"]);
    }
  });

  it("两端点都声明设备令牌通道（dst_），不声明账号 JWT", () => {
    for (const [name] of ROUTE_TABLE) {
      const meta = getOpenAPIMeta(statsContract[name]);
      const spec = meta?.spec as ((current: object) => { security: unknown }) | undefined;
      expect(spec?.({})?.security, name).toEqual([{ [SECURITY_DEVICE_TOKEN]: [] }]);
    }
  });

  it("description ≥20 字符、summary 非空（OpenAPI 门禁）", () => {
    for (const [name, contract] of Object.entries(statsContract)) {
      const meta = getOpenAPIMeta(contract);
      expect(meta?.description?.length ?? 0, name).toBeGreaterThanOrEqual(20);
      expect(meta?.summary?.length ?? 0, name).toBeGreaterThan(0);
    }
  });

  it("错误码 → HTTP 状态为冻结口径（含 EC-54 400 / EC-55 422 / EC-76 413 / EC-77 422 / EC-94 503）", () => {
    expect(STATS_ERROR_STATUS_MAP).toEqual({
      [STATS_ERROR_CODES.notAuthenticated]: 401,
      [STATS_ERROR_CODES.unauthorized]: 401,
      [STATS_ERROR_CODES.forbidden]: 403,
      [STATS_ERROR_CODES.consentRequired]: 403,
      [STATS_ERROR_CODES.malformed]: 400,
      [STATS_ERROR_CODES.paramInvalid]: 422,
      [STATS_ERROR_CODES.bucketInvalid]: 422,
      [STATS_ERROR_CODES.rangeInvalid]: 422,
      [STATS_ERROR_CODES.tooLarge]: 413,
      [STATS_ERROR_CODES.replay]: 409,
      [STATS_ERROR_CODES.purgeInProgress]: 409,
      [STATS_ERROR_CODES.upgradeRequired]: 426,
      [STATS_ERROR_CODES.maintenance]: 503,
      [STATS_ERROR_CODES.rateLimited]: 429,
      [STATS_ERROR_CODES.unavailable]: 503,
      [STATS_ERROR_CODES.purgeFailed]: 503,
    });
    expect(STATS_ERROR_CODES.rateLimited).toBe("RATE_LIMITED");
  });
});
