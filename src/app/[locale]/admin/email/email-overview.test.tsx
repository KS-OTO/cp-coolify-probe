/// <reference lib="dom" />

import { afterEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // 已在其他测试注册
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({ formatDate: (value: Date) => value.toISOString() }),
}));

const { EmailOverview } = await import("./email-overview");

const content = new Proxy({}, { get: (_target, key) => String(key) }) as import("./smtp-fields").EmailContent;

afterEach(() => {
  document.body.innerHTML = "";
});

describe("EmailOverview", () => {
  it("渲染生效通道、验证场景与配置清单", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        React.createElement(EmailOverview, {
          content,
          providers: [
            {
              id: "p1",
              sourceId: "better_auth",
              name: "Aliyun Mail",
              host: "smtpdm.aliyun.com",
              port: 465,
              secure: true,
              username: "support@mail.18bit.cn",
              fromAddress: "support@mail.18bit.cn",
              fromName: "MoatbitX",
              replyTo: null,
              enabled: true,
              passwordConfigured: true,
            },
          ],
          scenarios: [
            {
              scenario: {
                scenarioKey: "email_verification",
                name: "Verification",
                enabled: true,
                activeTemplateId: "t1",
              },
              activeTemplate: {
                id: "t1",
                scenario: "email_verification",
                name: "Verify",
                component: "EmailVerificationEmail",
                subjectZhCn: "验证邮箱",
                subjectZhHk: "驗證電郵",
                subjectEn: "Verify email",
              },
            },
          ],
          sources: [{ id: "better_auth", name: "Better Auth", implemented: true, enabled: true }],
          logs: [],
          onGoToProviders: mock(() => {}),
          onGoToScenarios: mock(() => {}),
          onGoToLogs: mock(() => {}),
          onSendTest: mock(() => {}),
        }),
      );
    });
    expect(container.textContent).toContain("overviewProviderActive");
    expect(container.textContent).toContain("Aliyun Mail");
    expect(container.textContent).toContain("overviewChecklist");
    await act(async () => root.unmount());
    container.remove();
  });
});

describe("EmailOverview 交互", () => {
  it("无活动通道时引导配置，并触发发送测试/场景/日志入口", async () => {
    const onGoToProviders = mock(() => {});
    const onGoToScenarios = mock(() => {});
    const onGoToLogs = mock(() => {});
    const onSendTest = mock(() => {});
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        React.createElement(EmailOverview, {
          content,
          providers: [],
          scenarios: [],
          sources: [],
          logs: [],
          onGoToProviders,
          onGoToScenarios,
          onGoToLogs,
          onSendTest,
        }),
      );
    });
    const byText = (text: string) =>
      [...container.querySelectorAll("button")].find((button) => button.textContent === text);
    act(() => byText("overviewConfigureProvider")?.click());
    act(() => byText("overviewOpenScenarios")?.click());
    act(() => byText("overviewOpenLogs")?.click());
    expect(onGoToProviders).toHaveBeenCalled();
    expect(onGoToScenarios).toHaveBeenCalled();
    expect(onGoToLogs).toHaveBeenCalled();
    await act(async () => root.unmount());
    container.remove();
  });

  it("活动通道的发送测试按钮回传 provider id", async () => {
    const onSendTest = mock(() => {});
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        React.createElement(EmailOverview, {
          content,
          providers: [
            {
              id: "p1",
              sourceId: "better_auth",
              name: "Aliyun Mail",
              host: "smtp.example.com",
              port: 465,
              secure: true,
              username: "u",
              fromAddress: "a@example.com",
              fromName: "A",
              replyTo: null,
              enabled: true,
              gatewayPriority: 1,
              passwordConfigured: true,
            },
            {
              id: "p2",
              sourceId: "better_auth",
              name: "Tencent Mail",
              host: "smtp.example.com",
              port: 465,
              secure: true,
              username: "u",
              fromAddress: "a@example.com",
              fromName: "A",
              replyTo: null,
              enabled: true,
              gatewayPriority: 2,
              passwordConfigured: true,
            },
          ],
          scenarios: [],
          sources: [],
          logs: [],
          onGoToProviders: mock(() => {}),
          onGoToScenarios: mock(() => {}),
          onGoToLogs: mock(() => {}),
          onSendTest,
        }),
      );
    });
    const button = [...container.querySelectorAll("button")].find((item) => item.textContent === "testEmail");
    act(() => button?.click());
    expect(onSendTest).toHaveBeenCalledWith("p1");
    await act(async () => root.unmount());
    container.remove();
  });
});
