/// <reference lib="dom" />

import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // 全局测试环境已注册。
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const providerFixture = {
  id: "p1",
  sourceId: "better_auth",
  name: "Primary SMTP",
  host: "smtp.example.com",
  port: 465,
  secure: true,
  username: "mailer@example.com",
  fromAddress: "noreply@example.com",
  fromName: "Open Template",
  replyTo: null,
  maxRetries: 5,
  enabled: false,
  gatewayPriority: null,
  passwordConfigured: true,
};

const actions = {
  adminListEmailManagementSources: mock(async () => ({
    ok: true,
    data: [
      { id: "better_auth", name: "Better Auth", implemented: true, enabled: true },
      { id: "casdoor", name: "Casdoor", implemented: false, enabled: false },
    ],
  })),
  adminListEmailProviders: mock(async () => ({ ok: true, data: [] as (typeof providerFixture)[] })),
  adminListEmailTemplates: mock(async () => ({ ok: true, data: [] })),
  adminListEmailScenarios: mock(async () => ({ ok: true, data: [] })),
  adminListEmailDeliveryLogs: mock(async () => ({ ok: true, data: { items: [], total: 0 } })),
  adminCreateEmailProvider: mock(async () => ({ ok: true, data: providerFixture })),
  adminDeleteEmailProvider: mock(async () => ({ ok: true })),
  adminSendTestEmail: mock(async () => ({ ok: true })),
  adminSetActiveEmailProvider: mock(async () => ({ ok: true })),
  adminUpdateEmailProvider: mock(async () => ({ ok: true, data: providerFixture })),
  adminUpdateEmailScenario: mock(async () => ({ ok: true })),
  adminUpdateEmailDefaultLocale: mock(async () => ({ ok: true })),
  adminGetEmailDefaultLocale: mock(async () => ({ ok: true, data: { locale: "zh-CN" } })),
  adminGetEmailGateway: mock(async () => ({
    ok: true,
    data: { timezone: "UTC", routes: [] },
  })),
  adminSaveEmailGateway: mock(async () => ({ ok: true, data: { saved: true } })),
  adminGetEmailDeliveryTimeline: mock(async () => ({ ok: true, data: [] })),
  adminVerifyEmailProvider: mock(async () => ({ ok: true })),
  adminVerifySavedEmailProvider: mock(async () => ({ ok: true })),
};
mock.module("@/actions/email", () => actions);
mock.module("@/actions/email-provider-actions", () => actions);
mock.module("@/actions/email-gateway-actions", () => actions);
mock.module("next-intlayer", () => ({
  useIntlayer: () =>
    new Proxy(
      {},
      {
        // 共享层（admin-pages / semantic）文案以命名空间 key 访问，mock 只保留字段名
        get: (_target, key) => {
          const name = String(key).replace(/^(?:admin-pages|semantic)\./, "");
          return [
            "loadingFailed",
            "operationFailed",
            "verifySucceeded",
            "saved",
            "testSucceeded",
            "validationFailed",
            "fieldRequired",
          ].includes(name)
            ? { value: name }
            : name;
        },
      },
    ),
}));
const toast = { error: mock(), success: mock() };
mock.module("sonner", () => ({ toast }));
mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({ formatDate: (v: Date) => v.toISOString() }),
}));

// Select 以 stub 渲染并捕获 props：便于直接驱动 onValueChange 交互（仓库先例）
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

// Tabs 桩：所有 TabsContent 同时渲染，规避 Radix Tabs 在 happy-dom 下指针交互不可靠
const tabsStub =
  (slot: string) =>
  ({ children, ...props }: Record<string, unknown> & { children?: React.ReactNode }) =>
    React.createElement("div", { ...props, "data-slot": slot }, children as React.ReactNode);
mock.module("@/components/ui/tabs", () => ({
  Tabs: tabsStub("tabs"),
  TabsList: tabsStub("tabs-list"),
  TabsTrigger: tabsStub("tabs-trigger"),
  TabsContent: tabsStub("tabs-content"),
}));

const click = (element: Element | null) => {
  if (!(element instanceof HTMLElement)) throw new Error("Element not found");
  act(() => element.click());
};

/** 点击「添加 SMTP 服务」打开新建弹窗（内容渲染到 body portal）。 */
const openCreateDialog = (container: Element) => {
  click([...container.querySelectorAll("button")].find((button) => button.textContent === "addProviderButton") ?? null);
};

const input = (element: Element | null, value: string) => {
  if (!(element instanceof HTMLInputElement)) throw new Error("Input not found");
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const { default: EmailManagementPage } = await import("./page");

function renderPage() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(React.createElement(EmailManagementPage)));
  return { container, unmount: () => act(() => root.unmount()) };
}

