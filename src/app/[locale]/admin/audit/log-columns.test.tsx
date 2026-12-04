import type { ReactElement } from "react";

/**
 * 审计日志列定义共享层测试：独立页与用户详情卡共用同一套字段顺序与取数口径。
 */
import { describe, expect, it, mock } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

/** Server Action 返回信封（仅测试断言用） */
type ActionEnvelope = { ok: boolean; data?: unknown; error?: { message?: string } | null };

const loginAction = mock(async (_input: unknown): Promise<ActionEnvelope> => ({
  ok: true,
  data: { items: [], total: 0 },
}));
const operationAction = mock(async (_input: unknown): Promise<ActionEnvelope> => ({
  ok: true,
  data: { items: [], total: 0 },
}));
const toastError = mock((_message: string) => {});

mock.module("@/actions/audit", () => ({
  adminListLoginLogs: loginAction,
  adminListOperationLogs: operationAction,
}));
mock.module("sonner", () => ({ toast: { error: toastError, success: mock(() => {}) } }));

const { buildLoginLogColumns, buildOperationLogColumns, fetchLoginLogs, fetchOperationLogs } =
  await import("./log-columns");

const operationContent = {
  colUserId: "userId",
  colOperator: "operator",
  colType: "type",
  colStatus: "status",
  colTarget: "target",
  colSummary: "summary",
  colIp: "ip",
  colTime: "time",
  statusSuccess: "success",
  statusError: "error",
  groupOperation: "operation",
  groupTarget: "targetGroup",
  groupRequest: "request",
  groupPayload: "payload",
  colTargetId: "targetId",
  colRequestId: "requestId",
  colActorRole: "actorRole",
  colSource: "source",
  colErrorCode: "errorCode",
  colMetadata: "metadata",
};

const loginContent = {
  colUserId: "userId",
  colEmail: "email",
  colIp: "ip",
  colUserAgent: "userAgent",
  colResult: "result",
  resultSuccess: "success",
  resultFailed: "failed",
  colFailReason: "failReason",
  colTime: "time",
  groupAccount: "account",
  groupClient: "client",
  groupOutcome: "outcome",
};

const formatDate = (() => "2026/07/01 00:00") as never;
const noop = () => {};

describe("log-columns", () => {
  it("操作日志列顺序固定（userId/操作人/类型/状态/目标/摘要/IP/时间/详情）", () => {
    const columns = buildOperationLogColumns({
      content: operationContent,
      formatDate,
      detailLabel: "detail",
      onDetail: noop,
    });

    expect(columns.map((column) => column.key)).toEqual([
      "userId",
      "userName",
      "type",
      "status",
      "targetResource",
      "summary",
      "ip",
      "time",
      "detail",
    ]);
  });

  it("登录日志列顺序固定（userId/邮箱/IP/User-Agent/结果/失败原因/时间/详情）", () => {
    const columns = buildLoginLogColumns({
      content: loginContent,
      formatDate,
      detailLabel: "detail",
      onDetail: noop,
    });

    expect(columns.map((column) => column.key)).toEqual([
      "userId",
      "email",
      "ip",
      "userAgent",
      "result",
      "failReason",
      "time",
      "detail",
    ]);
  });

  it("P2-16：类型列经 actionLabel 渲染标签，缺省回退原始动作串", () => {
    const row = {
      id: "op1",
      userId: "u1",
      userName: "alice",
      operationType: "user.update",
      targetResource: "user",
      targetId: "u1",
      summary: null,
      ip: "1.1.1.1",
      requestId: null,
      actorRole: "admin",
      status: "success",
      errorCode: null,
      metadata: null,
      source: null,
      createdAt: "2026-07-01T00:00:00.000Z",
    } as const;
    const typeCell = (actionLabel?: (action: string) => string) => {
      const columns = buildOperationLogColumns({
        content: operationContent,
        formatDate,
        detailLabel: "detail",
        onDetail: noop,
        actionLabel,
      });
      const column = columns.find((item) => item.key === "type");
      return renderToStaticMarkup(column?.render?.(row as never) as ReactElement);
    };
    expect(typeCell((action) => `标签(${action})`)).toContain("标签(user.update)");
    expect(typeCell()).toContain("user.update");
  });

  it("取数：userId 非空时透传，非法值占位不进入请求", async () => {
    loginAction.mockClear();
    await fetchLoginLogs(2, "u1", "查询失败", 5);
    expect(loginAction).toHaveBeenCalledWith({ page: 2, pageSize: 5, userId: "u1" });

    operationAction.mockClear();
    await fetchOperationLogs(1, "", "查询失败", 10);
    expect(operationAction).toHaveBeenCalledWith({ page: 1, pageSize: 10, userId: undefined });
  });

  it("取数失败：toast 服务端文案并返回 null", async () => {
    toastError.mockClear();
    loginAction.mockResolvedValueOnce({ ok: false, error: { message: "boom" } });
    const result = await fetchLoginLogs(1, "u1", "查询失败");

    expect(result).toBeNull();
    expect(toastError).toHaveBeenCalledWith("boom");
  });
});
