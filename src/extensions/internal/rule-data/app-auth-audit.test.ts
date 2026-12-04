/**
 * 默认审计：成功/失败落库、失败按 IP 采样、写失败不抛出。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const insertLoginLog = mock(async () => {});
const observeAuditWriteFailure = mock(() => {});
mock.module("@/data/audit-logs", () => ({ insertLoginLog, observeAuditWriteFailure }));

const { createDefaultAuditSink } = await import("./app-auth-audit");

beforeEach(() => {
  insertLoginLog.mockClear();
  insertLoginLog.mockImplementation(async () => {});
  observeAuditWriteFailure.mockClear();
});

describe("createDefaultAuditSink", () => {
  it("成功写 success；失败写 error + failReason", async () => {
    const audit = createDefaultAuditSink({ clientIp: "203.0.113.10", requestId: "r1" });
    await audit({ outcome: "success", code: "APP_AUTH_OK", userId: "u1" });
    await audit({ outcome: "error", code: "APP_AUTH_NO_TOKEN" });
    expect(insertLoginLog).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ result: "success", userId: "u1", requestId: "r1" }),
    );
    expect(insertLoginLog).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ result: "error", failReason: "APP_AUTH_NO_TOKEN" }),
    );
  });

  it("同一 IP 10s 内失败最多 5 条；成功不受采样限制", async () => {
    const audit = createDefaultAuditSink({ clientIp: "203.0.113.11" });
    for (let index = 0; index < 7; index += 1) {
      await audit({ outcome: "error", code: "APP_AUTH_NO_TOKEN" });
    }
    await audit({ outcome: "success", code: "APP_AUTH_OK", userId: "u1" });
    expect(insertLoginLog).toHaveBeenCalledTimes(6);
  });

  it("审计写失败被 observeAuditWriteFailure 吞掉", async () => {
    insertLoginLog.mockImplementationOnce(async () => {
      throw new Error("db down");
    });
    const audit = createDefaultAuditSink({ clientIp: "203.0.113.12" });
    await expect(audit({ outcome: "success", code: "APP_AUTH_OK" })).resolves.toBeUndefined();
    expect(observeAuditWriteFailure).toHaveBeenCalledWith("app-auth-audit:APP_AUTH_OK", expect.any(Error));
  });
});
