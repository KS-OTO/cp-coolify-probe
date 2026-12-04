/**
 * 短信发送服务测试（mock 通道读取与阿里云发送器，零网络）。
 *
 * 覆盖：场景/号码校验、无生效通道、端点校验、发送成功返回通道 ID 与供应商
 * 请求 ID、失败日志不含手机号/验证码、插件闭包按次读配置、测试发送按 ID 直发。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const getEnabledSmsProvider = mock();
const getSmsProviderConnection = mock();
// 共享模块 mock 保持与真实导出同形（Bun mock.module 为进程级注册表）
mock.module("./providers", () => ({
  getEnabledSmsProvider,
  getSmsProviderConnection,
  listSmsProviders: mock(async () => []),
  getSmsProvider: mock(async () => null),
  createSmsProvider: mock(async () => null),
  updateSmsProvider: mock(async () => null),
  setActiveSmsProvider: mock(async () => null),
}));

const assertSmsEndpoint = mock(async (endpoint: string) => endpoint);
const sendAliyunSms = mock(async () => ({ requestId: "req-1", bizId: "biz-1" }));
mock.module("./aliyun", () => ({ assertSmsEndpoint, sendAliyunSms }));

const { buildSendOtp, sendSmsOtp, sendSmsViaProvider, sendTestSms } = await import("./service");

/** 已解密通道（含密钥明文，仅测试内存） */
const provider = {
  id: "p1",
  code: "aliyun" as const,
  endpoint: "dysmsapi.aliyuncs.com",
  method: "POST" as const,
  accessKeyId: "LTAI-test",
  accessKeySecret: "sk-test",
  signName: "社区守望",
  templateCode: "SMS_1",
  scenario: "verify" as const,
};

const PHONE = "18228523819";

beforeEach(() => {
  getEnabledSmsProvider.mockReset();
  getSmsProviderConnection.mockReset();
  assertSmsEndpoint.mockClear();
  sendAliyunSms.mockClear();
  getEnabledSmsProvider.mockResolvedValue(provider);
  assertSmsEndpoint.mockImplementation(async (endpoint: string) => endpoint);
  sendAliyunSms.mockResolvedValue({ requestId: "req-1", bizId: "biz-1" });
});

