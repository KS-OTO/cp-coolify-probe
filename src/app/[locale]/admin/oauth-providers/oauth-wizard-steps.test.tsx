/// <reference lib="dom" />

import { act, useState, type ReactElement } from "react";

/**
 * 向导字段组（第 1–3 步）的字段渲染与受控写回。
 *
 * 页面级流程由 oauth-provider-wizard.test.tsx 覆盖；此处锁定字段本身：
 * 协议切换显示对应端点、编辑态 Provider ID 只读、密钥永不回显、
 * scopes 预设 / 自定义 / 移除与 Enter 添加。
 */
import { afterEach, describe, expect, it } from "bun:test";

import { EMPTY_PROVIDER_FORM, toEditForm, type ProviderForm, type ProviderItem } from "./oauth-provider-form";
import { WizardBasicStep, WizardCredentialsStep, WizardMappingStep } from "./oauth-wizard-steps";
import { PROVIDER_ROLE_CAPABLE, clickEl, findButton, q, renderElement, setInputValue } from "./test-utils";

const ROLE_CAPABLE_ITEM: ProviderItem = {
  ...PROVIDER_ROLE_CAPABLE,
  type: "oidc",
  roleClaim: "roles",
};

/** 受控宿主：把 onChange 写回本地 state，逼近页面真实行为 */
function MappingHarness({ initial }: { initial: Partial<ProviderForm> }): ReactElement {
  const [form, setForm] = useState<ProviderForm>({
    ...EMPTY_PROVIDER_FORM,
    scopes: [],
    ...initial,
  });
  return <WizardMappingStep form={form} onChange={(patch) => setForm((prev) => ({ ...prev, ...patch }))} />;
}

/** 按标签文案找预设 scope 复选框 */
function checkbox(container: ParentNode, scope: string): HTMLInputElement {
  const label = Array.from(container.querySelectorAll("label")).find((node) => node.textContent?.trim() === scope);
  const input = label?.querySelector<HTMLInputElement>('input[type="checkbox"]');
  if (!input) throw new Error(`未找到 scope 复选框：${scope}`);
  return input;
}

/** 按 aria-label 找自定义 scope 移除按钮 */
function removeButton(container: ParentNode, scope: string): Element | null {
  return container.querySelector(`button[aria-label="移除 scope: ${scope}"]`);
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("WizardBasicStep", () => {
  it("OIDC 只展示 discovery；OAuth2 展示三个手动端点", () => {
    const oidc = renderElement(<WizardBasicStep form={{ ...EMPTY_PROVIDER_FORM, type: "oidc" }} onChange={() => {}} />);
    expect(oidc.container.querySelector("#provider-discovery")).not.toBeNull();
    expect(oidc.container.querySelector("#provider-token-url")).toBeNull();
    oidc.unmount();

    const oauth2 = renderElement(
      <WizardBasicStep form={{ ...EMPTY_PROVIDER_FORM, type: "oauth2" }} onChange={() => {}} />,
    );
    expect(oauth2.container.querySelector("#provider-discovery")).toBeNull();
    expect(oauth2.container.querySelector("#provider-auth-url")).not.toBeNull();
    expect(oauth2.container.querySelector("#provider-token-url")).not.toBeNull();
    expect(oauth2.container.querySelector("#provider-userinfo-url")).not.toBeNull();
    oauth2.unmount();
  });

  it("编辑态 Provider ID 只读", () => {
    const view = renderElement(<WizardBasicStep form={toEditForm(ROLE_CAPABLE_ITEM)} onChange={() => {}} />);
    expect(q<HTMLInputElement>(view.container, "#provider-id").disabled).toBe(true);
    view.unmount();
  });
});

describe("WizardCredentialsStep", () => {
  it("密钥输入为 password 类型，新建态不提示留空语义", () => {
    const view = renderElement(<WizardCredentialsStep form={{ ...EMPTY_PROVIDER_FORM }} onChange={() => {}} />);
    const secret = q<HTMLInputElement>(view.container, "#provider-secret");
    expect(secret.type).toBe("password");
    expect(secret.value).toBe("");
    expect(view.container.textContent).not.toContain("留空保持不变");
    view.unmount();
  });

  it("编辑态提示留空保持不变", () => {
    const view = renderElement(<WizardCredentialsStep form={toEditForm(ROLE_CAPABLE_ITEM)} onChange={() => {}} />);
    expect(q<HTMLInputElement>(view.container, "#provider-secret").value).toBe("");
    expect(view.container.textContent).toContain("留空保持不变");
    view.unmount();
  });
});

describe("WizardMappingStep scopes", () => {
  it("勾选预设 scope 写入，取消勾选移除", () => {
    const view = renderElement(<MappingHarness initial={{}} />);
    expect(checkbox(view.container, "roles").checked).toBe(false);
    clickEl(checkbox(view.container, "roles"));
    expect(checkbox(view.container, "roles").checked).toBe(true);
    clickEl(checkbox(view.container, "roles"));
    expect(checkbox(view.container, "roles").checked).toBe(false);
    view.unmount();
  });

  it("自定义 scope 支持逗号分隔、去重与移除", () => {
    const view = renderElement(<MappingHarness initial={{ scopes: ["openid"] }} />);
    const input = q<HTMLInputElement>(view.container, "#provider-custom-scope");
    setInputValue(input, "groups, groups team");
    clickEl(findButton(view.container, "添加"));

    expect(view.container.textContent).toContain("groups");
    expect(view.container.textContent).toContain("team");
    expect(view.container.querySelectorAll("button[aria-label^='移除 scope']").length).toBe(2);

    const remove = removeButton(view.container, "groups");
    expect(remove).not.toBeNull();
    if (remove) clickEl(remove);
    expect(removeButton(view.container, "groups")).toBeNull();
    expect(view.container.textContent).toContain("team");
    view.unmount();
  });

  it("Enter 添加自定义 scope 并清空输入", () => {
    const view = renderElement(<MappingHarness initial={{}} />);
    const input = q<HTMLInputElement>(view.container, "#provider-custom-scope");
    setInputValue(input, "groups");
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });

    expect(removeButton(view.container, "groups")).not.toBeNull();
    expect(q<HTMLInputElement>(view.container, "#provider-custom-scope").value).toBe("");
    view.unmount();
  });
});
