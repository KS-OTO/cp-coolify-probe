/// <reference lib="dom" />

/**
 * A14 条目筛选行测试：关键词提交时机、下拉回写、未知匹配方式回显。
 *
 * 只断言回调载荷与选项集合；样式类名不在范围内。
 */
import { afterEach, describe, expect, it } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot, type Root } from "react-dom/client";

import { EMPTY_ENTRY_FILTERS, EntriesFilterBar, entryTypeLabel, type EntriesFilters } from "./entries-filter-bar";

/** 字典桩：断言「哪个键被渲染」 */
const content = new Proxy({} as Parameters<typeof EntriesFilterBar>[0]["content"], {
  get: (_target, key: string) => ({ value: key }),
});

let root: Root | null = null;
let host: HTMLDivElement | null = null;

/** 渲染并返回容器 */
function render(node: React.ReactNode): HTMLDivElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(node);
  });
  return host;
}

/** 受控包装：保留组件回写的筛选状态，等价于详情容器的行为 */
function FilterHarness({ onChange }: { onChange: (next: EntriesFilters) => void }) {
  const [filters, setFilters] = React.useState<EntriesFilters>({ ...EMPTY_ENTRY_FILTERS });
  return (
    <EntriesFilterBar
      filters={filters}
      busy={false}
      content={content}
      onChange={(next) => {
        setFilters(next);
        onChange(next);
      }}
    />
  );
}

/** 触发原生 change/input（React 受控组件需要先走原型 setter） */
function setNativeValue(element: HTMLInputElement | HTMLSelectElement, value: string) {
  const prototype = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(element, value);
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
});

describe("A14 条目筛选行", () => {
  it("关键词只在提交时写入筛选，且去掉首尾空白", () => {
    const calls: EntriesFilters[] = [];
    const view = render(<FilterHarness onChange={(next) => calls.push(next)} />);

    const input = view.querySelector("#policy-entries-q") as HTMLInputElement;
    act(() => setNativeValue(input, "  ads.example  "));
    expect(calls).toHaveLength(0);

    act(() => {
      view.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({ q: "ads.example", entryType: "all", origin: "all", enabled: "all" });
  });

  it("三个下拉变化即时回写，且保留已提交的关键词", () => {
    const calls: EntriesFilters[] = [];
    const view = render(<FilterHarness onChange={(next) => calls.push(next)} />);

    const input = view.querySelector("#policy-entries-q") as HTMLInputElement;
    act(() => setNativeValue(input, "ads"));
    act(() => {
      view.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    const [typeSelect, originSelect, enabledSelect] = Array.from(view.querySelectorAll("select"));
    act(() => setNativeValue(typeSelect!, "wildcard"));
    act(() => setNativeValue(originSelect!, "source"));
    act(() => setNativeValue(enabledSelect!, "disabled"));

    expect(calls.at(-1)).toEqual({ q: "ads", entryType: "wildcard", origin: "source", enabled: "disabled" });
    // 匹配方式枚举以 schema 为准（无 url/ip）
    const typeOptions = Array.from(typeSelect!.querySelectorAll("option")).map((option) => option.value);
    expect(typeOptions).toEqual(["all", "domain", "wildcard", "regex", "adblock"]);
  });

  it("未知匹配方式原样回显（契约漂移可被发现）", () => {
    expect(entryTypeLabel("url", content)).toBe("url");
    expect(entryTypeLabel("regex", content)).toBe("entryTypeRegex");
  });
});
