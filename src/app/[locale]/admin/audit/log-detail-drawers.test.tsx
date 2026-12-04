/**
 * 审计日志详情抽屉分组测试：独立页与用户详情卡共用同一字段分组。
 */
import { describe, expect, it } from "bun:test";

import type { LoginLogColumnsContent, LoginLogItem, OperationLogColumnsContent, OperationLogItem } from "./log-columns";
import { buildLoginGroups, buildOperationGroups } from "./log-detail-drawers";

const operationContent: OperationLogColumnsContent = {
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

const loginContent: LoginLogColumnsContent = {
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

const operationItem: OperationLogItem = {
  id: "o1",
  userId: "u1",
  userName: "Alice",
  operationType: "user.update",
  targetResource: "users",
  targetId: "u1",
  summary: "更新用户",
  ip: "127.0.0.1",
  requestId: "req-1",
  actorRole: "admin",
  status: "success",
  errorCode: null,
  metadata: { channel: "admin" },
  source: "orpc",
  createdAt: "2026-07-01T00:00:00.000Z",
};

const loginItem: LoginLogItem = {
  id: "l1",
  userId: "u1",
  email: "alice@example.com",
  ip: "127.0.0.1",
  userAgent: "Mozilla/5.0",
  result: "success",
  failReason: null,
  createdAt: "2026-07-01T00:00:00.000Z",
};

describe("log-detail-drawers", () => {
  it("操作日志分组：操作/目标/请求/载荷，字段与列定义同源", () => {
    const groups = buildOperationGroups(operationContent, formatDate);

    expect(groups.map((group) => group.title)).toEqual(["operation", "targetGroup", "request", "payload"]);
    expect(groups[0]?.fields.map((field) => field.label)).toEqual(["userId", "operator", "type", "status", "time"]);
    expect(groups[1]?.fields.map((field) => field.label)).toEqual(["target", "targetId"]);
    expect(groups[2]?.fields.map((field) => field.label)).toEqual([
      "ip",
      "requestId",
      "actorRole",
      "source",
      "errorCode",
    ]);
    expect(groups[3]?.fields.map((field) => field.label)).toEqual(["summary", "metadata"]);
  });

  it("操作日志分组可渲染行值（metadata 为 pre 形态）", () => {
    const groups = buildOperationGroups(operationContent, formatDate);

    expect(groups[0]?.fields[0]?.render?.(operationItem)).toBe("u1");
    const metadataField = groups[3]?.fields[1];
    expect(metadataField?.kind).toBe("pre");
    expect(String(metadataField?.render?.(operationItem))).toContain("channel");
  });

  it("登录日志分组：账号/客户端/结果，失败原因与时间在结果组", () => {
    const groups = buildLoginGroups(loginContent, formatDate);

    expect(groups.map((group) => group.title)).toEqual(["account", "client", "outcome"]);
    expect(groups[0]?.fields.map((field) => field.label)).toEqual(["userId", "email"]);
    expect(groups[1]?.fields.map((field) => field.label)).toEqual(["ip", "userAgent"]);
    expect(groups[2]?.fields.map((field) => field.label)).toEqual(["result", "failReason", "time"]);
  });

  it("登录日志结果/时间字段渲染成功与失败文案", () => {
    const groups = buildLoginGroups(loginContent, formatDate);
    const [resultField, , timeField] = groups[2]?.fields ?? [];

    expect(resultField?.render?.(loginItem)).toBeTruthy();
    expect(timeField?.render?.(loginItem)).toBe("2026/07/01 00:00");
    expect(resultField?.render?.({ ...loginItem, result: "failed", failReason: "bad password" })).toBeTruthy();
  });
});
