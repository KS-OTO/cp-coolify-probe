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

const selectProps: Array<Record<string, unknown>> = [];
const slot =
  (name: string) =>
  ({ children, ...props }: { children?: React.ReactNode } & Record<string, unknown>) =>
    React.createElement("div", { ...props, "data-slot": name }, children);

mock.module("@/components/ui/select", () => ({
  Select: (props: Record<string, unknown>) => {
    selectProps.push(props);
    const rest = { ...props };
    delete rest.onValueChange;
    return slot("select")(rest);
  },
  SelectTrigger: slot("select-trigger"),
  SelectValue: slot("select-value"),
  SelectContent: slot("select-content"),
  SelectGroup: slot("select-group"),
  SelectItem: slot("select-item"),
}));

const { LogFilterBar } = await import("./log-filter-bar");
const content = new Proxy({}, { get: (_target, key) => String(key) }) as import("./smtp-fields").EmailContent;

afterEach(() => {
  document.body.innerHTML = "";
});

describe("LogFilterBar", () => {
  it("状态筛选与关键词提交分别回传", async () => {
    const onPatch = mock(() => {});
    const onKeywordChange = mock(() => {});
    const onSearch = mock(() => {});
    const onRefresh = mock(() => {});
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        React.createElement(LogFilterBar, {
          content,
          filters: {
            status: "all",
            scenario: "all",
            providerId: "all",
            keyword: "",
            page: 1,
          },
          scenarios: [{ scenario: { scenarioKey: "email_verification", name: "Verify email" } }],
          providers: [{ id: "p1", name: "Aliyun" }],
          loading: false,
          lastUpdatedAt: new Date("2026-08-13T10:00:00.000Z"),
          onPatch,
          onKeywordChange,
          onSearch,
          onRefresh,
          formatTime: (value: Date) => value.toISOString(),
        }),
      );
    });
    const keyword = container.querySelector("input");
    expect(keyword?.getAttribute("placeholder")).toBe("keywordPlaceholder");
    expect(container.textContent).toContain("refresh");

    const statusSelect = selectProps[0];
    const onStatusChange = statusSelect?.onValueChange as ((value: string) => void) | undefined;
    expect(onStatusChange).toBeTruthy();
    act(() => {
      onStatusChange?.("failed");
    });
    expect(onPatch).toHaveBeenCalledWith({ status: "failed" });

    const scenarioChange = selectProps[1]?.onValueChange as ((value: string) => void) | undefined;
    act(() => scenarioChange?.("email_verification"));
    expect(onPatch).toHaveBeenCalledWith({ scenario: "email_verification" });

    const providerChange = selectProps[2]?.onValueChange as ((value: string) => void) | undefined;
    act(() => providerChange?.("p1"));
    expect(onPatch).toHaveBeenCalledWith({ providerId: "p1" });

    const refresh = [...container.querySelectorAll("button")].find((item) => item.textContent === "refresh");
    act(() => refresh?.click());
    expect(onRefresh).toHaveBeenCalled();

    expect(keyword).not.toBeNull();
    act(() => {
      if (keyword) {
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setValue?.call(keyword, "rcpt");
        keyword.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    expect(onKeywordChange).toHaveBeenCalled();

    const form = container.querySelector("form");
    act(() => form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(onSearch).toHaveBeenCalled();

    await act(async () => root.unmount());
    container.remove();
  });
});
