/// <reference lib="dom" />

/**
 * 短信通道管理页测试。
 *
 * 覆盖：加载态 → 列表渲染（启用标记/密钥状态）、空态、加载失败、启用切换、
 * 测试发送（号码校验 / 成功 / 失败）、删除确认（停用行可删、取消不触达）、
 * 新增与编辑表单联动。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const listProviders = mock(async () => ({ ok: true, data: [] }));
const saveProvider = mock(async () => ({ ok: true, data: { id: "p1" } }));
const setActive = mock(async () => ({ ok: true, data: { ok: true } }));
const testSend = mock(async () => ({ ok: true, data: { requestId: "req-1" } }));
const deleteProvider = mock(async () => ({ ok: true, data: { ok: true } }));

mock.module("@/actions/sms-settings", () => ({
  adminListSmsProviders: listProviders,
  adminSaveSmsProvider: saveProvider,
  adminSetActiveSmsProvider: setActive,
  adminTestSendSms: testSend,
  adminDeleteSmsProvider: deleteProvider,
}));

mock.module("sonner", () => ({
  toast: { success: mock(() => {}), error: mock(() => {}) },
}));

/** 字典（与 admin-sms 默认值一致的精简版） */
const ADMIN_SMS_DICT = {
  title: "短信通道",
  description: "配置短信供应商",
  listTitle: "供应商列表",
  empty: "尚未配置短信通道",
  enabled: "生效中",
  disabled: "未启用",
  enable: "启用",
  disable: "停用",
  edit: "编辑",
  delete: "删除",
  deleteConfirmTitle: "删除短信通道？",
  deleteConfirmDescription: "删除后不可恢复，密钥与配置将一并移除；请确认该通道已停用",
  deleted: "已删除",
  create: "新增供应商",
  formCreateTitle: "新增短信供应商",
  formEditTitle: "编辑短信供应商",
  fieldName: "名称",
  fieldEndpoint: "端点",
  fieldAccessKeyId: "AccessKey ID",
  fieldSecret: "AccessKey Secret",
  fieldSecretHint: "留空表示保持现有密钥",
  fieldSecretConfigured: "密钥已配置",
  fieldSignName: "短信签名",
  fieldTemplateCode: "模板 CODE",
  fieldScenario: "首选场景",
  fieldMethod: "请求方法",
  fieldPriority: "排序权重",
  scenarioLogin: "登录",
  scenarioVerify: "验证/绑定",
  scenarioChangePhone: "换绑",
  scenarioReset: "重置密码",
  save: "保存",
  saving: "保存中…",
  cancel: "取消",
  testTitle: "测试发送",
  testPhoneLabel: "测试手机号",
  testSend: "发送测试短信",
  testSending: "发送中…",
  testSent: "测试短信已提交",
  saved: "已保存",
  activated: "已切换生效通道",
  loadFailed: "加载失败",
  saveFailed: "保存失败",
  testFailed: "测试发送失败",
  invalidInput: "请检查必填项与手机号格式",
  errInvalidPhone: "手机号格式不正确",
  errNoActiveProvider: "未启用任何短信通道",
  errProviderRejected: "供应商拒绝：请检查签名、模板与账户余额",
  errRateLimited: "供应商限流，请稍后重试",
  errNetwork: "网络异常，无法连接短信网关",
  errCredential: "密钥解密失败，请重新填写 AccessKey Secret",
  errEndpoint: "端点不可用",
  errGeneric: "操作失败，请稍后重试",
};

/** semantic 字典（LoadingState/EmptyState 消费） */
const SEMANTIC_DICT = {
  "semantic.emptyTitle": "暂无数据",
  "semantic.errorTitle": "加载失败",
  "semantic.forbiddenTitle": "没有权限",
  "semantic.loading": "加载中...",
  "semantic.retry": "重试",
};
/** admin-pages 字典（ConfirmDialog 的取消/进行中文案） */
const ADMIN_PAGES_DICT = {
  "admin-pages.cancel": "取消",
  "admin-pages.deleting": "删除中...",
};

mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) =>
    key === "semantic" ? SEMANTIC_DICT : key === "admin-pages" ? ADMIN_PAGES_DICT : ADMIN_SMS_DICT,
}));

const { default: AdminSmsPage } = await import("./page");

/** 供应商行（`/system/sms/providers` 输出） */
const providerRow = {
  id: "p1",
  name: "阿里云",
  enabled: true,
  endpoint: "dysmsapi.aliyuncs.com",
  method: "POST" as const,
  accessKeyId: "LTAI-test",
  secretConfigured: true,
  signName: "社区守望",
  templateCode: "SMS_1",
  scenario: "verify",
  priority: 100,
};

/** 挂载页面并等待首帧加载完成 */
async function mount() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(React.createElement(AdminSmsPage));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

/** 按文本查找按钮 */
function buttonByText(container: HTMLElement, text: string): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll("button")).find((button) => button.textContent?.includes(text));
}

/** 受控输入赋值 */
function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  listProviders.mockReset();
  listProviders.mockResolvedValue({ ok: true, data: [providerRow] });
  saveProvider.mockReset();
  saveProvider.mockResolvedValue({ ok: true, data: { id: "p1" } });
  setActive.mockReset();
  setActive.mockResolvedValue({ ok: true, data: { ok: true } });
  testSend.mockReset();
  testSend.mockResolvedValue({ ok: true, data: { requestId: "req-1" } });
  deleteProvider.mockReset();
  deleteProvider.mockResolvedValue({ ok: true, data: { ok: true } });
});

describe("加载与列表", () => {
  it("渲染供应商行（名称/签名/模板/端点/启用标记）", async () => {
    const { container, unmount } = await mount();
    expect(listProviders).toHaveBeenCalled();
    expect(container.textContent).toContain("阿里云");
    expect(container.textContent).toContain("社区守望");
    expect(container.textContent).toContain("SMS_1");
    expect(container.textContent).toContain("dysmsapi.aliyuncs.com");
    expect(container.textContent).toContain("生效中");
    expect(container.textContent).toContain("密钥已配置");
    unmount();
  });

  it("空列表 → 空态文案与新增入口", async () => {
    listProviders.mockResolvedValue({ ok: true, data: [] });
    const { container, unmount } = await mount();
    expect(buttonByText(container, "新增供应商")).toBeDefined();
    // 空态由 LoadingState/EmptyState 渲染（semantic 字典文案）
    expect(container.textContent).toContain("暂无数据");
    unmount();
  });

  it("权限不足 → 禁止访问空态（不渲染列表与重试）", async () => {
    listProviders.mockResolvedValue({ ok: false, error: { code: "FORBIDDEN", message: "x" } });
    const { container, unmount } = await mount();
    expect(container.textContent).toContain("没有权限");
    expect(container.textContent).not.toContain("加载失败");
    unmount();
  });

  it("其它失败 → 错误态（不渲染列表）", async () => {
    listProviders.mockResolvedValue({ ok: false, error: { code: "INTERNAL_ERROR", message: "x" } });
    const { container, unmount } = await mount();
    expect(container.textContent).toContain("加载失败");
    unmount();
  });
});

describe("启用切换", () => {
  it("点击停用 → setActive(null)", async () => {
    const { container, unmount } = await mount();
    await act(async () => {
      buttonByText(container, "停用")?.click();
    });
    expect(setActive).toHaveBeenCalledWith({ id: null });
    unmount();
  });

  it("未启用行 → 点击启用传该行 ID", async () => {
    listProviders.mockResolvedValue({ ok: true, data: [{ ...providerRow, enabled: false }] });
    const { container, unmount } = await mount();
    await act(async () => {
      buttonByText(container, "启用")?.click();
    });
    expect(setActive).toHaveBeenCalledWith({ id: "p1" });
    unmount();
  });
});

