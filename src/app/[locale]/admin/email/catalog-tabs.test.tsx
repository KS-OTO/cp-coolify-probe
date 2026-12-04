/// <reference lib="dom" />

import { afterEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // 全局测试环境已注册。
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";
mock.module("@/actions/email", () => ({
  adminListEmailDeliveryLogs: mock(async () => ({ ok: true, data: { items: [], total: 0 } })),
  adminGetEmailDeliveryTimeline: mock(async () => ({ ok: true, data: [] })),
}));
mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({ formatDate: (v: Date) => v.toISOString() }),
}));

// Select 以 stub 渲染并捕获 props：便于直接驱动 onValueChange 交互
const selectProps: Record<string, unknown>[] = [];
const selectStub =
  (slot: string) =>
  ({ children, ...props }: Record<string, unknown> & { children?: React.ReactNode }) =>
    React.createElement("div", { ...props, "data-slot": slot }, children as React.ReactNode);
mock.module("@/components/ui/select", () => ({
  Select: (props: Record<string, unknown>) => {
    selectProps.push(props);
    const rest = { ...props };
    delete rest.onValueChange;
    delete rest.value;
    return selectStub("select")(rest);
  },
  SelectTrigger: selectStub("select-trigger"),
  SelectValue: selectStub("select-value"),
  SelectContent: selectStub("select-content"),
  SelectGroup: selectStub("select-group"),
  SelectItem: selectStub("select-item"),
}));

import { Tabs } from "@/components/ui/tabs";

import type { LogRow, ScenarioRow, TemplateRow } from "./catalog-tabs";
import type { EmailContent } from "./smtp-fields";

const { CatalogTabs } = await import("./catalog-tabs");

const content = new Proxy(
  {},
  {
    get: (_target, key) => String(key),
  },
) as EmailContent;

const templates: TemplateRow[] = [
  {
    id: "email_tpl_verify_v1",
    scenario: "email_verification",
    name: "Account verification",
    component: "EmailVerificationEmail",
    subjectZhCn: "验证邮箱",
    subjectZhHk: "驗證電郵",
    subjectEn: "Verify email",
  },
];

const scenarios: ScenarioRow[] = [
  {
    scenario: {
      scenarioKey: "email_verification",
      name: "Account verification",
      enabled: true,
      activeTemplateId: "email_tpl_verify_v1",
    },
    activeTemplate: templates[0]!,
  },
];

const pendingScenarios: ScenarioRow[] = [
  {
    scenario: {
      scenarioKey: "email_changed",
      name: "Email changed",
      enabled: false,
      activeTemplateId: "email_tpl_verify_v1",
    },
    activeTemplate: templates[0]!,
  },
];

const noTriggerScenarios: ScenarioRow[] = [
  {
    scenario: {
      scenarioKey: "email_otp",
      name: "Email OTP",
      enabled: false,
      activeTemplateId: "email_tpl_verify_v1",
    },
    activeTemplate: templates[0]!,
  },
];

const logs: LogRow[] = [
  {
    id: "log-1",
    scenario: "email_verification",
    source: "better_auth",
    status: "failed",
    attempts: 1,
    errorCode: "SMTP_TIMEOUT",
    providerId: null,
    providerName: null,
    messageId: null,
    recipient: "user@example.com",
    createdAt: "2026-08-13T10:00:00.000Z",
    sentAt: null,
    availableAt: null,
  },
];

const acceptedLogs: LogRow[] = [
  {
    id: "log-2",
    scenario: "password_reset",
    source: "better_auth",
    status: "accepted",
    attempts: 1,
    errorCode: null,
    providerId: "p1",
    providerName: "Aliyun",
    messageId: "<msg.com>",
    recipient: "admin@example.com",
    createdAt: "2026-08-13T11:00:00.000Z",
    sentAt: "2026-08-13T11:00:01.000Z",
    availableAt: null,
  },
];

