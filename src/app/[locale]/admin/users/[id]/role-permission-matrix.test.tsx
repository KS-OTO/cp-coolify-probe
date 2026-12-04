/// <reference lib="dom" />

/**
 * RolePermissionMatrix 测试（只读矩阵）。
 *
 * - admin → 官方全集（含 impersonate-admins）
 * - normal-user / paid-user → 空集（显示「无」）
 * - 自定义角色 → 无内置语句提示
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已注册 */
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { createRoot } = await import("react-dom/client");

import React, { act } from "react";

mock.module("next-intlayer", () => ({
  useIntlayer: () => ({
    colResource: "资源",
    colPermission: "权限",
    permissionsNone: "无",
    permissionsNoBuiltin: "自定义角色没有官方内置语句",
    permissionsReadOnlyNote: "只读展示官方默认语句",
  }),
}));

const { RolePermissionMatrix } = await import("./role-permission-matrix");

let root: ReturnType<typeof createRoot> | undefined;

function mount(role: string): HTMLElement {
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(React.createElement(RolePermissionMatrix, { role })));
  return container;
}

afterEach(() => {
  if (root) act(() => root!.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

describe("RolePermissionMatrix", () => {
  it("admin：展示官方全集（含 impersonate-admins）与只读说明", () => {
    const container = mount("admin");
    expect(container.textContent).toContain("user");
    expect(container.textContent).toContain("session");
    expect(container.textContent).toContain("impersonate-admins");
    expect(container.textContent).toContain("只读展示官方默认语句");
  });

  it("normal-user / paid-user：空集显示「无」", () => {
    for (const role of ["normal-user", "paid-user"]) {
      const container = mount(role);
      expect(container.textContent).toContain("无");
      expect(container.textContent).not.toContain("impersonate-admins");
      act(() => root!.unmount());
      root = undefined;
    }
  });

  it("自定义角色：无内置语句提示", () => {
    const container = mount("custom-role");
    expect(container.textContent).toContain("自定义角色没有官方内置语句");
  });
});
