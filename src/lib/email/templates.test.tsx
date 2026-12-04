import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.unregister();
import { describe, expect, it } from "bun:test";

import { renderEmailTemplate } from "./templates";

describe("email templates", () => {
  it("渲染 Better Auth 验证邮件且生成单一文档与纯文本", async () => {
    const result = await renderEmailTemplate({
      scenario: "email_verification",
      recipient: "user@example.com",
      appName: "Open Template",
      url: "https://example.com/verify?token=abc",
    });
    expect(result.html).toContain("https://example.com/verify?token=abc");
    expect(result.html.match(/<!DOCTYPE/gi)?.length).toBe(1);
    expect(result.text).toContain("https://example.com/verify?token=abc");
  });

  it("正文到期时间与实际 TTL 同源（15/30/5 分钟，删号 1 小时）", async () => {
    const verification = await renderEmailTemplate({
      scenario: "email_verification",
      recipient: "user@example.com",
      appName: "App",
      url: "https://example.com/verify?token=abc",
    });
    expect(verification.text).toContain("30 minutes");

    const reset = await renderEmailTemplate({
      scenario: "password_reset",
      recipient: "user@example.com",
      appName: "App",
      url: "https://example.com/reset?token=abc",
    });
    expect(reset.text).toContain("15 minutes");

    const magic = await renderEmailTemplate({
      scenario: "magic_link",
      recipient: "user@example.com",
      appName: "App",
      url: "https://example.com/magic?token=abc",
    });
    expect(magic.text).toContain("5 minutes");

    const deletion = await renderEmailTemplate({
      scenario: "delete_account_verification",
      recipient: "user@example.com",
      appName: "App",
      url: "https://example.com/delete?token=abc",
    });
    expect(deletion.text).toContain("1 hours");
  });

  it("渲染 OTP 邮件（正文有效期与 expiresIn 同源：5 分钟）", async () => {
    const result = await renderEmailTemplate({
      scenario: "email_otp",
      recipient: "user@example.com",
      appName: "Open Template",
      otp: "123456",
    });
    expect(result.html).toContain("123456");
    expect(result.text).toContain("123456");
    expect(result.text).toContain("5 minutes");
  });

  it("按收件人语言渲染中文模板，并使用站点 logo", async () => {
    const result = await renderEmailTemplate({
      scenario: "email_otp",
      recipient: "admin@18bit.cn",
      appName: "CP",
      otp: "123456",
      locale: "zh-CN",
      logoURL: "https://cdn.example.com/logo.png",
    });
    expect(result.text).toContain("验证你的邮箱");
    expect(result.text).toContain("123456");
    expect(result.html).toContain("https://cdn.example.com/logo.png");
  });

  it("渲染改邮、删号与密码变更邮件", async () => {
    const inputs = [
      {
        scenario: "change_email_confirmation" as const,
        url: "https://example.com/action",
        newEmail: "new@example.com",
      },
      { scenario: "delete_account_verification" as const, url: "https://example.com/action" },
      { scenario: "password_changed" as const, timestamp: new Date("2026-08-13T00:00:00Z") },
    ];
    for (const input of inputs) {
      const rendered = await renderEmailTemplate({
        ...input,
        recipient: "user@example.com",
        appName: "App",
      });
      expect(rendered.html.match(/<!DOCTYPE/gi)?.length).toBe(1);
      expect(rendered.text.length).toBeGreaterThan(0);
    }
  });

  it("拒绝缺少场景必需变量", async () => {
    for (const scenario of [
      "email_verification",
      "password_reset",
      "change_email_confirmation",
      "delete_account_verification",
      "password_changed",
      "email_changed",
      "magic_link",
      "email_otp",
      "organization_invitation",
      "new_device",
    ] as const) {
      await expect(renderEmailTemplate({ scenario, recipient: "user@example.com", appName: "App" })).rejects.toThrow(
        "Missing required email template variables",
      );
    }
  });

  it("邀请者缺失时使用应用名称而非硬编码英文角色", async () => {
    const rendered = await renderEmailTemplate({
      scenario: "organization_invitation",
      recipient: "user@example.com",
      appName: "本地化应用",
      url: "https://example.com/invitations",
      organizationName: "示例组织",
    });

    expect(rendered.text).toContain("本地化应用");
    expect(rendered.text).not.toContain("Administrator");
  });

  it("渲染重置密码 / 邮箱变更 / 魔法链接 / 新设备登录（含可选参数）", async () => {
    const scenarios = [
      {
        scenario: "password_reset" as const,
        url: "https://example.com/reset",
      },
      {
        scenario: "email_changed" as const,
        oldEmail: "old@example.com",
        newEmail: "new@example.com",
        url: "https://example.com/revert",
      },
      {
        scenario: "magic_link" as const,
        url: "https://example.com/magic",
      },
      {
        scenario: "new_device" as const,
        url: "https://example.com/account",
        timestamp: new Date("2026-10-28T00:00:00Z"),
        ipAddress: "203.0.113.9",
        browser: "Firefox",
        os: "Linux",
      },
    ];

    for (const input of scenarios) {
      const rendered = await renderEmailTemplate({
        ...input,
        recipient: "user@example.com",
        appName: "App",
      });
      expect(rendered.html.match(/<!DOCTYPE/gi)?.length).toBe(1);
      expect(rendered.text.length).toBeGreaterThan(0);
      if ("url" in input) expect(rendered.text).toContain(input.url);
    }
  });

  it("拒绝非 https 邮件链接（防 javascript:/data: 注入）", async () => {
    await expect(
      renderEmailTemplate({
        scenario: "email_verification",
        recipient: "user@example.com",
        appName: "App",
        url: "javascript:alert(1)",
      }),
    ).rejects.toThrow("Missing required email template variables");
  });

  it("outbox 变量中的 ISO 时间字符串可渲染 password_changed（回归：Date 经 JSON 丢失类型）", async () => {
    const rendered = await renderEmailTemplate({
      scenario: "password_changed",
      recipient: "user@example.com",
      appName: "App",
      timestamp: "2026-08-13T00:00:00.000Z",
    });
    expect(rendered.html).toContain("2026");
    expect(rendered.text.length).toBeGreaterThan(0);
  });

  it("组织邀请携带邀请人与角色时使用传入值", async () => {
    const rendered = await renderEmailTemplate({
      scenario: "organization_invitation",
      recipient: "invitee@example.com",
      appName: "App",
      url: "https://example.com/invitations",
      organizationName: "示例组织",
      inviterName: "张三",
      inviterEmail: "zhangsan@example.com",
      role: "管理员",
    });

    expect(rendered.text).toContain("示例组织");
    expect(rendered.text).toContain("张三");
    expect(rendered.text).toContain("管理员");
  });
});
