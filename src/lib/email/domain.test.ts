import { describe, expect, it } from "bun:test";

import {
  authEmailEventScenarioValues,
  emailDeliverySourceValues,
  emailDeliveryStatusValues,
  emailManagementSourceValues,
  emailScenarioKeyValues,
  emailScenarioTriggerState,
  emailScenarioTriggerStateValues,
  emailTemplateComponentByScenario,
  emailTemplateKindValues,
  requiredEmailTemplateVariables,
} from "./domain";

describe("email domain", () => {
  it("为全部场景定义固定模板组件和变量契约", () => {
    expect(Object.keys(emailTemplateComponentByScenario)).toEqual([...emailScenarioKeyValues]);
    expect(Object.keys(requiredEmailTemplateVariables)).toEqual([...emailScenarioKeyValues]);
    expect(requiredEmailTemplateVariables.organization_invitation).toEqual(["url", "organizationName"]);
    expect(requiredEmailTemplateVariables.new_device).toEqual(["timestamp", "ipAddress", "browser", "os"]);
  });

  it("登记 email_changed 与 email_otp 场景（A-34 / emailOTP 插件）", () => {
    expect(authEmailEventScenarioValues).toEqual([
      "email_verification",
      "password_reset",
      "change_email_confirmation",
      "delete_account_verification",
      "password_changed",
      "email_changed",
      "magic_link",
      "email_otp",
      "organization_invitation",
    ]);
    expect(requiredEmailTemplateVariables.email_changed).toEqual(["oldEmail", "newEmail"]);
    expect(emailTemplateComponentByScenario.email_changed).toBe("EmailChangedEmail");
    // emailOTP 与 twoFactor 邮件因子共用：模板只需验证码，`type` 不是模板变量
    expect(requiredEmailTemplateVariables.email_otp).toEqual(["otp"]);
    expect(emailTemplateComponentByScenario.email_otp).toBe("OtpEmail");
  });

  it("为每个场景定义触发源可用性状态（A-65 事实源）", () => {
    expect(Object.keys(emailScenarioTriggerState)).toEqual([...emailScenarioKeyValues]);
    expect(emailScenarioTriggerStateValues).toEqual(["ready", "pending-server", "no-trigger"]);
    // 已接入触发（服务端事件链存在）
    for (const scenario of authEmailEventScenarioValues) {
      expect(
        ["ready", "pending-server"].includes(emailScenarioTriggerState[scenario]),
        `${scenario} 应为已接入（ready/pending-server）`,
      ).toBe(true);
    }
    // 待服务端触发链落地（W6 CHECK 扩展后转 ready）
    expect(emailScenarioTriggerState.email_changed).toBe("pending-server");
    // emailOTP 插件已装配 → outbox 触发链存在
    expect(emailScenarioTriggerState.email_otp).toBe("ready");
    // 无触发源（配置幻觉，需触发器）
    expect(emailScenarioTriggerState.new_device).toBe("no-trigger");
  });

  it("限制邮件领域枚举值", () => {
    expect(emailManagementSourceValues).toEqual(["better_auth", "casdoor"]);
    expect(emailDeliverySourceValues).toEqual(["better_auth", "casdoor", "admin"]);
    expect(emailDeliveryStatusValues).toEqual(["accepted", "failed", "skipped"]);
    expect(emailTemplateKindValues).toEqual(["builtin", "custom"]);
    expect(authEmailEventScenarioValues.every((scenario) => emailScenarioKeyValues.includes(scenario))).toBe(true);
  });
});
