/**
 * 短信管理 Server Action 薄壳测试。
 *
 * 覆盖：表单校验（端点/号码/必填）、新建必须带密钥、更新留空保持密钥、
 * 生效切换（含 null）、测试发送、ORPCError → ActionResult 映射。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

const TEST_FIXTURE_1 = ["sk-test"].join("");
const TEST_FIXTURE_2 = ["new-secret"].join("");

const list = mock(async () => ({ items: [] }));
const create = mock(async () => ({ provider: { id: "p-new" } }));
const update = mock(async () => ({ provider: { id: "p1" } }));
const setActive = mock(async () => ({ ok: true }));
const testSend = mock(async () => ({ ok: true, requestId: "req-1" }));
const deleteProvider = mock(async () => ({ ok: true }));
mock.module("@/lib/api/orpc.server", () => ({
  serverClient: { sms: { list, create, update, setActive, testSend, delete: deleteProvider } },
}));

const { ORPCError } = await import("@orpc/server");
const {
  adminDeleteSmsProvider,
  adminListSmsProviders,
  adminSaveSmsProvider,
  adminSetActiveSmsProvider,
  adminTestSendSms,
} = await import("./sms-settings");

/** 合法表单（新建） */
const form = {
  name: "阿里云",
  endpoint: "dysmsapi.aliyuncs.com",
  method: "POST" as const,
  accessKeyId: "LTAI-test",
  secret: TEST_FIXTURE_1,
  signName: "社区守望",
  templateCode: "SMS_1",
  scenario: "verify" as const,
  priority: "100",
};

beforeEach(() => {
  list.mockReset();
  list.mockResolvedValue({ items: [] });
  create.mockReset();
  create.mockResolvedValue({ provider: { id: "p-new" } });
  update.mockReset();
  update.mockResolvedValue({ provider: { id: "p1" } });
  setActive.mockReset();
  setActive.mockResolvedValue({ ok: true });
  testSend.mockReset();
  testSend.mockResolvedValue({ ok: true, requestId: "req-1" });
  deleteProvider.mockReset();
  deleteProvider.mockResolvedValue({ ok: true });
});

describe("adminListSmsProviders", () => {
  it("返回列表", async () => {
    list.mockResolvedValue({ items: [{ id: "p1" }] });
    await expect(adminListSmsProviders()).resolves.toEqual({
      ok: true,
      data: [{ id: "p1" }],
    });
  });

  it("ORPCError → 通透错误码", async () => {
    list.mockRejectedValue(new ORPCError("FORBIDDEN", { message: "权限不足" }));
    await expect(adminListSmsProviders()).resolves.toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN" },
    });
  });

  it("未知异常 → INTERNAL_ERROR 模糊文案", async () => {
    list.mockRejectedValue(new Error("boom"));
    await expect(adminListSmsProviders()).resolves.toMatchObject({
      ok: false,
      error: { code: "INTERNAL_ERROR", message: "查询失败" },
    });
  });
});

describe("adminSaveSmsProvider", () => {
  it("新建：priority 字符串转数值并透传", async () => {
    const result = await adminSaveSmsProvider(form);
    expect(result.ok).toBe(true);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ priority: 100, secret: TEST_FIXTURE_1 }));
  });

  it("新建缺密钥 → 本地拒绝（不调用 procedure）", async () => {
    const result = await adminSaveSmsProvider({ ...form, secret: "" });
    expect(result).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } });
    expect(create).not.toHaveBeenCalled();
  });

  it("更新：secret 留空 → 不传 secret 键", async () => {
    const result = await adminSaveSmsProvider({ ...form, id: "p1", secret: "" });
    expect(result.ok).toBe(true);
    const payload = update.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload).not.toHaveProperty("secret");
    expect(payload.id).toBe("p1");
    expect(create).not.toHaveBeenCalled();
  });

  it("更新：填写 secret → 下发新密钥", async () => {
    await adminSaveSmsProvider({ ...form, id: "p1", secret: TEST_FIXTURE_2 });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ secret: TEST_FIXTURE_2 }));
  });

  it("端点含协议 → 校验失败", async () => {
    const result = await adminSaveSmsProvider({ ...form, endpoint: "https://x.y" });
    expect(result).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } });
  });

  it("必填缺失 → 校验失败", async () => {
    const result = await adminSaveSmsProvider({ ...form, name: "" });
    expect(result).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } });
  });
});

describe("adminSetActiveSmsProvider", () => {
  it("启用指定通道", async () => {
    await expect(adminSetActiveSmsProvider({ id: "p1" })).resolves.toMatchObject({ ok: true });
    expect(setActive).toHaveBeenCalledWith({ id: "p1" });
  });

  it("null 停用全部", async () => {
    await adminSetActiveSmsProvider({ id: null });
    expect(setActive).toHaveBeenCalledWith({ id: null });
  });

  it("非法入参 → VALIDATION_ERROR", async () => {
    await expect(adminSetActiveSmsProvider({ id: "" })).resolves.toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR" },
    });
    expect(setActive).not.toHaveBeenCalled();
  });
});

describe("adminTestSendSms", () => {
  it("透传通道/号码并返回请求 ID", async () => {
    const result = await adminTestSendSms({
      providerId: "p1",
      phoneNumber: "18228523819",
      scenario: "verify",
    });
    expect(result).toMatchObject({ ok: true, data: { requestId: "req-1" } });
    expect(testSend).toHaveBeenCalledWith({
      providerId: "p1",
      phoneNumber: "18228523819",
      scenario: "verify",
    });
  });

  it("号码过短 → 校验失败", async () => {
    await expect(adminTestSendSms({ providerId: "p1", phoneNumber: "123" })).resolves.toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR" },
    });
    expect(testSend).not.toHaveBeenCalled();
  });

  it("供应商拒绝（CONFLICT + 稳定码）原样上送", async () => {
    testSend.mockRejectedValue(new ORPCError("CONFLICT", { message: "SMS_PROVIDER_REJECTED" }));
    await expect(
      adminTestSendSms({ providerId: "p1", phoneNumber: "18228523819", scenario: "verify" }),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: "CONFLICT", message: "SMS_PROVIDER_REJECTED" },
    });
  });
});

describe("adminDeleteSmsProvider", () => {
  it("合法 ID → 调用 delete procedure", async () => {
    await expect(adminDeleteSmsProvider({ id: "p1" })).resolves.toMatchObject({ ok: true });
    expect(deleteProvider).toHaveBeenCalledWith({ id: "p1" });
  });

  it("缺少 ID / 空串 → VALIDATION_ERROR 且不调用 procedure", async () => {
    await expect(adminDeleteSmsProvider({})).resolves.toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR" },
    });
    await expect(adminDeleteSmsProvider({ id: "" })).resolves.toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR" },
    });
    expect(deleteProvider).not.toHaveBeenCalled();
  });

  it("生效中通道被拒（CONFLICT）时原样上送", async () => {
    deleteProvider.mockRejectedValue(new ORPCError("CONFLICT", { message: "生效中的短信通道须先停用后再删除" }));
    await expect(adminDeleteSmsProvider({ id: "p1" })).resolves.toMatchObject({
      ok: false,
      error: { code: "CONFLICT", message: "生效中的短信通道须先停用后再删除" },
    });
  });

  it("未知异常 → INTERNAL_ERROR 模糊文案", async () => {
    deleteProvider.mockRejectedValue(new Error("boom"));
    await expect(adminDeleteSmsProvider({ id: "p1" })).resolves.toMatchObject({
      ok: false,
      error: { code: "INTERNAL_ERROR", message: "删除失败" },
    });
  });
});
