import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, it, expect } from "bun:test";

import {
  auditContract,
  auditDetailSchema,
  loginLogListQuerySchema,
  loginLogSchema,
  operationLogListOutputSchema,
  operationLogListQuerySchema,
  operationLogSchema,
} from "./audit";

const isoDate = "2026-01-01T00:00:00.000Z";

const validLoginLog = {
  id: "log1",
  userId: "u1",
  email: "alice@example.com",
  ip: "127.0.0.1",
  userAgent: "bun-test",
  result: "success",
  failReason: null,
  createdAt: isoDate,
};

const validOperationLog = {
  id: "op1",
  userId: "u1",
  userName: "Alice",
  operationType: "role.create",
  targetResource: "role",
  targetId: "u2",
  summary: "创建用户",
  ip: "127.0.0.1",
  requestId: "3f2a4c1e-9b8d-4e7f-a6c5-0d1e2f3a4b5c",
  actorRole: "admin",
  status: "success",
  errorCode: null,
  metadata: null,
  source: "orpc",
  createdAt: isoDate,
};

describe("auditContract 结构", () => {
  it("包含 loginLogs / operationLogs / get 三个路由", () => {
    expect(auditContract.loginLogs).toBeDefined();
    expect(auditContract.operationLogs).toBeDefined();
    expect(auditContract.get).toBeDefined();
  });

  it("loginLogs 路由为 GET /audit/login-logs", () => {
    expect(getOpenAPIMeta(auditContract.loginLogs)?.method).toBe("GET");
    expect(getOpenAPIMeta(auditContract.loginLogs)?.path).toBe("/audit/login-logs");
  });

  it("get 路由为 GET /audit/{id}（P1-6 修复）", () => {
    expect(getOpenAPIMeta(auditContract.get)?.method).toBe("GET");
    expect(getOpenAPIMeta(auditContract.get)?.path).toBe("/audit/{id}");
  });
});

describe("auditDetailSchema（详情 DTO，P1-6）", () => {
  const validDetail = {
    id: "log1",
    type: "login",
    userId: "u1",
    userName: null,
    email: "alice@example.com",
    ip: "127.0.0.1",
    userAgent: "bun-test",
    result: "success",
    failReason: null,
    operationType: null,
    targetResource: null,
    targetId: null,
    summary: null,
    createdAt: isoDate,
  };

  it("接受合法详情（type=login）", () => {
    expect(auditDetailSchema.parse(validDetail).type).toBe("login");
  });

  it("type 枚举外拒绝", () => {
    expect(auditDetailSchema.safeParse({ ...validDetail, type: "other" }).success).toBe(false);
  });
});

describe("loginLogSchema（登录日志 DTO）", () => {
  it("接受合法日志", () => {
    expect(loginLogSchema.parse(validLoginLog).result).toBe("success");
  });

  it("result 枚举外拒绝", () => {
    expect(loginLogSchema.safeParse({ ...validLoginLog, result: "failed" }).success).toBe(false);
  });
});

describe("operationLogSchema（操作日志 DTO）", () => {
  it("接受新词表与历史 CRUD 值（读侧不丢历史行）", () => {
    expect(operationLogSchema.parse(validOperationLog).operationType).toBe("role.create");
    expect(operationLogSchema.parse({ ...validOperationLog, operationType: "CREATE" }).operationType).toBe("CREATE");
  });

  it("operationType 空串/超 64 字符拒绝", () => {
    expect(operationLogSchema.safeParse({ ...validOperationLog, operationType: "" }).success).toBe(false);
    expect(operationLogSchema.safeParse({ ...validOperationLog, operationType: "x".repeat(65) }).success).toBe(false);
  });

  it("status 枚举外拒绝（success/error）", () => {
    expect(operationLogSchema.safeParse({ ...validOperationLog, status: "failed" }).success).toBe(false);
  });
});

describe("loginLogListQuerySchema（登录日志查询）", () => {
  it("接受可选筛选：userId/result/startDate/endDate/ip", () => {
    const parsed = loginLogListQuerySchema.parse({
      page: "2",
      userId: "u1",
      result: "error",
      startDate: isoDate,
      endDate: isoDate,
      ip: "127.0.0.1",
    });
    expect(parsed).toMatchObject({ page: 2, userId: "u1", result: "error" });
  });

  it("result 枚举外拒绝", () => {
    expect(loginLogListQuerySchema.safeParse({ result: "warning" }).success).toBe(false);
  });

  it("startDate 非 ISO 拒绝", () => {
    expect(loginLogListQuerySchema.safeParse({ startDate: "昨天" }).success).toBe(false);
  });
});

describe("operationLogListQuerySchema（操作日志查询）", () => {
  it("接受可选筛选：operationType（自由词表）/userId/resource", () => {
    const parsed = operationLogListQuerySchema.parse({
      operationType: "user.update",
      userId: "u1",
      resource: "roles",
    });
    expect(parsed).toMatchObject({ operationType: "user.update", resource: "roles" });
  });

  it("operationType 空串拒绝（1..64 字符）", () => {
    expect(operationLogListQuerySchema.safeParse({ operationType: "" }).success).toBe(false);
  });

  it("历史 CRUD 值仍可筛选（向后兼容）", () => {
    expect(operationLogListQuerySchema.parse({ operationType: "DELETE" }).operationType).toBe("DELETE");
  });
});

describe("operationLogListOutputSchema（操作日志分页响应）", () => {
  it("携带 distinctTypes（管理端下拉数据源）", () => {
    const parsed = operationLogListOutputSchema.parse({
      items: [validOperationLog],
      total: 1,
      page: 1,
      pageSize: 20,
      distinctTypes: ["CREATE", "role.create"],
    });
    expect(parsed.distinctTypes).toEqual(["CREATE", "role.create"]);
  });

  it("缺少 distinctTypes → 拒绝（契约必返）", () => {
    expect(
      operationLogListOutputSchema.safeParse({
        items: [],
        total: 0,
        page: 1,
        pageSize: 20,
      }).success,
    ).toBe(false);
  });
});
