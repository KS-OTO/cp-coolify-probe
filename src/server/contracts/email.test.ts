/**
 * Email oRPC 契约测试：路由形状、输入校验（启用态/收件人/ID）与输出 Schema。
 */
import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, expect, it } from "bun:test";

import {
  emailContract,
  emailProviderCreateInputSchema,
  emailProviderSchema,
  emailProviderUpdateInputSchema,
  emailTestSendInputSchema,
  emailTestSendOutputSchema,
} from "./email";

/** 合法 DTO（契约输出形状） */
const providerDto = {
  id: "p1",
  sourceId: "better_auth" as const,
  name: "阿里云邮件推送",
  host: "smtpdm.aliyun.com",
  port: 465,
  secure: true,
  username: "support@mail.example.com",
  fromAddress: "support@mail.example.com",
  fromName: "社区守望",
  replyTo: null,
  maxRetries: 5,
  enabled: true,
  gatewayPriority: 1,
  passwordConfigured: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("emailContract 路由", () => {
  it("七条操作齐备且方法/路径固定", () => {
    expect(getOpenAPIMeta(emailContract.list)).toMatchObject({
      method: "GET",
      path: "/system/email/providers",
    });
    expect(getOpenAPIMeta(emailContract.get)).toMatchObject({
      method: "GET",
      path: "/system/email/providers/{id}",
    });
    expect(getOpenAPIMeta(emailContract.create)).toMatchObject({
      method: "POST",
      path: "/system/email/providers",
    });
    expect(getOpenAPIMeta(emailContract.update)).toMatchObject({
      method: "PATCH",
      path: "/system/email/providers/{id}",
    });
    expect(getOpenAPIMeta(emailContract.setActive)).toMatchObject({
      method: "PUT",
      path: "/system/email/providers/active",
    });
    expect(getOpenAPIMeta(emailContract.testSend)).toMatchObject({
      method: "POST",
      path: "/system/email/providers/test-send",
    });
    expect(getOpenAPIMeta(emailContract.delete)).toMatchObject({
      method: "DELETE",
      path: "/system/email/providers/{id}",
    });
  });

  it("每个操作都有非空 summary 与 ≥20 字描述（契约门禁）", () => {
    for (const operation of Object.values(emailContract)) {
      const meta = getOpenAPIMeta(operation);
      expect(typeof meta?.summary).toBe("string");
      expect((meta?.description ?? "").length).toBeGreaterThanOrEqual(20);
    }
  });
});

describe("emailProviderSchema", () => {
  it("接受合法 DTO", () => {
    expect(emailProviderSchema.parse(providerDto)).toMatchObject({ id: "p1", enabled: true });
  });

  it("拒绝未知管理源与非法日期", () => {
    expect(emailProviderSchema.safeParse({ ...providerDto, sourceId: "smtp" }).success).toBe(false);
    expect(emailProviderSchema.safeParse({ ...providerDto, createdAt: "not-a-date" }).success).toBe(false);
  });

  it("永不接受密码/密文字段作为输出契约", () => {
    const parsed = emailProviderSchema.parse({
      ...providerDto,
      password: "leak",
      passwordEncrypted: "leak",
    });
    expect(parsed).not.toHaveProperty("password");
    expect(parsed).not.toHaveProperty("passwordEncrypted");
  });
});

describe("emailProviderCreateInputSchema", () => {
  const base = {
    sourceId: "better_auth",
    name: "SMTP",
    host: "smtp.example.com",
    port: 465,
    secure: true,
    username: "u",
    password: "p",
    fromAddress: "noreply@example.com",
    fromName: "App",
  };

  it("拒绝 IP/localhost 主机名", () => {
    expect(emailProviderCreateInputSchema.safeParse({ ...base, host: "127.0.0.1" }).success).toBe(false);
    expect(emailProviderCreateInputSchema.safeParse({ ...base, host: "localhost" }).success).toBe(false);
  });

  it("端口与 TLS 必须配对", () => {
    expect(emailProviderCreateInputSchema.safeParse({ ...base, secure: false }).success).toBe(false);
    expect(emailProviderCreateInputSchema.safeParse({ ...base, port: 587, secure: false }).success).toBe(true);
  });
});

describe("emailProviderUpdateInputSchema", () => {
  it("允许空密码（保持现有密文）", () => {
    const parsed = emailProviderUpdateInputSchema.safeParse({ password: "" });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.password).toBeUndefined();
  });

  it("拒绝仅换端口不换 TLS 模式", () => {
    expect(emailProviderUpdateInputSchema.safeParse({ port: 587 }).success).toBe(false);
    expect(emailProviderUpdateInputSchema.safeParse({ port: 587, secure: false }).success).toBe(true);
  });
});

describe("emailTestSendInputSchema / 输出", () => {
  it("providerId 必填，收件人可省略", () => {
    expect(emailTestSendInputSchema.safeParse({ providerId: "p1" }).success).toBe(true);
    expect(emailTestSendInputSchema.safeParse({ providerId: "p1", to: "ops@example.com" }).success).toBe(true);
    expect(emailTestSendInputSchema.safeParse({ providerId: "" }).success).toBe(false);
    expect(emailTestSendInputSchema.safeParse({ providerId: "p1", to: "not-an-email" }).success).toBe(false);
  });

  it("输出必须是成功信封", () => {
    expect(emailTestSendOutputSchema.safeParse({ ok: true, accepted: true, messageId: "<m1>" }).success).toBe(true);
    expect(emailTestSendOutputSchema.safeParse({ ok: false, accepted: true, messageId: null }).success).toBe(false);
  });
});
