import { describe, expect, it } from "bun:test";

import {
  createEmailProviderSchema,
  emailTimelineQuerySchema,
  saveEmailGatewaySchema,
  smtpHostnameSchema,
  updateEmailProviderSchema,
  verifyEmailProviderSchema,
} from "./email";

const TEST_FIXTURE_1 = ["secret"].join("");

const VALID_PROVIDER = {
  sourceId: "better_auth",
  name: "Primary SMTP",
  host: "smtp.example.com",
  port: 465,
  secure: true,
  username: "mailer@example.com",
  password: TEST_FIXTURE_1,
  fromAddress: "noreply@example.com",
  fromName: "Example",
  replyTo: null,
};

describe("email schemas", () => {
  it("接受 465 隐式 TLS 与 587 STARTTLS", () => {
    expect(createEmailProviderSchema.safeParse(VALID_PROVIDER).success).toBe(true);
    expect(createEmailProviderSchema.safeParse({ ...VALID_PROVIDER, sourceId: undefined }).success).toBe(false);
    expect(createEmailProviderSchema.safeParse({ ...VALID_PROVIDER, port: 587, secure: false }).success).toBe(true);
  });

  it("拒绝端口与 TLS 模式不匹配", () => {
    expect(createEmailProviderSchema.safeParse({ ...VALID_PROVIDER, port: 465, secure: false }).success).toBe(false);
    expect(createEmailProviderSchema.safeParse({ ...VALID_PROVIDER, port: 587, secure: true }).success).toBe(false);
  });

  it("部分更新必须同时提交一致的端口与 TLS 模式", () => {
    expect(updateEmailProviderSchema.safeParse({ port: 587 }).success).toBe(false);
    expect(updateEmailProviderSchema.safeParse({ secure: false }).success).toBe(false);
    expect(updateEmailProviderSchema.safeParse({ port: 587, secure: false }).success).toBe(true);
  });

  it("拒绝内网探测主机与非白名单端口", () => {
    for (const host of ["localhost", "127.0.0.1", "[::1]", "mail.local", "intranet"]) {
      expect(smtpHostnameSchema.safeParse(host).success).toBe(false);
    }
    expect(createEmailProviderSchema.safeParse({ ...VALID_PROVIDER, port: 8080 }).success).toBe(false);
  });

  it("空更新密码转为 undefined 以保留旧密码", () => {
    expect(updateEmailProviderSchema.parse({ password: "" })).toEqual({ password: undefined });
  });

  it("拒绝仅含空白字符的 SMTP 密码", () => {
    expect(createEmailProviderSchema.safeParse({ ...VALID_PROVIDER, password: "   " }).success).toBe(false);
    expect(
      verifyEmailProviderSchema.safeParse({
        host: VALID_PROVIDER.host,
        port: VALID_PROVIDER.port,
        secure: VALID_PROVIDER.secure,
        username: VALID_PROVIDER.username,
        password: "\t",
      }).success,
    ).toBe(false);
    expect(updateEmailProviderSchema.safeParse({ password: "   " }).success).toBe(false);
  });
});

describe("邮件网关 schema", () => {
  const route = {
    providerId: "provider-1",
    priority: 1,
    dailyLimit: 300,
    maxRetries: 3,
  };

  it("接受合法时区与互不重复的路由", () => {
    expect(
      saveEmailGatewaySchema.safeParse({
        timezone: "Asia/Shanghai",
        routes: [route, { ...route, providerId: "provider-2", priority: 2 }],
      }).success,
    ).toBe(true);
  });

  it("拒绝空路由集合（空网关会阻断认证邮件）", () => {
    expect(saveEmailGatewaySchema.safeParse({ timezone: "UTC", routes: [] }).success).toBe(false);
  });

  it("拒绝无效时区与越界路由参数", () => {
    expect(saveEmailGatewaySchema.safeParse({ timezone: "Mars/Olympus", routes: [] }).success).toBe(false);
    for (const patch of [
      { priority: 0 },
      { priority: 101 },
      { dailyLimit: 0 },
      { dailyLimit: 1_000_001 },
      { maxRetries: -1 },
      { maxRetries: 6 },
    ]) {
      expect(
        saveEmailGatewaySchema.safeParse({
          timezone: "UTC",
          routes: [{ ...route, ...patch }],
        }).success,
      ).toBe(false);
    }
  });

  it("优先级或账号重复返回稳定错误信息", () => {
    const priority = saveEmailGatewaySchema.safeParse({
      timezone: "UTC",
      routes: [route, { ...route, providerId: "provider-2" }],
    });
    expect(priority.success).toBe(false);
    expect(priority.error?.issues[0]?.message).toBe("PRIORITY_CONFLICT");

    const provider = saveEmailGatewaySchema.safeParse({
      timezone: "UTC",
      routes: [route, { ...route, priority: 2 }],
    });
    expect(provider.success).toBe(false);
    expect(provider.error?.issues[0]?.message).toBe("PROVIDER_DUPLICATED");
  });

  it("时间线查询限制来源枚举与非空投递 ID", () => {
    expect(emailTimelineQuerySchema.safeParse({ source: "admin", sourceId: "d1" }).success).toBe(true);
    expect(emailTimelineQuerySchema.safeParse({ source: "other", sourceId: "d1" }).success).toBe(false);
    expect(emailTimelineQuerySchema.safeParse({ source: "admin", sourceId: "  " }).success).toBe(false);
  });
});
