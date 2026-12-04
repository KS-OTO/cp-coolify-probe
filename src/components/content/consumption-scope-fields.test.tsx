/// <reference lib="dom" />

/**
 * 用户故事：作为运营，配置消费范围时渠道至少保留一项，
 * 可见角色在「全部可见（null）」与「指定角色列表」间切换，取消最后一个角色回到全部可见。
 */
import { afterEach, describe, it, expect } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act, useState } from "react";

import { createRoot } from "react-dom/client";

import { ConsumptionScopeFields, type ConsumptionScopeValue } from "./consumption-scope-fields";

const ALL_VISIBLE: ConsumptionScopeValue = { channels: ["web"], visibleToRoles: null };

const LABELS = {
  channels: "消费渠道",
  channelWeb: "Web",
  channelApi: "API",
  roles: "可见角色",
  allRoles: "全部角色可见",
  roleHint: "提示",
};

const ROLE_OPTIONS = [
  { name: "admin", label: "管理员" },
  { name: "user", label: "普通用户" },
];

function ScopeHarness({ initial }: { initial: ConsumptionScopeValue }) {
  const [value, setValue] = useState(initial);
  return React.createElement(ConsumptionScopeFields, {
    value,
    onChange: setValue,
    roleOptions: ROLE_OPTIONS,
    labels: LABELS,
  });
}

function renderScope(initial: ConsumptionScopeValue) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(React.createElement(ScopeHarness, { initial })));
  return {
    container,
    /** 按序号取复选框（0=web 1=api 2=全部可见 3+=角色） */
    checkbox: (index: number) => container.querySelectorAll('[role="checkbox"]')[index],
    unmount: () => act(() => root.unmount()),
  };
}

function toggle(element: Element | null) {
  if (!(element instanceof HTMLElement)) throw new Error("Checkbox not found");
  act(() => element.click());
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("ConsumptionScopeFields（消费范围表单块）", () => {
  it("渲染渠道与角色标签（全部可见态无角色多选）", () => {
    const { container, unmount } = renderScope(ALL_VISIBLE);

    expect(container.textContent).toContain("消费渠道");
    expect(container.textContent).toContain("Web");
    expect(container.textContent).toContain("API");
    expect(container.textContent).toContain("全部角色可见");
    expect(container.querySelectorAll('[role="checkbox"]').length).toBe(3);

    unmount();
  });

  it("勾选新渠道追加进列表", () => {
    const { checkbox, unmount } = renderScope(ALL_VISIBLE);
    expect(checkbox(0)?.getAttribute("aria-checked")).toBe("true");
    expect(checkbox(1)?.getAttribute("aria-checked")).toBe("false");

    toggle(checkbox(1));
    expect(checkbox(1)?.getAttribute("aria-checked")).toBe("true");

    unmount();
  });

  it("尝试取消最后一个渠道被阻止（至少保留一项）", () => {
    const { checkbox, unmount } = renderScope(ALL_VISIBLE);

    toggle(checkbox(0));
    expect(checkbox(0)?.getAttribute("aria-checked")).toBe("true");

    unmount();
  });

  it("全部可见 → 取消勾选进入指定角色态并出现角色多选", () => {
    const { container, checkbox, unmount } = renderScope(ALL_VISIBLE);
    expect(container.querySelectorAll('[role="checkbox"]').length).toBe(3);

    toggle(checkbox(2));
    expect(checkbox(2)?.getAttribute("aria-checked")).toBe("false");
    expect(container.querySelectorAll('[role="checkbox"]').length).toBe(5);

    unmount();
  });

  it("勾选与取消角色：取消最后一个角色回到全部可见（null）", () => {
    const { container, checkbox, unmount } = renderScope({
      channels: ["web", "api"],
      visibleToRoles: [],
    });

    // 指定角色态：勾选 admin
    toggle(checkbox(3));
    expect(checkbox(3)?.getAttribute("aria-checked")).toBe("true");

    // 再次点击取消 → 回到全部可见
    toggle(checkbox(3));
    expect(checkbox(2)?.getAttribute("aria-checked")).toBe("true");
    expect(container.querySelectorAll('[role="checkbox"]').length).toBe(3);

    unmount();
  });
});