describe("删除通道", () => {
  it("生效行删除按钮禁用（须先停用）", async () => {
    const { container, unmount } = await mount();
    const button = container.querySelector<HTMLButtonElement>('[data-testid="sms-provider-delete-p1"]');
    expect(button).not.toBeNull();
    expect(button?.disabled).toBe(true);
    unmount();
  });

  it("停用行：确认后调用删除并刷新列表", async () => {
    listProviders.mockResolvedValue({ ok: true, data: [{ ...providerRow, enabled: false }] });
    const { container, unmount } = await mount();
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="sms-provider-delete-p1"]')?.click();
    });
    expect(document.querySelector("[data-slot='alert-dialog-content']")).not.toBeNull();

    const confirm = [...document.querySelectorAll("button")].find(
      (button) => button.textContent === "删除" && button.closest("[data-slot='alert-dialog-content']"),
    );
    await act(async () => {
      confirm?.click();
    });

    expect(deleteProvider).toHaveBeenCalledWith({ id: "p1" });
    expect(document.querySelector("[data-slot='alert-dialog-content']")).toBeNull();
    unmount();
  });

  it("取消确认 → 不调用删除", async () => {
    listProviders.mockResolvedValue({ ok: true, data: [{ ...providerRow, enabled: false }] });
    const { container, unmount } = await mount();
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="sms-provider-delete-p1"]')?.click();
    });
    const cancel = [...document.querySelectorAll("button")].find(
      (button) => button.textContent === "取消" && button.closest("[data-slot='alert-dialog-content']"),
    );
    await act(async () => {
      cancel?.click();
    });
    expect(deleteProvider).not.toHaveBeenCalled();
    expect(document.querySelector("[data-slot='alert-dialog-content']")).toBeNull();
    unmount();
  });
});

describe("测试发送", () => {
  it("号码非法 → 不调用 action", async () => {
    const { container, unmount } = await mount();
    await act(async () => {
      buttonByText(container, "发送测试短信")?.click();
    });
    expect(testSend).not.toHaveBeenCalled();
    unmount();
  });

  it("号码合法 → 调用 action 并透传 channel id", async () => {
    const { container, unmount } = await mount();
    typeInto(container.querySelector("#sms-test-phone") as HTMLInputElement, "18228523819");
    await act(async () => {
      buttonByText(container, "发送测试短信")?.click();
    });
    expect(testSend).toHaveBeenCalledWith({
      providerId: "p1",
      phoneNumber: "18228523819",
      scenario: "verify",
    });
    unmount();
  });

  it("发送失败（稳定错误码）→ toast 本地化文案", async () => {
    const { toast } = await import("sonner");
    testSend.mockResolvedValue({ ok: false, error: { code: "CONFLICT", message: "SMS_PROVIDER_REJECTED" } });
    const { container, unmount } = await mount();
    typeInto(container.querySelector("#sms-test-phone") as HTMLInputElement, "18228523819");
    await act(async () => {
      buttonByText(container, "发送测试短信")?.click();
    });
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("供应商拒绝"));
    unmount();
  });
});

describe("表单联动", () => {
  it("新增 → 渲染表单并提交（新建无 id）", async () => {
    const { container, unmount } = await mount();
    act(() => buttonByText(container, "新增供应商")?.click());
    expect(container.textContent).toContain("新增短信供应商");

    await act(async () => {
      container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(saveProvider).toHaveBeenCalled();
    const payload = saveProvider.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload.id).toBeUndefined();
    unmount();
  });

  it("编辑 → 表单带出该行数据并提交 update（含 id）", async () => {
    const { container, unmount } = await mount();
    act(() => buttonByText(container, "编辑")?.click());
    expect(container.textContent).toContain("编辑短信供应商");
    expect((container.querySelector("#sms-sign") as HTMLInputElement).value).toBe("社区守望");

    await act(async () => {
      container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(saveProvider).toHaveBeenCalledWith(expect.objectContaining({ id: "p1" }));
    unmount();
  });
});
