/**
 * 统计域路由单测（P3-01/P3-02）：端点键与错误映射再导出。
 *
 * 挂载点从本模块取 router 与 `STATS_ERROR_STATUS_MAP`，任一处漏导出都会
 * 让 `/api/v1/stats/**` 落到 500 兜底，故锁死两者。
 */
import { describe, expect, it } from "bun:test";

import { STATS_ERROR_STATUS_MAP as CONTRACT_MAP } from "./contracts";
import { STATS_ERROR_STATUS_MAP, statsRouter } from "./router";

describe("stats 路由", () => {
  it("导出四端点（上行边界 · 上传 · 查询 · 删桶）", () => {
    expect(Object.keys(statsRouter).toSorted()).toEqual([
      "logUplink",
      "purgeAggregate",
      "queryAggregate",
      "uploadAggregate",
    ]);
  });

  it("错误映射与 contracts 同源", () => {
    expect(STATS_ERROR_STATUS_MAP).toBe(CONTRACT_MAP);
    expect(Object.keys(STATS_ERROR_STATUS_MAP)).toContain("EC-67");
  });
});
