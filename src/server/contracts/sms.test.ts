/**
 * SMS oRPC 契约测试：路由形状、输入校验（端点/场景/密钥只写）、输出 Schema。
 */
import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, expect, it } from "bun:test";

import {
  smsProviderCreateInputSchema,
  smsProviderSchema,
  smsProviderUpdateInputSchema,
  smsTestSendInputSchema,
  smsContract,
} from "./sms";

const TEST_FIXTURE_1 = ["sk-test"].join("");

/** 合法 DTO（契约输出形状） */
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
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("smsContract 路由", () => {
  it("七条操作齐备且方法/路径固定", () => {
    expect(getOpenAPIMeta(smsContract.list)).toMatchObject({
      method: "GET",
      path: "/system/sms/providers",
    });
    expect(getOpenAPIMeta(smsContract.get)).toMatchObject({
      method: "GET",
      path: "/system/sms/providers/{id}",
    });
    expect(getOpenAPIMeta(smsContract.create)).toMatchObject({
      method: "POST",
      path: "/system/sms/providers",
    });
    expect(getOpenAPIMeta(smsContract.update)).toMatchObject({
      method: "PATCH",
      path: "/system/sms/providers/{id}",
    });
    expect(getOpenAPIMeta(smsContract.setActive)).toMatchObject({
      method: "PUT",
      path: "/system/sms/providers/active",
    });
    expect(getOpenAPIMeta(smsContract.testSend)).toMatchObject({
      method: "POST",
      path: "/system/sms/providers/test-send",
    });
    expect(getOpenAPIMeta(smsContract.delete)).toMatchObject({
      method: "DELETE",
      path: "/system/sms/providers/{id}",
    });
  });

  it("每个操作都有非空 summary 与 ≥20 字描述（契约门禁）", () => {
    for (const operation of Object.values(smsContract)) {
      const meta = getOpenAPIMeta(operation);
      expect(typeof meta?.summary).toBe("string");
      expect((meta?.description ?? "").length).toBeGreaterThanOrEqual(20);
    }
  });
});

describe("smsProviderSchema", () => {
  it("接受合法 DTO", () => {
    expect(smsProviderSchema.parse(providerDto)).toMatchObject({ id: "p1", enabled: true });
  });

  it("拒绝未知通道/场景/方法", () => {
    expect(smsProviderSchema.safeParse({ ...providerDto, code: "twilio" }).success).toBe(false);
    expect(smsProviderSchema.safeParse({ ...providerDto, scenario: "signup" }).success).toBe(false);
    expect(smsProviderSchema.safeParse({ ...providerDto, method: "PUT" }).success).toBe(false);
  });
});

describe("smsProviderCreateInputSchema", () => {
  const base = {
    name: "阿里云",
    accessKeyId: "LTAI-test",
    secret: TEST_FIXTURE_1,
    signName: "社区守望",
    templateCode: "SMS_1",
  };

  it("缺省填充端点/方法/场景/优先级", () => {
    const parsed = smsProviderCreateInputSchema.parse(base);
    expect(parsed).toMatchObject({
      endpoint: "dysmsapi.aliyuncs.com",
      method: "POST",
      scenario: "verify",
      priority: 100,
    });
  });

  it("端点必须是主机名（拒绝协议/路径）", () => {
    for (const endpoint of ["https://dysmsapi.aliyuncs.com", "dysmsapi.aliyuncs.com/x", "a b"]) {
      expect(smsProviderCreateInputSchema.safeParse({ ...base, endpoint }).success).toBe(false);
    }
    expect(smsProviderCreateInputSchema.safeParse({ ...base, endpoint: "sms.example.com:8443" }).success).toBe(true);
  });

  it("密钥必填、场景白名单、优先级范围", () => {
    expect(smsProviderCreateInputSchema.safeParse({ ...base, secret: "" }).success).toBe(false);
    expect(smsProviderCreateInputSchema.safeParse({ ...base, scenario: "signup" }).success).toBe(false);
    expect(smsProviderCreateInputSchema.safeParse({ ...base, priority: -1 }).success).toBe(false);
    expect(smsProviderCreateInputSchema.safeParse({ ...base, priority: 10_001 }).success).toBe(false);
  });
});

describe("smsProviderUpdateInputSchema", () => {
  const base = {
    name: "阿里云",
    accessKeyId: "LTAI-test",
    signName: "社区守望",
    templateCode: "SMS_1",
  };

  it("secret 可省略（缺省空串 = 保持现有密钥）", () => {
    const parsed = smsProviderUpdateInputSchema.parse(base);
    expect(parsed.secret).toBe("");
  });
});

describe("smsTestSendInputSchema", () => {
  it("要求通道 ID 与 8~20 位号码", () => {
    expect(smsTestSendInputSchema.safeParse({ providerId: "p1", phoneNumber: "18228523819" }).success).toBe(true);
    expect(smsTestSendInputSchema.safeParse({ providerId: "", phoneNumber: "18228523819" }).success).toBe(false);
    expect(smsTestSendInputSchema.safeParse({ providerId: "p1", phoneNumber: "123" }).success).toBe(false);
  });

  it("场景缺省为 verify", () => {
    expect(smsTestSendInputSchema.parse({ providerId: "p1", phoneNumber: "18228523819" }).scenario).toBe("verify");
  });
});