afterEach(() => {
  document.body.innerHTML = "";
});

beforeEach(() => {
  actions.adminListEmailManagementSources.mockResolvedValue({
    ok: true,
    data: [
      { id: "better_auth", name: "Better Auth", implemented: true, enabled: true },
      { id: "casdoor", name: "Casdoor", implemented: false, enabled: false },
    ],
  });
  actions.adminListEmailProviders.mockResolvedValue({ ok: true, data: [] });
  actions.adminListEmailTemplates.mockResolvedValue({ ok: true, data: [] });
  actions.adminListEmailScenarios.mockResolvedValue({ ok: true, data: [] });
  actions.adminListEmailDeliveryLogs.mockResolvedValue({
    ok: true,
    data: { items: [], total: 0 },
  });
  actions.adminCreateEmailProvider.mockClear();
  actions.adminDeleteEmailProvider.mockClear();
  actions.adminUpdateEmailProvider.mockClear();
  actions.adminSetActiveEmailProvider.mockClear();
  toast.error.mockClear();
  toast.success.mockClear();
});

describe("EmailManagementPage", () => {
  it("加载来源并明确展示无 SMTP 服务状态", async () => {
    const { container, unmount } = renderPage();
    await act(async () => {});

    expect(container.textContent).toContain("addProviderButton");
    expect(container.textContent).toContain("emptyProviders");
    expect(actions.adminListEmailDeliveryLogs).toHaveBeenCalledWith({ page: 1, pageSize: 20 });
    unmount();
  });

  it("编辑 SMTP 时不回填密码并提交更新", async () => {
    actions.adminListEmailProviders.mockResolvedValue({ ok: true, data: [providerFixture] });
    const { container, unmount } = renderPage();
    await act(async () => {});

    click([...container.querySelectorAll("button")].find((button) => button.textContent === "editProvider") ?? null);
    expect(document.querySelector("[data-slot='sheet-content']")).not.toBeNull();
    const password = document.querySelector("#edit-smtp-password");
    expect(password).toHaveProperty("value", "");
    input(document.querySelector("#edit-smtp-name"), "Updated SMTP");
    click(
      [...document.querySelectorAll("button")].find(
        (button) => button.textContent === "save" && button.closest("[data-slot='sheet-content']"),
      ) ?? null,
    );
    await act(async () => {});

    expect(actions.adminUpdateEmailProvider).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({ name: "Updated SMTP", password: "" }),
    );
    unmount();
  });

  it("新建弹窗可通过关闭按钮收起", async () => {
    const { container, unmount } = renderPage();
    await act(async () => {});
    openCreateDialog(container);
    await act(async () => {});

    const close = [...document.querySelectorAll("[data-slot='dialog-content'] button")].find(
      (button) => button.querySelector(".sr-only")?.textContent === "Close",
    );
    expect(close).toBeTruthy();
    await act(async () => {
      (close as HTMLElement).click();
    });
    expect(document.querySelector("[data-slot='dialog-content']")).toBeNull();
    unmount();
  });

  it("编辑抽屉可通过关闭按钮收起", async () => {
    actions.adminListEmailProviders.mockResolvedValue({ ok: true, data: [providerFixture] });
    const { container, unmount } = renderPage();
    await act(async () => {});

    click([...container.querySelectorAll("button")].find((button) => button.textContent === "editProvider") ?? null);
    await act(async () => {});
    const close = [...document.querySelectorAll("[data-slot='sheet-content'] button")].find(
      (button) => button.querySelector(".sr-only")?.textContent === "Close",
    );
    expect(close).toBeTruthy();
    await act(async () => {
      (close as HTMLElement).click();
    });
    expect(document.querySelector("[data-slot='sheet-content']")).toBeNull();
    unmount();
  });

  it("已接入网关的账号不可直接删除", async () => {
    actions.adminListEmailProviders.mockResolvedValue({
      ok: true,
      data: [{ ...providerFixture, gatewayPriority: 2 }],
    });
    const { container, unmount } = renderPage();
    await act(async () => {});

    const deleteButton = [...container.querySelectorAll("button")].find((button) => button.textContent === "delete");
    expect(deleteButton).toHaveProperty("disabled", true);
    expect(container.textContent).toContain("providerInGateway");
    unmount();
  });

  it("编辑 SMTP 不覆盖未提交的新建表单", async () => {
    actions.adminListEmailProviders.mockResolvedValue({ ok: true, data: [providerFixture] });
    const { container, unmount } = renderPage();
    await act(async () => {});

    openCreateDialog(container);
    input(document.querySelector("#smtp-name"), "Draft SMTP");
    click([...container.querySelectorAll("button")].find((button) => button.textContent === "editProvider") ?? null);
    input(document.querySelector("#edit-smtp-name"), "Edited SMTP");
    click(
      [...document.querySelectorAll("button")].find(
        (button) => button.textContent === "cancel" && button.closest("[data-slot='sheet-content']"),
      ) ?? null,
    );

    expect(document.querySelector("#smtp-name")).toHaveProperty("value", "Draft SMTP");
    unmount();
  });

  it("保存后刷新失败时保留表单且不提示成功", async () => {
    const { container, unmount } = renderPage();
    await act(async () => {});
    actions.adminListEmailProviders.mockResolvedValueOnce({
      ok: false,
      error: { code: "EMAIL_OPERATION_FAILED", message: "refresh failed" },
    });

    openCreateDialog(container);
    input(document.querySelector("#smtp-name"), "Draft SMTP");
    input(document.querySelector("#smtp-host"), "smtp.example.com");
    input(document.querySelector("#smtp-user"), "mailer@example.com");
    input(document.querySelector("#smtp-from-address"), "noreply@example.com");
    input(document.querySelector("#smtp-from-name"), "Draft Sender");
    click([...document.querySelectorAll("button")].find((button) => button.textContent === "save") ?? null);
    await act(async () => {});

    expect(document.querySelector("#smtp-name")).toHaveProperty("value", "Draft SMTP");
    expect(toast.success).not.toHaveBeenCalledWith("saved");
    expect(toast.error).toHaveBeenCalled();
    unmount();
  });

  it("连续确认删除只提交一次", async () => {
    actions.adminListEmailProviders.mockResolvedValue({ ok: true, data: [providerFixture] });
    const { container, unmount } = renderPage();
    await act(async () => {});

    click([...container.querySelectorAll("button")].find((button) => button.textContent === "delete") ?? null);
    const confirm = [...document.querySelectorAll("button")].find(
      (button) => button.textContent === "delete" && button.closest("[data-slot='alert-dialog-content']"),
    );
    if (!(confirm instanceof HTMLElement)) throw new Error("Delete confirmation not found");
    act(() => {
      confirm.click();
      confirm.click();
    });
    await act(async () => {});

    expect(actions.adminDeleteEmailProvider).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("置顶并高亮活动服务，凭据状态可见", async () => {
    actions.adminListEmailProviders.mockResolvedValue({
      ok: true,
      data: [
        { ...providerFixture, id: "p-disabled" },
        { ...providerFixture, id: "p-active", gatewayPriority: 1 },
      ],
    });
    const { container, unmount } = renderPage();
    await act(async () => {});

    const cards = container.querySelectorAll("[data-slot='card'][data-active]");
    expect(cards.length).toBe(2);
    expect(cards[0]).toHaveProperty("dataset.active", "true");
    expect(cards[0]?.className).toContain("ring-primary/25");
    expect(container.textContent).toContain("providerInGateway");
    expect(container.textContent).toContain("credentialConfigured");
    unmount();
  });

  it("编辑 SMTP 时密码字段显示占位且不回显", async () => {
    actions.adminListEmailProviders.mockResolvedValue({ ok: true, data: [providerFixture] });
    const { container, unmount } = renderPage();
    await act(async () => {});

    click([...container.querySelectorAll("button")].find((button) => button.textContent === "editProvider") ?? null);
    const password = document.querySelector("#edit-smtp-password");
    expect(password).toHaveProperty("value", "");
    expect(password?.getAttribute("placeholder")).toBe("passwordPlaceholder");
    unmount();
  });

  it("未配置 SMTP 时展示引导空态", async () => {
    const { container, unmount } = renderPage();
    await act(async () => {});

    expect(container.textContent).toContain("emptyProviders");
    expect(container.textContent).toContain("emptyProvidersDescription");
    expect(container.textContent).toContain("emptyProvidersAction");
    unmount();
  });

  it("空表单保存被客户端必填校验拦截", async () => {
    const { container, unmount } = renderPage();
    await act(async () => {});

    openCreateDialog(container);
    click([...document.querySelectorAll("button")].find((button) => button.textContent === "save") ?? null);
    await act(async () => {});

    expect(actions.adminCreateEmailProvider).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("validationFailed");
    expect(document.querySelector("#smtp-name")?.getAttribute("aria-invalid")).toBe("true");
    expect(document.body.textContent).toContain("fieldRequired");
    unmount();
  });

  it("草稿验证调用连通性校验并提示成功", async () => {
    const { container, unmount } = renderPage();
    await act(async () => {});
    openCreateDialog(container);
    const verifyButton = [...document.querySelectorAll("button")].find((b) => b.textContent === "verify");
    click(verifyButton ?? null);
    await act(async () => {});

    expect(actions.adminVerifyEmailProvider).toHaveBeenCalledWith(
      expect.objectContaining({ host: "", port: 465, secure: true }),
    );
    unmount();
  });

  it("新建保存成功后清空草稿表单", async () => {
    const { container, unmount } = renderPage();
    await act(async () => {});
    openCreateDialog(container);
    input(document.querySelector("#smtp-name"), "Draft SMTP");
    input(document.querySelector("#smtp-host"), "smtp.example.com");
    input(document.querySelector("#smtp-user"), "mailer@example.com");
    input(document.querySelector("#smtp-from-address"), "noreply@example.com");
    input(document.querySelector("#smtp-from-name"), "Draft Sender");
    click([...document.querySelectorAll("button")].find((b) => b.textContent === "save") ?? null);
    await act(async () => {});

    expect(actions.adminCreateEmailProvider).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Draft SMTP", sourceId: "better_auth" }),
    );
    expect(toast.success).toHaveBeenCalledWith("saved");
    expect(document.querySelector("#smtp-name")).toBeNull();
    unmount();
  });

  it("已启用 Provider 可发送测试邮件", async () => {
    actions.adminListEmailProviders.mockResolvedValue({
      ok: true,
      data: [{ ...providerFixture, enabled: true }],
    });
    const { container, unmount } = renderPage();
    await act(async () => {});
    const testButton = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === "testEmail" && b.closest("[data-slot='card'][data-active]"),
    );
    expect(testButton).toBeTruthy();
    click(testButton ?? null);
    await act(async () => {});

    expect(actions.adminSendTestEmail).toHaveBeenCalledWith("p1");
    expect(toast.success).toHaveBeenCalledWith("testSucceeded");
    unmount();
  });

  it("已保存 Provider 可发起连通性验证", async () => {
    actions.adminListEmailProviders.mockResolvedValue({
      ok: true,
      data: [{ ...providerFixture, enabled: true }],
    });
    const { container, unmount } = renderPage();
    await act(async () => {});
    const cardVerify = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === "verify" && b.closest("[data-slot='card'][data-active]"),
    );
    expect(cardVerify).toBeTruthy();
    click(cardVerify ?? null);
    await act(async () => {});

    expect(actions.adminVerifySavedEmailProvider).toHaveBeenCalledWith("p1");
    expect(toast.success).toHaveBeenCalledWith("verifySucceeded");
    unmount();
  });

  it("数据加载异常时展示错误态并可重试", async () => {
    actions.adminListEmailProviders.mockRejectedValue(new Error("network down"));
    const { container, unmount } = renderPage();
    await act(async () => {});

    expect(container.textContent).toContain("loadingFailed");
    actions.adminListEmailProviders.mockResolvedValue({ ok: true, data: [] });
    const retryButton = [...container.querySelectorAll("button")].find((b) => b.textContent?.trim());
    expect(retryButton).toBeTruthy();
    click(retryButton ?? null);
    await act(async () => {});

    expect(container.textContent).not.toContain("loadingFailed");
    unmount();
  });

  it("删除确认框可取消关闭", async () => {
    actions.adminListEmailProviders.mockResolvedValue({ ok: true, data: [providerFixture] });
    const { container, unmount } = renderPage();
    await act(async () => {});

    // 打开删除确认框 → 取消
    click([...container.querySelectorAll("button")].find((b) => b.textContent === "delete") ?? null);
    click(
      [...document.querySelectorAll("button")].find(
        (b) => b.textContent === "cancel" && b.closest("[data-slot='alert-dialog-content']"),
      ) ?? null,
    );
    expect(actions.adminDeleteEmailProvider).not.toHaveBeenCalled();
    expect(document.querySelector("[data-slot='alert-dialog-content']")).toBeNull();

    unmount();
  });

  it("操作失败无错误消息时回退通用文案", async () => {
    actions.adminListEmailProviders.mockResolvedValue({ ok: true, data: [providerFixture] });
    actions.adminDeleteEmailProvider.mockResolvedValue({ ok: false });
    const { container, unmount } = renderPage();
    await act(async () => {});
    click([...container.querySelectorAll("button")].find((b) => b.textContent === "delete") ?? null);
    click(
      [...document.querySelectorAll("button")].find(
        (b) => b.textContent === "delete" && b.closest("[data-slot='alert-dialog-content']"),
      ) ?? null,
    );
    await act(async () => {});

    expect(toast.error).toHaveBeenCalledWith("operationFailed");
    unmount();
  });

  it("场景开关切换经确认后提交更新", async () => {
    actions.adminListEmailScenarios.mockResolvedValue({
      ok: true,
      data: [
        {
          scenario: {
            scenarioKey: "email_verification",
            name: "Account verification",
            enabled: true,
            activeTemplateId: "email_tpl_verify_v1",
          },
          activeTemplate: { id: "email_tpl_verify_v1", name: "Account verification" },
        },
      ],
    });
    actions.adminListEmailTemplates.mockResolvedValue({
      ok: true,
      data: [{ id: "email_tpl_verify_v1", scenario: "email_verification", name: "Account verification" }],
    });
    const { container, unmount } = renderPage();
    await act(async () => {});

    // 场景行开关为唯一非 disabled 的 role=switch（表单区 secure 开关 disabled）；intlayer mock 的 content.status 是字符串，aria-label 不会渲染
    const switchEl = container.querySelector('[role="switch"]:not([disabled])');
    expect(switchEl).not.toBeNull();
    act(() => (switchEl as HTMLElement).click());
    await act(async () => {});

    expect(actions.adminUpdateEmailScenario).toHaveBeenCalledWith({
      scenarioKey: "email_verification",
      enabled: false,
      activeTemplateId: "email_tpl_verify_v1",
    });
    expect(toast.success).toHaveBeenCalledWith("saved");
    unmount();
  });

  it("场景默认模板切换经 Select 提交更新", async () => {
    actions.adminListEmailScenarios.mockResolvedValue({
      ok: true,
      data: [
        {
          scenario: {
            scenarioKey: "email_verification",
            name: "Account verification",
            enabled: true,
            activeTemplateId: "email_tpl_verify_v1",
          },
          activeTemplate: { id: "email_tpl_verify_v1", name: "Account verification" },
        },
      ],
    });
    actions.adminListEmailTemplates.mockResolvedValue({
      ok: true,
      data: [{ id: "email_tpl_verify_v1", scenario: "email_verification", name: "Account verification" }],
    });
    const { unmount } = renderPage();
    await act(async () => {});
    const scenarioSelect = selectProps.find(
      (props) => typeof props.onValueChange === "function" && props.value === "email_tpl_verify_v1",
    );
    expect(scenarioSelect).toBeTruthy();
    act(() => (scenarioSelect!.onValueChange as (value: string) => void)("email_tpl_verify_v1"));
    await act(async () => {});

    expect(actions.adminUpdateEmailScenario).toHaveBeenCalledWith({
      scenarioKey: "email_verification",
      enabled: true,
      activeTemplateId: "email_tpl_verify_v1",
    });
    unmount();
  });

  it("默认邮件语言切换经 Select 提交更新", async () => {
    const { unmount } = renderPage();
    await act(async () => {});
    const localeSelect = selectProps.find(
      (props) => typeof props.onValueChange === "function" && props.value === "zh-CN",
    );
    expect(localeSelect).toBeTruthy();
    act(() => (localeSelect!.onValueChange as (value: string) => void)("en"));
    await act(async () => {});

    expect(actions.adminUpdateEmailDefaultLocale).toHaveBeenCalledWith("en");
    unmount();
  });

  it("投递日志失败行展示统一状态与错误码", async () => {
    actions.adminListEmailDeliveryLogs.mockResolvedValue({
      ok: true,
      data: {
        items: [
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
        ],
        total: 1,
      },
    });
    const { container, unmount } = renderPage();
    await act(async () => {});

    expect(container.textContent).toContain("statusFailed");
    expect(container.textContent).toContain("SMTP_TIMEOUT");
    expect(container.textContent).toContain("user@example.com");

    const row = [...container.querySelectorAll("tr")].find((item) => item.textContent?.includes("SMTP_TIMEOUT"));
    click(row ?? null);
    await act(async () => {});
    const goToProviders = [...document.querySelectorAll("button")].find((item) => item.textContent === "goToProviders");
    expect(goToProviders).toBeTruthy();
    click(goToProviders ?? null);
    expect(container.querySelector("[data-slot='tabs']")?.getAttribute("value")).toBe("providers");
    unmount();
  });
});

describe("EmailManagementPage 概览入口", () => {
  it("配置/场景/日志入口均触发页签跳转", async () => {
    const { container, unmount } = renderPage();
    await act(async () => {});
    const clickText = (text: string) => {
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === text);
      click(button ?? null);
    };
    clickText("overviewConfigureProvider");
    clickText("overviewOpenScenarios");
    clickText("overviewOpenLogs");
    expect(container.textContent).toContain("logs");
    unmount();
  });
});