describe("sendSmsOtp", () => {
  it("成功：规范化号码并透传签名/模板/凭据", async () => {
    const result = await sendSmsOtp({ phoneNumber: "+86 182 2852 3819", code: "123456" });
    expect(result).toEqual({ providerId: "p1", requestId: "req-1", bizId: "biz-1" });
    expect(sendAliyunSms).toHaveBeenCalledWith(
      expect.objectContaining({
        phoneNumber: PHONE,
        signName: "社区守望",
        templateCode: "SMS_1",
        code: "123456",
        endpoint: "dysmsapi.aliyuncs.com",
        method: "POST",
        credentials: { accessKeyId: "LTAI-test", accessKeySecret: "sk-test" },
      }),
    );
  });

  it("无生效通道 → SMS_NO_ACTIVE_PROVIDER", async () => {
    getEnabledSmsProvider.mockResolvedValue(null);
    await expect(sendSmsOtp({ phoneNumber: PHONE, code: "123456" })).rejects.toMatchObject({
      code: "SMS_NO_ACTIVE_PROVIDER",
    });
    expect(sendAliyunSms).not.toHaveBeenCalled();
  });

  it("号码非法 → SMS_INVALID_PHONE（不读通道）", async () => {
    await expect(sendSmsOtp({ phoneNumber: "12345", code: "123456" })).rejects.toMatchObject({
      code: "SMS_INVALID_PHONE",
    });
    expect(getEnabledSmsProvider).not.toHaveBeenCalled();
  });

  it("场景不在白名单 → SMS_SCENARIO_INVALID", async () => {
    await expect(sendSmsOtp({ phoneNumber: PHONE, code: "123456", scenario: "signup" as never })).rejects.toMatchObject(
      { code: "SMS_SCENARIO_INVALID" },
    );
  });

  it("端点校验失败错误码原样上抛", async () => {
    const { SmsDeliveryError } = await import("./domain");
    assertSmsEndpoint.mockRejectedValueOnce(new SmsDeliveryError("SMS_ENDPOINT_INVALID"));
    await expect(sendSmsOtp({ phoneNumber: PHONE, code: "123456" })).rejects.toMatchObject({
      code: "SMS_ENDPOINT_INVALID",
    });
  });

  it("通道读取失败（解密失败）记录脱敏日志并上抛", async () => {
    const { SmsDeliveryError } = await import("./domain");
    const errorSpy = mock(() => {});
    const original = console.error;
    console.error = errorSpy as unknown as typeof console.error;
    getEnabledSmsProvider.mockRejectedValueOnce(new SmsDeliveryError("SMS_CREDENTIAL_DECRYPT_FAILED"));
    try {
      await expect(sendSmsOtp({ phoneNumber: PHONE, code: "123456" })).rejects.toMatchObject({
        code: "SMS_CREDENTIAL_DECRYPT_FAILED",
      });
      const logged = JSON.stringify(errorSpy.mock.calls);
      expect(logged).toContain("SMS_CREDENTIAL_DECRYPT_FAILED");
      // 日志绝不包含手机号/验证码
      expect(logged).not.toContain(PHONE);
      expect(logged).not.toContain("123456");
    } finally {
      console.error = original;
    }
  });

  it("供应商错误透传稳定码并记录原文（日志不得含号码）", async () => {
    const { SmsDeliveryError } = await import("./domain");
    const errorSpy = mock(() => {});
    const original = console.error;
    console.error = errorSpy as unknown as typeof console.error;
    sendAliyunSms.mockRejectedValueOnce(new SmsDeliveryError("SMS_PROVIDER_REJECTED", "isv.SMS_TEMPLATE_ILLEGAL"));
    try {
      await expect(sendSmsOtp({ phoneNumber: PHONE, code: "123456" })).rejects.toMatchObject({
        code: "SMS_PROVIDER_REJECTED",
      });
      const logged = JSON.stringify(errorSpy.mock.calls);
      expect(logged).toContain("isv.SMS_TEMPLATE_ILLEGAL");
      expect(logged).not.toContain(PHONE);
    } finally {
      console.error = original;
    }
  });
});

describe("sendSmsViaProvider", () => {
  it("直接使用传入通道（不读启用配置）", async () => {
    await sendSmsViaProvider(provider, { phoneNumber: PHONE, code: "654321" });
    expect(getEnabledSmsProvider).not.toHaveBeenCalled();
    expect(sendAliyunSms).toHaveBeenCalledTimes(1);
  });
});

describe("buildSendOtp（插件闭包）", () => {
  it("每次调用重新读取通道配置", async () => {
    const sendOtp = buildSendOtp();
    await sendOtp({ phoneNumber: PHONE, code: "111111" });
    await sendOtp({ phoneNumber: PHONE, code: "222222" });
    expect(getEnabledSmsProvider).toHaveBeenCalledTimes(2);
    expect(sendAliyunSms).toHaveBeenCalledTimes(2);
  });

  it("场景参数透传（change-phone）", async () => {
    const sendOtp = buildSendOtp("change-phone");
    await sendOtp({ phoneNumber: PHONE, code: "111111" });
    expect(sendAliyunSms).toHaveBeenCalledTimes(1);
  });
});

describe("sendTestSms", () => {
  it("按通道 ID 直发，验证码为 6 位数字", async () => {
    getSmsProviderConnection.mockResolvedValue(provider);
    const result = await sendTestSms({ providerId: "p1", phoneNumber: PHONE });
    expect(result.providerId).toBe("p1");
    const call = sendAliyunSms.mock.calls[0]?.[0] as { code: string } | undefined;
    expect(call?.code).toMatch(/^\d{6}$/);
  });

  it("通道不存在 → SMS_PROVIDER_NOT_FOUND", async () => {
    getSmsProviderConnection.mockResolvedValue(null);
    await expect(sendTestSms({ providerId: "missing", phoneNumber: PHONE })).rejects.toMatchObject({
      code: "SMS_PROVIDER_NOT_FOUND",
    });
  });
});
