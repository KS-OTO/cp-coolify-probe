/// <reference lib="dom" />
/// 创建 Key 对话框：档位渲染/提交载荷/组织配置过滤（#135/#136 插件化主体）
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { apiKeyExpirationDaysToSeconds } from "@better-auth-ui/core/plugins/api-key";
import { createRoot, type Root } from "react-dom/client";

const localizationStub = {
  settings: new Proxy({}, { get: (_t, p) => (typeof p === "symbol" ? "" : String(p)) }),
};
const flatLocalizationStub = new Proxy({}, { get: (_t, p) => (typeof p === "symbol" ? "" : String(p)) });
const SECRET = "fixture-only-not-a-real-key-123";

interface CreateOptions {
  onSuccess?: (result: { key: string }) => void;
}
const createMock = mock(async (_payload?: unknown, options?: CreateOptions) => {
  options?.onSuccess?.({ key: SECRET });
  return { key: SECRET };
});
const onOpenChange = mock(() => {});

const DEFAULT_CONFIGURATIONS = [{ id: "default", label: "Default", organization: false }];
const DEFAULT_KEY_EXPIRATION = { intervals: [90, 180, 365], defaultInterval: 90, allowNever: true };
let configurations: { id: string; label: string; organization: boolean }[] = DEFAULT_CONFIGURATIONS;
let keyExpiration: { intervals: number[]; defaultInterval: number; allowNever: boolean } | false =
  DEFAULT_KEY_EXPIRATION;

mock.module("@better-auth-ui/react", () => ({
  useAuth: () => ({ authClient: {}, localization: localizationStub }),
  useAuthPlugin: () => ({ configurations, keyExpiration, localization: flatLocalizationStub }),
  useCopyToClipboard: () => ({ copied: false, copy: mock(() => {}), reset: mock(() => {}) }),
}));
mock.module("@better-auth-ui/react/plugins/api-key", () => ({
  useCreateApiKey: () => ({ mutateAsync: createMock, isPending: false }),
}));
mock.module("sonner", () => ({ toast: { success: mock(() => {}), error: mock(() => {}) } }));

import { CreateApiKeyDialog } from "./create-api-key-dialog";

let container: HTMLDivElement | undefined;
let root: Root | undefined;

function mount(props: { organizationId?: string } = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      props.organizationId === undefined ? (
        <CreateApiKeyDialog open onOpenChange={onOpenChange} />
      ) : (
        <CreateApiKeyDialog open onOpenChange={onOpenChange} organizationId={props.organizationId} />
      ),
    );
  });
}

function unmount() {
  act(() => root?.unmount());
  container?.remove();
  document.body.innerHTML = "";
  container = undefined;
  root = undefined;
  configurations = DEFAULT_CONFIGURATIONS;
  keyExpiration = DEFAULT_KEY_EXPIRATION;
  createMock.mockClear();
  onOpenChange.mockClear();
}

async function settle(times = 2) {
  for (let i = 0; i < times; i += 1) await act(async () => {});
}

function clickEl(el: Element) {
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

async function openSelect(trigger: Element): Promise<HTMLElement[]> {
  clickEl(trigger);
  await settle(2);
  return Array.from(document.body.querySelectorAll<HTMLElement>('[role="option"]'));
}

async function selectOption(trigger: Element, optionText: string) {
  const option = (await openSelect(trigger)).find((o) => o.textContent?.includes(optionText));
  if (!option) throw new Error(`未找到下拉选项：${optionText}`);
  clickEl(option);
  await settle(2);
}

function setInput(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(el, value);
  act(() => {
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function findButton(text: string): HTMLButtonElement {
  const button = Array.from(document.body.querySelectorAll("button")).find((b) => (b.textContent ?? "").includes(text));
  if (!button) throw new Error(`按钮未渲染：${text}`);
  return button;
}

function expirationTrigger(): HTMLElement {
  const el = document.body.querySelector<HTMLElement>("#api-key-expiration");
  if (!el) throw new Error("过期档位选择器未渲染");
  return el;
}

function secretInputPresent(): boolean {
  return Array.from(document.body.querySelectorAll<HTMLInputElement>("input")).some((i) => i.value === SECRET);
}

afterEach(unmount);

describe("CreateApiKeyDialog（创建 Key 对话框）", () => {
  it("默认档位 90 天渲染四档选项；取消回调关闭", async () => {
    mount();
    expect(document.body.querySelector<HTMLInputElement>("#api-key-name")?.value).toBe("");
    const options = await openSelect(expirationTrigger());
    expect(options.map((o) => o.textContent)).toEqual(["90 days", "180 days", "365 days", "never"]);
    expect(options.find((o) => o.textContent === "90 days")?.getAttribute("data-state")).toBe("checked");

    clickEl(findButton("cancel"));
    await settle(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("改名 + 选 365 天提交：载荷含名称/expiresIn/configId，成功后关单并弹明文", async () => {
    mount();
    setInput(document.body.querySelector<HTMLInputElement>("#api-key-name")!, "  CI Key  ");
    await selectOption(expirationTrigger(), "365");
    clickEl(findButton("createApiKey"));
    await settle(3);

    expect(createMock).toHaveBeenCalledTimes(1);
    expect(createMock.mock.calls[0]?.[0]).toEqual({
      name: "CI Key",
      expiresIn: apiKeyExpirationDaysToSeconds(365),
      configId: "default",
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    // 一次性明文弹窗展示 secret
    expect(secretInputPresent()).toBe(true);

    // 点击关闭按钮 → handleNewKeyDialogOpenChange(false) → 状态复位
    const dismissBtn = Array.from(document.body.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("dismissNewKey"),
    );
    expect(dismissBtn).toBeDefined();
    const pk = Object.keys(dismissBtn!).find((k) => k.startsWith("__reactProps"));
    const props = (dismissBtn as unknown as Record<string, Record<string, unknown>>)[pk ?? ""];
    act(() => {
      (props.onClick as () => void)?.();
    });
    await settle(1);
    expect(secretInputPresent()).toBe(false);
  });

  it("组织配置过滤：仅 org 配置可选，载荷带 organizationId/configId", async () => {
    configurations = [
      { id: "default", label: "Default", organization: false },
      { id: "organization", label: "Org", organization: true },
    ];
    mount({ organizationId: "org1" });
    setInput(document.body.querySelector<HTMLInputElement>("#api-key-name")!, "Org Key");
    await selectOption(document.body.querySelector<HTMLElement>("#api-key-configuration")!, "Org");
    await selectOption(expirationTrigger(), "never");
    clickEl(findButton("createApiKey"));
    await settle(3);

    expect(createMock.mock.calls[0]?.[0]).toEqual({
      name: "Org Key",
      configId: "organization",
      organizationId: "org1",
    });
  });

  it("keyExpiration=false 且配置不匹配：无档位/配置选择器，回落 organization configId", async () => {
    keyExpiration = false;
    mount({ organizationId: "org2" });
    setInput(document.body.querySelector<HTMLInputElement>("#api-key-name")!, "Org Key");
    expect(document.body.querySelector("#api-key-expiration")).toBeNull();
    expect(document.body.querySelector("#api-key-configuration")).toBeNull();
    clickEl(findButton("createApiKey"));
    await settle(3);

    expect(createMock.mock.calls[0]?.[0]).toEqual({
      name: "Org Key",
      configId: "organization",
      organizationId: "org2",
    });
  });
});
