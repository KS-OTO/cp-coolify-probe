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

mock.module("next-intlayer", () => ({
  useIntlayer: () => new Proxy({}, { get: (_target, key) => String(key) }),
}));

const { BackendForm, providerChangeHandler } = await import("./storage-backend-form");

const draft = {
  id: "b1",
  name: "Bucket",
  provider: "s3-compatible" as const,
  endpoint: "https://s3.example.com",
  region: "us-east-1",
  bucket: "assets",
  accessKeyId: "ak",
  secret: "sk",
  publicBaseUrl: "",
  addressing: "auto" as const,
  enabled: true,
  publicRead: true,
};

afterEach(() => {
  document.body.innerHTML = "";
});

describe("storage-backend-form provider switch", () => {
  it("切到 S3 兼容保留 endpoint，切回预设清空旧域名", () => {
    const onChange = mock(() => {});
    providerChangeHandler(onChange, "https://old.example.com")("s3-compatible");
    providerChangeHandler(onChange, "https://old.example.com")("tencent-cos");
    expect(onChange.mock.calls).toEqual([
      [{ provider: "s3-compatible", endpoint: "https://old.example.com" }],
      [{ provider: "tencent-cos", endpoint: "" }],
    ]);
  });

  it("表单字段与开关回调回传草稿补丁，按钮可触发", async () => {
    const onChange = mock(() => {});
    const onSave = mock(() => {});
    const onTest = mock(() => {});
    const onCancel = mock(() => {});
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        React.createElement(BackendForm, {
          draft,
          busy: false,
          onChange,
          onSave,
          onTest,
          onCancel,
        }),
      );
    });

    const setInput = (id: string, value: string) => {
      const input = document.querySelector(id) as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    for (const id of [
      "#storage-name",
      "#storage-region",
      "#storage-bucket",
      "#storage-endpoint",
      "#storage-ak",
      "#storage-sk",
      "#storage-public",
    ]) {
      setInput(id, "v");
    }
    for (const id of ["#storage-enabled", "#storage-public-read"]) {
      (document.querySelector(id) as HTMLElement).click();
    }
    for (const id of ["#storage-provider", "#storage-addressing"]) {
      await act(async () => (document.querySelector(id) as HTMLElement).click());
      const option = [...document.querySelectorAll("[role='option']")].find(
        (node) => node.textContent === "path" || node.textContent === "providerS3",
      );
      await act(async () => (option as HTMLElement | undefined)?.click());
    }
    for (const button of container.querySelectorAll("button")) {
      (button as HTMLElement).click();
    }

    expect(onChange).toHaveBeenCalled();
    expect(onSave).toHaveBeenCalled();
    expect(onTest).toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalled();
    await act(async () => root.unmount());
    container.remove();
  });
});
