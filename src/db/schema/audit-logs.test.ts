/**
 * 用户故事：系统需要 login_logs 和 operation_logs 表记录审计日志。
 */
import { describe, it, expect } from "bun:test";

import { loginLogs, operationLogs } from "@/db/schema/audit-logs";

describe("audit-logs Schema", () => {
  it("应导出 loginLogs 表定义", () => {
    expect(loginLogs).toBeDefined();
  });
  it("应导出 operationLogs 表定义", () => {
    expect(operationLogs).toBeDefined();
  });
  it("两张表应为不同对象", () => {
    expect(loginLogs).not.toBe(operationLogs);
  });
});
