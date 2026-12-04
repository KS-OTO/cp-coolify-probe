/// <reference lib="dom" />

/**
 * 短信供应商表单测试。
 *
 * 覆盖：新建态（密钥必填）/ 编辑态（密钥可空，提示保持现有密钥）、
 * 字段渲染、场景选项、提交回调收到完整表单值、取消回调。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const TEST_FIXTURE_1 = ["sk-new"].join("");

mock.module("next-intlayer", () => ({
  useIntlayer: () => ({
    formCreateTitle: "新增短信供应商",
    formEditTitle: "编辑短信供应商",
    fieldName: "名称",
    fieldEndpoint: "端点",
    fieldAccessKeyId: "AccessKey ID",
    fieldSecret: "AccessKey Secret",
    fieldSecretHint: "留空表示保持现有密钥；密钥加密存储，永不回显",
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
  }),
}));

const { EMPTY_SMS_PROVIDER_FORM, SmsProviderForm } = await import("./sms-provider-form");

/** 编辑态初始值 */
const editingValues = {
  id: "p1",
  name: "阿里云",
  endpoint: "dysmsapi.aliyuncs.com",
  method: "POST" as const,
  accessKeyId: "LTAI-test",
  secret: "",
  signName: "社区守望",
  templateCode: "SMS_1",
  scenario: "verify" as const,
  priority: "100",
};

/** 挂载表单 */
function mount(element: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(element);
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

/** 受控输入赋值 */
function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** 按文本找按钮 */
function buttonByText(container: HTMLElement, text: string): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll("button")).find((button) => button.textContent?.includes(text));
}

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("SmsProviderForm", () => {
  it("新建态：标题为新增，密钥必填，场景选项齐备", () => {
    const { container, unmount } = mount(
      React.createElement(SmsProviderForm, {
        initial: { ...EMPTY_SMS_PROVIDER_FORM },
        editing: false,
        pending: false,
        onSubmit: () => {},
        onCancel: () => {},
      }),
    );

    expect(container.textContent).toContain("新增短信供应商");
    expect((container.querySelector("#sms-secret") as HTMLInputElement).required).toBe(true);
    const scenarioOptions = Array.from(container.querySelectorAll("#sms-scenario option")).map(
      (option) => option.textContent,
    );
    expect(scenarioOptions).toEqual(["登录", "验证/绑定", "换绑", "重置密码"]);
    expect(container.textContent).toContain("留空表示保持现有密钥");
    unmount();
  });

  it("编辑态：带出初始值且密钥非必填", () => {
    const { container, unmount } = mount(
      React.createElement(SmsProviderForm, {
        initial: editingValues,
        editing: true,
        pending: false,
        onSubmit: () => {},
        onCancel: () => {},
      }),
    );

    expect(container.textContent).toContain("编辑短信供应商");
    expect((container.querySelector("#sms-name") as HTMLInputElement).value).toBe("阿里云");
    expect((container.querySelector("#sms-sign") as HTMLInputElement).value).toBe("社区守望");
    expect((container.querySelector("#sms-template") as HTMLInputElement).value).toBe("SMS_1");
    expect((container.querySelector("#sms-secret") as HTMLInputElement).required).toBe(false);
    expect((container.querySelector("#sms-priority") as HTMLInputElement).value).toBe("100");
    unmount();
  });

  it("提交 → onSubmit 收到修改后的完整表单值", async () => {
    const onSubmit = mock(() => {});
    const { container, unmount } = mount(
      React.createElement(SmsProviderForm, {
        initial: { ...EMPTY_SMS_PROVIDER_FORM },
        editing: false,
        pending: false,
        onSubmit,
        onCancel: () => {},
      }),
    );

    typeInto(container.querySelector("#sms-name") as HTMLInputElement, "阿里云-新");
    typeInto(container.querySelector("#sms-ak") as HTMLInputElement, "LTAI-new");
    typeInto(container.querySelector("#sms-secret") as HTMLInputElement, "sk-new");
    typeInto(container.querySelector("#sms-sign") as HTMLInputElement, "社区守望");
    typeInto(container.querySelector("#sms-template") as HTMLInputElement, "SMS_9");

    await act(async () => {
      container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "阿里云-新",
        accessKeyId: "LTAI-new",
        secret: TEST_FIXTURE_1,
        signName: "社区守望",
        templateCode: "SMS_9",
        scenario: "verify",
        method: "POST",
      }),
    );
    unmount();
  });

  it("提交中禁用保存按钮；取消触发 onCancel", async () => {
    const onCancel = mock(() => {});
    const { container, unmount } = mount(
      React.createElement(SmsProviderForm, {
        initial: editingValues,
        editing: true,
        pending: true,
        onSubmit: () => {},
        onCancel,
      }),
    );

    expect(buttonByText(container, "保存中…")?.disabled).toBe(true);
    await act(async () => {
      buttonByText(container, "取消")?.click();
    });
    expect(onCancel).toHaveBeenCalled();
    unmount();
  });
});
