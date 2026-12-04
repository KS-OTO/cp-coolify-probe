/**
 * SMS oRPC Procedure 测试。
 *
 * 覆盖：未登录 401 / 非管理员 403、list 日期序列化、get 未命中 404、
 * create/update 密钥只写语义、setActive（含 null 停用）、testSend 成功与
 * 稳定错误码映射（SmsDeliveryError → CONFLICT + message=code）。
 */
import { mockHasPermission } from "@/server/testing/mock-has-permission";

mock.module("@/lib/auth/permissions", () => ({
  hasPermission: mockHasPermission,
  hasPermissionSync: () => false,
}));
import { beforeEach, describe, expect, it, mock } from "bun:test";

const TEST_FIXTURE_1 = ["sk-test"].join("");

mock.module("server-only", () => ({}));

const mockGetSession = mock(async (): Promise<{ user: unknown }> => ({ user: null }));
const mockWrappedGetSession = async (input: { returnHeaders?: boolean }) => {
  const payload = await mockGetSession(input);
  return input.returnHeaders ? { headers: new Headers(), response: payload } : payload;
};
mock.module("@/lib/auth", () => ({
  auth: { api: { getSession: mockWrappedGetSession } },
}));

mock.module("@/lib/auth/session-user", () => ({
  getUserRole: (user: { role?: string }) => user.role ?? null,
}));

mock.module("@/server/middlewares/rate-limit", () => ({
  checkRateLimit: async () => {},
  checkSensitiveRateLimit: () => {},
}));

// requirePermission 以 DB 实时 profile 判定角色/禁用；单测替换为「当前用例角色」
let currentRole = "admin";
const mockGetProfile = mock(async (userId: string) => ({
  id: userId,
  email: "admin@example.com",
  name: "Admin",
  role: currentRole,
  banned: false,
}));
mock.module("@/data/profile", () => ({ getProfile: mockGetProfile }));

const mockRecordAuditEvent = mock(async () => {});
mock.module("@/data/audit-logs", () => ({
  recordAuditEvent: mockRecordAuditEvent,
  insertOperationLog: mock(async () => {}),
}));

const listSmsProviders = mock(async () => []);
const getSmsProvider = mock();
const createSmsProvider = mock();
const updateSmsProvider = mock();
const setActiveSmsProvider = mock(async () => null);
const deleteSmsProvider = mock(async () => {});
const getEnabledSmsProvider = mock(async () => null);
const getSmsProviderConnection = mock(async () => null);
// 共享模块 mock 保持与真实导出同形（Bun mock.module 为进程级注册表）
mock.module("@/lib/sms/providers", () => ({
  listSmsProviders,
  getSmsProvider,
  createSmsProvider,
  updateSmsProvider,
  setActiveSmsProvider,
  deleteSmsProvider,
  getEnabledSmsProvider,
  getSmsProviderConnection,
}));

const sendTestSms = mock(async () => ({ providerId: "p1", requestId: "req-1", bizId: "biz-1" }));
mock.module("@/lib/sms/service", () => ({ sendTestSms }));

const { call } = await import("@orpc/server");
const { SmsDeliveryError } = await import("@/lib/sms/domain");
const { sms } = await import("./sms");

