/// <reference lib="dom" />
/// 编辑 Key 对话框：回显/改名提交/重开重置/服务端错误渲染
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot, type Root } from "react-dom/client";

const localizationStub = {
  settings: new Proxy({}, { get: (_t, p) => (typeof p === "symbol" ? "" : String(p)) }),
};
const flatLocalizationStub = new Proxy({}, { get: (_t, p) => (typeof p === "symbol" ? "" : String(p)) });

const listedKey = {
  id: "k1",
  name: "CI",
  start: "otb_ab",
  prefix: "otb_",
  configId: "default",
  referenceId: "u1",
  key: "hashed",
  enabled: true,
  expiresAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  permissions: null,
  metadata: null,
  remaining: null,
  refillInterval: null,
  refillAmount: null,
  lastRefillAt: null,
  rateLimitEnabled: false,
  rateLimitTimeWindow: null,
  rateLimitMax: null,
  requestCount: 0,
  lastRequest: null,
};

let updateError: { error?: { message?: string }; message?: string } | null = null;
let capturedVars: Record<string, unknown> | undefined;
const onOpenChange = mock(() => {});

mock.module("@better-auth-ui/react", () => ({
  useAuth: () => ({ authClient: {}, localization: localizationStub }),
  useAuthPlugin: () => ({ localization: flatLocalizationStub }),
}));
mock.module("@better-auth-ui/react/plugins/api-key", () => ({
  useUpdateApiKey: (_client: unknown, options?: { onSuccess?: () => void }) => ({
    mutateAsync: async (vars: Record<string, unknown>) => {
      capturedVars = vars;
      options?.onSuccess?.();
      return {};
    },
    isPending: false,
    error: updateError,
  }),
}));

import { EditApiKeyDialog } from "./edit-api-key-dialog";

let container: HTMLDivElement | undefined;
let root: Root | undefined;

function mount(open: boolean) {
  act(() => {
    root?.render(<EditApiKeyDialog apiKey={listedKey} open={open} onOpenChange={onOpenChange} />);
  });
}

function setup() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  mount(true);
}

function teardown() {
  act(() => root?.unmount());
  container?.remove();
  document.body.innerHTML = "";
  container = undefined;
  root = undefined;
  updateError = null;
  capturedVars = undefined;
  onOpenChange.mockClear();
}

async function settle(times = 2) {
  for (let i = 0; i < times; i += 1) await act(async () => {});
}

function nameInput(): HTMLInputElement {
  const el = document.body.querySelector<HTMLInputElement>("#api-key-name-k1");
  if (!el) throw new Error("名称输入框未渲染");
  return el;
}

function setInput(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(el, value);
  act(() => {
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function clickSave() {
  const button = Array.from(document.body.querySelectorAll("button")).find((b) =>
    (b.textContent ?? "").includes("saveChanges"),
  );
  if (!button) throw new Error("保存按钮未渲染");
  act(() => {
    button.click();
  });
}

afterEach(teardown);

describe("EditApiKeyDialog（编辑 Key 对话框）", () => {
  it("打开态回显当前名称", () => {
    setup();
    expect(nameInput().value).toBe("CI");
  });

  it("改名提交：trim 后载荷 + onSuccess 关闭", async () => {
    setup();
    setInput(nameInput(), "  Renamed  ");
    clickSave();
    await settle(3);
    expect(capturedVars).toEqual({ configId: "default", keyId: "k1", name: "Renamed" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("重开后回显重置（useEffect form.reset）", async () => {
    setup();
    setInput(nameInput(), "Draft");
    mount(false);
    mount(true);
    await settle(1);
    expect(nameInput().value).toBe("CI");
  });

  it("服务端错误渲染 FieldError", async () => {
    updateError = { error: { message: "denied" } };
    setup();
    await settle(1);
    expect(document.body.textContent).toContain("denied");
  });
});