function renderCatalog(defaultValue: "scenarios" | "templates" | "logs", logRows = logs, scenarioRows = scenarios) {
  const onUpdateScenario = mock(() => {});
  const onGoToProviders = mock(() => {});
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() =>
    root.render(
      React.createElement(
        Tabs,
        { defaultValue },
        React.createElement(CatalogTabs, {
          content,
          scenarios: scenarioRows,
          templates,
          logs: logRows,
          logsTotal: logRows.length,
          providers: [{ id: "p1", name: "Aliyun" }],
          busy: null,
          defaultLocale: "zh-CN",
          onGoToProviders,
          onUpdateScenario,
          onUpdateDefaultLocale: () => {},
        }),
      ),
    ),
  );
  return { container, onUpdateScenario, onGoToProviders, unmount: () => act(() => root.unmount()) };
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("CatalogTabs", () => {
  it("renders the active scenario and its trigger status", () => {
    const { container, unmount } = renderCatalog("scenarios");

    expect(container.textContent).toContain("Account verification");
    expect(container.textContent).toContain("email_verification");
    expect(container.textContent).toContain("supported");
    expect(container.querySelector('[role="switch"]')).toHaveProperty("disabled", false);

    unmount();
  });

  it("renders all localized template subjects", () => {
    const { container, unmount } = renderCatalog("templates");

    expect(container.textContent).toContain("EmailVerificationEmail");
    expect(container.textContent).toContain("验证邮箱");
    expect(container.textContent).toContain("驗證電郵");
    expect(container.textContent).toContain("Verify email");

    unmount();
  });

  it("renders unified log columns and the empty state", () => {
    const rendered = renderCatalog("logs");
    expect(rendered.container.textContent).toContain("statusFailed");
    expect(rendered.container.textContent).toContain("SMTP_TIMEOUT");
    expect(rendered.container.textContent).toContain("colRecipient");
    expect(rendered.container.textContent).toContain("user@example.com");
    rendered.unmount();

    const empty = renderCatalog("logs", []);
    expect(empty.container.textContent).toContain("emptyLogs");
    empty.unmount();
  });

  it("explains the scenario trigger state", () => {
    const { container, unmount } = renderCatalog("scenarios");

    expect(container.textContent).toContain("triggerAutoDescription");

    unmount();
  });

  it("标注 email_changed 为待服务端触发链（pending-server）", () => {
    const { container, unmount } = renderCatalog("scenarios", logs, pendingScenarios);

    expect(container.textContent).toContain("email_changed");
    expect(container.textContent).toContain("triggerPendingServer");
    expect(container.textContent).toContain("triggerPendingServerDescription");
    // pending-server 无服务端触发源：开关必须禁用，避免假开关
    expect(container.querySelector('[role="switch"]')).toHaveProperty("disabled", true);

    unmount();
  });

  it("email_otp 已接入触发源：显示自动触发说明且开关可配置", () => {
    const { container, unmount } = renderCatalog("scenarios", logs, noTriggerScenarios);

    expect(container.textContent).toContain("email_otp");
    expect(container.textContent).toContain("triggerAutoDescription");
    expect(container.querySelector('[role="switch"]')).toHaveProperty("disabled", false);

    unmount();
  });

  it("renders accepted status and opens the detail sheet", () => {
    const rendered = renderCatalog("logs", acceptedLogs);
    expect(rendered.container.textContent).toContain("statusAccepted");
    const detail = [...rendered.container.querySelectorAll("button")].find((button) => button.textContent === "detail");
    expect(detail).not.toBeUndefined();
    if (detail instanceof HTMLElement) act(() => detail.click());
    expect(document.body.textContent).toContain("acceptedNotDelivered");
    rendered.unmount();
  });
  it("scenario enable switch toggles through onUpdateScenario", () => {
    const rendered = renderCatalog("scenarios");
    const switchEl = rendered.container.querySelector('[role="switch"]');
    expect(switchEl).not.toBeNull();
    act(() => (switchEl as HTMLElement).click());
    expect(rendered.onUpdateScenario).toHaveBeenCalledTimes(1);
    expect(rendered.onUpdateScenario).toHaveBeenCalledWith(scenarios[0], { enabled: false });
    rendered.unmount();
  });

  it("active template select routes value changes through onUpdateScenario", () => {
    selectProps.length = 0;
    const rendered = renderCatalog("scenarios");
    const scenarioSelect = selectProps.find(
      (props) => typeof props.onValueChange === "function" && props.value === "email_tpl_verify_v1",
    );
    expect(scenarioSelect).toBeTruthy();
    act(() => (scenarioSelect!.onValueChange as (value: string) => void)("email_tpl_verify_v1"));
    expect(rendered.onUpdateScenario).toHaveBeenCalledWith(scenarios[0], {
      activeTemplateId: "email_tpl_verify_v1",
    });
    rendered.unmount();
  });
});