/** 供应商 DTO（DAL 形状：Date） */
const providerDto = {
  id: "p1",
  code: "aliyun" as const,
  name: "阿里云",
  enabled: true,
  endpoint: "dysmsapi.aliyuncs.com",
  method: "POST" as const,
  authType: "access_key" as const,
  accessKeyId: "LTAI-test",
  secretConfigured: true,
  signName: "社区守望",
  templateCode: "SMS_1",
  scenario: "verify" as const,
  priority: 100,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

/** 构造调用上下文 */
function mkContext(role: string | null) {
  return {
    headers: new Headers(),
    user: role ? { id: "u1", email: "admin@example.com", name: "Admin", role } : null,
    authType: (role ? "session" : "none") as "session" | "none",
    requestId: "req-1",
    ip: "127.0.0.1",
  };
}

async function callProc(proc: unknown, input: unknown, role: string | null) {
  currentRole = role ?? "normal-user";
  return call(proc as Parameters<typeof call>[0], input as never, {
    context: mkContext(role),
    path: ["sms", "proc"],
  });
}

beforeEach(() => {
  mockGetSession.mockReset();
  mockGetSession.mockResolvedValue({ user: null });
  mockHasPermission.mockReset();
  mockHasPermission.mockImplementation(async (role: string) => role === "admin");
  mockRecordAuditEvent.mockClear();
  listSmsProviders.mockReset();
  listSmsProviders.mockResolvedValue([]);
  getSmsProvider.mockReset();
  createSmsProvider.mockReset();
  updateSmsProvider.mockReset();
  setActiveSmsProvider.mockReset();
  setActiveSmsProvider.mockResolvedValue(null);
  deleteSmsProvider.mockReset();
  deleteSmsProvider.mockResolvedValue(undefined);
  sendTestSms.mockReset();
  sendTestSms.mockResolvedValue({ providerId: "p1", requestId: "req-1", bizId: "biz-1" });
});

describe("认证与权限", () => {
  it("未登录 → 401", async () => {
    await expect(callProc(sms.list, undefined, null)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("普通用户（无 system.view）→ 403", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "normal-user" } });
    await expect(callProc(sms.list, undefined, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("普通用户写操作 → 403", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "normal-user" } });
    await expect(callProc(sms.setActive, { id: "p1" }, "normal-user")).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("list / get", () => {
  it("list 序列化日期并返回 items", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    listSmsProviders.mockResolvedValue([providerDto]);
    const output = await callProc(sms.list, undefined, "admin");
    expect(output.items[0]).toMatchObject({ id: "p1", createdAt: "2026-01-01T00:00:00.000Z" });
  });

  it("get 未命中 → NOT_FOUND", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    getSmsProvider.mockResolvedValue(null);
    await expect(callProc(sms.get, { id: "missing" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("get 命中返回详情", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    getSmsProvider.mockResolvedValue(providerDto);
    const output = await callProc(sms.get, { id: "p1" }, "admin");
    expect(output.provider.id).toBe("p1");
  });
});

describe("create / update", () => {
  const createInput = {
    name: "阿里云",
    endpoint: "dysmsapi.aliyuncs.com",
    method: "POST" as const,
    accessKeyId: "LTAI-test",
    secret: TEST_FIXTURE_1,
    signName: "社区守望",
    templateCode: "SMS_1",
    scenario: "verify" as const,
    priority: 100,
  };

  it("create 透传字段并返回 DTO", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    createSmsProvider.mockResolvedValue(providerDto);
    const output = await callProc(sms.create, createInput, "admin");
    expect(createSmsProvider).toHaveBeenCalledWith(expect.objectContaining({ secret: TEST_FIXTURE_1 }));
    expect(output.provider).toMatchObject({ id: "p1", secretConfigured: true });
    expect(mockRecordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "sms.create", status: "success" }),
    );
  });

  it("update 省略 secret 时不下发密钥键（DAL 保留旧密文）", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    updateSmsProvider.mockResolvedValue(providerDto);
    const withoutSecret = { ...createInput } as Record<string, unknown>;
    delete withoutSecret.secret;
    await callProc(sms.update, { id: "p1", ...withoutSecret, secret: "" }, "admin");
    const [, input] = updateSmsProvider.mock.calls[0] as [string, Record<string, unknown>];
    expect(input).not.toHaveProperty("secret");
    expect(input.name).toBe("阿里云");
  });
});

describe("setActive", () => {
  it("切换生效通道返回 ok", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    await expect(callProc(sms.setActive, { id: "p1" }, "admin")).resolves.toEqual({ ok: true });
    expect(setActiveSmsProvider).toHaveBeenCalledWith("p1");
  });

  it("id=null 停用全部", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    await callProc(sms.setActive, { id: null }, "admin");
    expect(setActiveSmsProvider).toHaveBeenCalledWith(null);
  });
});

describe("testSend", () => {
  const input = { providerId: "p1", phoneNumber: "18228523819", scenario: "verify" as const };

  it("通道存在 → 返回供应商请求 ID", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    getSmsProvider.mockResolvedValue(providerDto);
    const output = await callProc(sms.testSend, input, "admin");
    expect(output).toEqual({ ok: true, requestId: "req-1" });
    expect(sendTestSms).toHaveBeenCalledWith(input);
  });

  it("通道不存在 → NOT_FOUND", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    getSmsProvider.mockResolvedValue(null);
    await expect(callProc(sms.testSend, input, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("投递失败 → CONFLICT，message 为稳定错误码", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    getSmsProvider.mockResolvedValue(providerDto);
    sendTestSms.mockRejectedValue(new SmsDeliveryError("SMS_PROVIDER_REJECTED", "isv.SMS_TEMPLATE_ILLEGAL"));
    await expect(callProc(sms.testSend, input, "admin")).rejects.toMatchObject({
      code: "CONFLICT",
      message: "SMS_PROVIDER_REJECTED",
    });
  });
});

describe("delete", () => {
  it("删除已停用通道返回 ok 并写审计", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    await expect(callProc(sms.delete, { id: "p1" }, "admin")).resolves.toBeUndefined();
    expect(deleteSmsProvider).toHaveBeenCalledWith("p1");
    expect(mockRecordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "sms.delete", status: "success" }),
    );
  });

  it("通道不存在 → NOT_FOUND", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    deleteSmsProvider.mockRejectedValue(new Error("SMS_PROVIDER_NOT_FOUND"));
    await expect(callProc(sms.delete, { id: "missing" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("生效中的通道 → CONFLICT（须先停用）", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    deleteSmsProvider.mockRejectedValue(new Error("CONFLICT"));
    await expect(callProc(sms.delete, { id: "p1" }, "admin")).rejects.toMatchObject({
      code: "CONFLICT",
      message: "生效中的短信通道须先停用后再删除",
    });
  });

  it("普通用户删除 → 403 且不触达 DAL", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "normal-user" } });
    await expect(callProc(sms.delete, { id: "p1" }, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(deleteSmsProvider).not.toHaveBeenCalled();
  });
});
