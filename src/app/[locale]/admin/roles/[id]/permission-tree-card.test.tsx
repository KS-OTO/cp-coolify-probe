/// <reference lib="dom" />
import { describe, it, expect, mock, beforeEach, afterEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  /* ok */
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { createRoot } from "react-dom/client";

const content = {
  permissionsCard: "权限列表（{count}）",
  permissionsSave: "保存",
  permissionsSaving: "保存中…",
  permissionsSaved: "权限已保存",
  permissionsSaveFailed: "保存失败，请重试",
  adminOnlyBadge: "仅管理员生效",
  adminOnlyScopesHint: "以下授权动作仅管理员生效，自定义角色不可授予",
  builtinPermissionsLocked: "内置角色权限由系统固定，不可在此编辑",
};
mock.module("next-intlayer", () => ({ useIntlayer: () => content }));

const updatePermissions = mock(async (input: { roleId: string; permissions: string[] }) => ({
  ok: true as const,
  data: { permissions: input.permissions },
}));
mock.module("@/actions/roles", () => ({ adminUpdateRolePermissions: updatePermissions }));

// 动态导入边界：mock.module 必须先于组件加载注册（静态导入会先解析依赖）
const { default: PermissionTreeCard } = await import("./permission-tree-card");

const TREE = [
  { key: "users.view", label: "查看用户列表", group: "users" },
  { key: "users.detail", label: "查看用户详情", group: "users" },
  { key: "users.create", label: "新建用户", group: "users" },
  { key: "roles.view", label: "查看角色列表", group: "roles" },
];

afterEach(() => {
  document.body.innerHTML = "";
});

beforeEach(() => {
  updatePermissions.mockClear();
});

function renderTree(overrides: Partial<React.ComponentProps<typeof PermissionTreeCard>> = {}) {
  const c = document.createElement("div");
  document.body.appendChild(c);
  const root = createRoot(c);
  act(() =>
    root.render(
      <PermissionTreeCard roleId="r1" roleName="support" permissions={["users.view"]} tree={TREE} {...overrides} />,
    ),
  );
  return {
    c,
    checkbox: (label: string) => c.querySelector<HTMLElement>(`[aria-label="${label}"]`),
    unmount: () => {
      act(() => root.unmount());
      document.body.removeChild(c);
    },
  };
}

/** 点击 Radix Checkbox（button role=checkbox）并冲刷状态更新 */
async function click(el: HTMLElement | null) {
  if (!el) throw new Error("checkbox not found");
  await act(async () => {
    el.click();
  });
}

describe("PermissionTreeCard 权限树勾选联动", () => {
  it("勾选父节点 → 该组全部子节点被勾选", async () => {
    const { checkbox, unmount } = renderTree();

    await click(checkbox("group-users"));

    expect(checkbox("users.view")?.getAttribute("data-state")).toBe("checked");
    expect(checkbox("users.detail")?.getAttribute("data-state")).toBe("checked");
    expect(checkbox("users.create")?.getAttribute("data-state")).toBe("checked");
    // 其他组不受影响
    expect(checkbox("roles.view")?.getAttribute("data-state")).toBe("unchecked");
    expect(checkbox("group-users")?.getAttribute("data-state")).toBe("checked");
    unmount();
  });

  it("取消父节点 → 该组子节点全部取消；取消单个子节点 → 父节点半选", async () => {
    const { checkbox, unmount } = renderTree();

    // 初始仅 users.view 已勾选 → 父节点半选
    expect(checkbox("group-users")?.getAttribute("data-state")).toBe("indeterminate");

    // 半选态点父节点 → 补齐该组全部子节点
    await click(checkbox("users.detail"));
    expect(checkbox("group-users")?.getAttribute("data-state")).toBe("indeterminate");
    await click(checkbox("group-users"));
    expect(checkbox("users.view")?.getAttribute("data-state")).toBe("checked");
    expect(checkbox("users.detail")?.getAttribute("data-state")).toBe("checked");
    expect(checkbox("users.create")?.getAttribute("data-state")).toBe("checked");
    expect(checkbox("group-users")?.getAttribute("data-state")).toBe("checked");

    // 全选态点父节点 → 取消该组全部子节点
    await click(checkbox("group-users"));
    expect(checkbox("users.view")?.getAttribute("data-state")).toBe("unchecked");
    expect(checkbox("users.detail")?.getAttribute("data-state")).toBe("unchecked");
    expect(checkbox("users.create")?.getAttribute("data-state")).toBe("unchecked");
    expect(checkbox("group-users")?.getAttribute("data-state")).toBe("unchecked");
    unmount();
  });

  it("保存时提交排序后的 RBAC 勾选集合（不含只读 API scope）", async () => {
    const { c, checkbox, unmount } = renderTree();

    await click(checkbox("roles.view"));

    const saveButton = [...c.querySelectorAll("button")].find((btn) => btn.textContent === "保存");
    expect(saveButton?.disabled).toBe(false);
    await act(async () => {
      saveButton?.click();
    });

    expect(updatePermissions).toHaveBeenCalledWith({
      roleId: "r1",
      permissions: ["roles.view", "users.view"],
    });
    // 保存成功后回到未改动状态
    expect(saveButton?.disabled).toBe(true);
    unmount();
  });

  it("保存进行中按钮 busy 且禁用，期间重复点击不重复提交", async () => {
    let resolveSave: (() => void) | undefined;
    updatePermissions.mockImplementationOnce(
      (input) =>
        new Promise((resolve) => {
          resolveSave = () => resolve({ ok: true as const, data: { permissions: input.permissions } });
        }),
    );
    const { c, checkbox, unmount } = renderTree();

    await click(checkbox("roles.view"));
    const saveButton = [...c.querySelectorAll("button")].find((btn) => btn.textContent === "保存");
    await act(async () => {
      saveButton?.click();
    });

    expect(saveButton?.disabled).toBe(true);
    expect(saveButton?.textContent).toBe("保存中…");
    await act(async () => {
      saveButton?.click();
    });
    expect(updatePermissions).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveSave?.();
    });
    expect(saveButton?.textContent).toBe("保存");
    // 服务端回写后基线同步，按钮回到未改动态
    expect(saveButton?.disabled).toBe(true);
    unmount();
  });

  it("保存失败时保留用户勾选", async () => {
    updatePermissions.mockImplementationOnce(async () => ({
      ok: false,
      error: { code: "VALIDATION_ERROR", message: "参数无效" },
    }));
    const { c, checkbox, unmount } = renderTree();

    await click(checkbox("roles.view"));
    const saveButton = [...c.querySelectorAll("button")].find((btn) => btn.textContent === "保存");
    await act(async () => {
      saveButton?.click();
    });

    expect(checkbox("roles.view")?.getAttribute("data-state")).toBe("checked");
    expect(saveButton?.disabled).toBe(false);
    unmount();
  });

  it("仅管理员生效的 API scope 只读展示且不参与保存", async () => {
    const { c, checkbox, unmount } = renderTree();

    const scope = c.querySelector('[data-testid="admin-only-scopes"]');
    expect(scope).not.toBeNull();
    expect(scope?.textContent).toContain("internal:rule-data:read");
    expect(checkbox("internal:rule-data:read")?.hasAttribute("disabled")).toBe(true);
    expect(scope?.textContent).toContain("仅管理员生效");
    unmount();
  });

  it("内置角色只读：无保存按钮且复选框禁用", async () => {
    const { c, checkbox, unmount } = renderTree({ roleName: "admin" });

    expect(c.textContent).toContain("内置角色权限由系统固定");
    expect([...c.querySelectorAll("button")].some((btn) => btn.textContent === "保存")).toBe(false);
    expect(checkbox("users.view")?.hasAttribute("disabled")).toBe(true);
    unmount();
  });
});
