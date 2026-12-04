/**
 * 短信域纯逻辑测试：场景白名单、手机号规范化/校验/脱敏、阿里云错误码映射、
 * 模板参数序列化。
 */
import { describe, expect, it } from "bun:test";

import {
  buildTemplateParam,
  isSmsScenario,
  isValidPhoneNumber,
  mapAliyunErrorCode,
  maskPhoneNumber,
  normalizePhoneNumber,
  SmsDeliveryError,
  smsScenarioValues,
} from "./domain";

describe("场景白名单", () => {
  it("固定为 login/verify/change-phone/reset", () => {
    expect([...smsScenarioValues]).toEqual(["login", "verify", "change-phone", "reset"]);
  });

  it("只接受白名单值", () => {
    expect(isSmsScenario("verify")).toBe(true);
    expect(isSmsScenario("change-phone")).toBe(true);
    expect(isSmsScenario("signup")).toBe(false);
    expect(isSmsScenario(null)).toBe(false);
  });
});

describe("normalizePhoneNumber", () => {
  it("去除空格、连字符、括号与 + 前缀，并剥离 +86 国家码", () => {
    expect(normalizePhoneNumber("+86 182-2852-3819")).toBe("18228523819");
    expect(normalizePhoneNumber("8618228523819")).toBe("18228523819");
    expect(normalizePhoneNumber("008618228523819")).toBe("18228523819");
    expect(normalizePhoneNumber("(182) 2852 3819")).toBe("18228523819");
  });

  it("过短/过长/含字母均拒绝", () => {
    expect(normalizePhoneNumber("123")).toBeNull();
    expect(normalizePhoneNumber("1234567890123456")).toBeNull();
    expect(normalizePhoneNumber("18228abc19")).toBeNull();
    expect(normalizePhoneNumber("")).toBeNull();
  });
});

describe("isValidPhoneNumber", () => {
  it("接受 11 位大陆手机号（含 +86 前缀）", () => {
    expect(isValidPhoneNumber("18228523819")).toBe(true);
    expect(isValidPhoneNumber("+86 182 2852 3819")).toBe(true);
  });

  it("拒绝 12/13 开头、10 位、境外号码", () => {
    expect(isValidPhoneNumber("12228523819")).toBe(false);
    expect(isValidPhoneNumber("1822852381")).toBe(false);
    expect(isValidPhoneNumber("85212345678")).toBe(false);
  });
});

describe("maskPhoneNumber", () => {
  it("保留前 3 后 4，其余打码", () => {
    expect(maskPhoneNumber("18228523819")).toBe("182****3819");
    expect(maskPhoneNumber("+86 182 2852 3819")).toBe("182****3819");
  });

  it("过短返回 ***（不泄露任何位）", () => {
    expect(maskPhoneNumber("12345")).toBe("***");
  });
});

describe("mapAliyunErrorCode", () => {
  it("限流类 → SMS_RATE_LIMITED", () => {
    expect(mapAliyunErrorCode("isv.BUSINESS_LIMIT_CONTROL")).toBe("SMS_RATE_LIMITED");
    expect(mapAliyunErrorCode("Throttling.User")).toBe("SMS_RATE_LIMITED");
  });

  it("号码非法类 → SMS_INVALID_PHONE", () => {
    expect(mapAliyunErrorCode("isv.MOBILE_NUMBER_ILLEGAL")).toBe("SMS_INVALID_PHONE");
    expect(mapAliyunErrorCode("isv.MOBILE_COUNT_OVER_LIMIT")).toBe("SMS_INVALID_PHONE");
  });

  it("签名/模板/账户类 → SMS_PROVIDER_REJECTED", () => {
    expect(mapAliyunErrorCode("isv.SMS_SIGNATURE_ILLEGAL")).toBe("SMS_PROVIDER_REJECTED");
    expect(mapAliyunErrorCode("isv.SMS_TEMPLATE_ILLEGAL")).toBe("SMS_PROVIDER_REJECTED");
    expect(mapAliyunErrorCode("isv.AMOUNT_NOT_ENOUGH")).toBe("SMS_PROVIDER_REJECTED");
  });

  it("服务不可用 → SMS_NETWORK_FAILED", () => {
    expect(mapAliyunErrorCode("ServiceUnavailable")).toBe("SMS_NETWORK_FAILED");
  });

  it("未知码回落 SMS_PROVIDER_REJECTED（不泄露原始码到文案层）", () => {
    expect(mapAliyunErrorCode("isv.something_new")).toBe("SMS_PROVIDER_REJECTED");
    expect(mapAliyunErrorCode("")).toBe("SMS_PROVIDER_REJECTED");
  });
});

describe("buildTemplateParam", () => {
  it("输出阿里云模板参数 JSON", () => {
    expect(buildTemplateParam("123456")).toBe('{"code":"123456"}');
  });
});

describe("SmsDeliveryError", () => {
  it("携带稳定码与供应商原始码", () => {
    const error = new SmsDeliveryError("SMS_RATE_LIMITED", "isv.BUSINESS_LIMIT_CONTROL");
    expect(error.code).toBe("SMS_RATE_LIMITED");
    expect(error.providerCode).toBe("isv.BUSINESS_LIMIT_CONTROL");
    expect(error.name).toBe("SmsDeliveryError");
    expect(error instanceof Error).toBe(true);
  });
});
