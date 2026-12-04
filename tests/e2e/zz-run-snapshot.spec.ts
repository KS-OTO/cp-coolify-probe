/**
 * run 结束时导出 E2E 数据快照（文件名以 zz- 保证同目录最后执行）。
 *
 * 默认保留模式（E2E_KEEP_DATA 默认 true）：把本 run 命名空间的用户、组织、
 * 会话/API Key 计数与 **login_logs / operation_logs** 落盘到
 * `test-results/e2e-data/<runId>.json`，供人工按测试数据审查需求实现。
 * `E2E_CLEANUP=1` 时此用例不做任何事。
 */
import { afterAll, describe } from "bun:test";

import { snapshotE2ERun } from "../shared/e2e-db";
import { E2E_KEEP_DATA } from "../shared/e2e-env";
import { e2eGate } from "./helpers";

const gate = await e2eGate();

describe("E2E run snapshot", () => {
  afterAll(async () => {
    if (!gate.ready || !E2E_KEEP_DATA) return;
    try {
      await snapshotE2ERun();
    } catch (error) {
      // 快照失败不改变测试结论，但必须可见
      console.warn("⚠️ E2E run snapshot 导出失败:", error);
    }
  });
});
