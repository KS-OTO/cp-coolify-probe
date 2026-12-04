/// <reference lib="dom" />

/**
 * OrganizationTableViewOptions 测试。
 *
 * - 渲染列名开关，勾选状态来自 columns[].visible
 * - 切换 → onVisibleChange(!visible)
 * - disabled 时触发器禁用
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

type StubProps = {
  children?: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  checked?: boolean;
  onCheckedChange?: (checked: boolean | "indeterminate") => void;
};

mock.module("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: StubProps) => React.createElement(React.Fragment, null, children),
  DropdownMenuTrigger: ({ children, disabled }: StubProps) =>
    React.createElement("button", { type: "button", disabled }, children),
  DropdownMenuContent: ({ children }: StubProps) =>
    React.createElement("div", { "data-slot": "dropdown-menu-content" }, children),
  DropdownMenuGroup: ({ children }: StubProps) =>
    React.createElement("div", { "data-slot": "dropdown-menu-group" }, children),
  DropdownMenuCheckboxItem: ({ children, checked, onCheckedChange }: StubProps) =>
    React.createElement(
      "button",
      {
        type: "button",
        "data-slot": "dropdown-menu-checkbox-item",
        "data-checked": String(checked),
        onClick: () => onCheckedChange?.(!checked),
      },
      children,
    ),
}));

const { OrganizationTableViewOptions } = await import("./organization-table-view-options");

const localization = { columns: "Columns" } as never;

afterEach(() => {
  document.body.innerHTML = "";
});

function render(disabled?: boolean) {
  const onRoleVisibleChange = mock(() => {});
  const onTeamsVisibleChange = mock(() => {});
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);

  act(() => {
    root.render(
      React.createElement(OrganizationTableViewOptions, {
        columns: [
          {
            id: "role",
            label: "Role",
            visible: true,
            onVisibleChange: onRoleVisibleChange,
          },
          {
            id: "teams",
            label: "Teams",
            visible: false,
            onVisibleChange: onTeamsVisibleChange,
          },
        ],
        ...(disabled !== undefined ? { disabled } : {}),
        localization,
      }),
    );
  });

  return {
    container,
    onRoleVisibleChange,
    onTeamsVisibleChange,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("OrganizationTableViewOptions", () => {
  it("渲染列开关及其可见状态", () => {
    const { container, unmount } = render();

    const items = Array.from(container.querySelectorAll('[data-slot="dropdown-menu-checkbox-item"]'));
    expect(items.map((item) => item.textContent)).toEqual(["Role", "Teams"]);
    expect(items[0]?.getAttribute("data-checked")).toBe("true");
    expect(items[1]?.getAttribute("data-checked")).toBe("false");

    unmount();
  });

  it("切换列可见性 → onVisibleChange 取反值", () => {
    const { container, onRoleVisibleChange, onTeamsVisibleChange, unmount } = render();

    const items = container.querySelectorAll<HTMLButtonElement>('[data-slot="dropdown-menu-checkbox-item"]');
    act(() => items[0]?.click());
    act(() => items[1]?.click());

    expect(onRoleVisibleChange).toHaveBeenCalledWith(false);
    expect(onTeamsVisibleChange).toHaveBeenCalledWith(true);

    unmount();
  });

  it("disabled：触发器禁用", () => {
    const { container, unmount } = render(true);
    expect(container.querySelector("button")?.disabled).toBe(true);
    unmount();
  });
});
