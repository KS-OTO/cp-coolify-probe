/// <reference lib="dom" />

/**
 * OrganizationApiKeys 测试。
 *
 * - 创建者（memberRole 命中 creatorRole）→ 绕过权限查询，全部操作可见
 * - 非创建者且具备 apiKey:read → 渲染列表，创建/编辑/删除按钮按权限隐藏
 * - 非创建者缺少 apiKey:read → 不渲染列表
 * - memberRole 或权限查询进行中 → 以 isPending 渲染骨架
 * - organizationId/className 透传给 ApiKeys
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as realAuthUi from "@better-auth-ui/react";
import * as realOrganizationHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot, type Root } from "react-dom/client";

type PermissionQuery = { data?: { success?: boolean }; isPending: boolean };
type PermissionOptions = {
  enabled?: boolean;
  organizationId: string;
  permissions: { apiKey: string[] };
};

let memberRoleState: { data?: { role?: string }; isPending: boolean } = {
  data: { role: "owner" },
  isPending: false,
};
const permissionStates: Record<string, PermissionQuery> = {};
const permissionOptions: PermissionOptions[] = [];
const apiKeysProps: Record<string, unknown>[] = [];

function granted(success: boolean, isPending = false): PermissionQuery {
  return { data: { success }, isPending };
}

mock.module("@better-auth-ui/react", () => ({
  ...realAuthUi,
  useAuth: () => ({ authClient: { id: "client" } }),
  useAuthPlugin: () => ({ creatorRole: "owner" }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...realOrganizationHooks,
  useActiveMemberRole: () => memberRoleState,
  useHasPermission: (_client: unknown, options: PermissionOptions) => {
    permissionOptions.push(options);
    const action = options.permissions.apiKey[0] ?? "";
    return permissionStates[action] ?? granted(false);
  },
}));

mock.module("@/lib/auth/organization-plugin", () => ({
  organizationPlugin: { creatorRole: "owner" },
}));

mock.module("./api-keys", () => ({
  ApiKeys: (props: Record<string, unknown>) => {
    apiKeysProps.push(props);
    return React.createElement("div", {
      "data-testid": "api-keys",
      "data-pending": String(props.isPending),
      "data-hide-create": String(props.hideCreate),
      "data-hide-delete": String(props.hideDelete),
      "data-hide-update": String(props.hideUpdate),
      "data-organization-id": String(props.organizationId),
      "data-class": String(props.className),
    });
  },
}));

// mock.module 需在模块加载前注册，故动态导入被测组件（测试加载边界豁免）。
const { OrganizationApiKeys } = await import("./organization-api-keys");

let container: HTMLDivElement | undefined;
let root: Root | undefined;

function mount(
  props: { className?: string; organizationId: string; organizationSlug: string } = {
    organizationId: "org1",
    organizationSlug: "acme",
  },
) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      React.createElement(OrganizationApiKeys, {
        className: props.className,
        organizationId: props.organizationId,
        organizationSlug: props.organizationSlug,
      }),
    );
  });
}

function unmount() {
  act(() => root?.unmount());
  container?.remove();
  document.body.innerHTML = "";
  container = undefined;
  root = undefined;
}

function rendered(): HTMLElement | null {
  return document.body.querySelector('[data-testid="api-keys"]');
}

beforeEach(() => {
  memberRoleState = { data: { role: "member" }, isPending: false };
  permissionOptions.length = 0;
  apiKeysProps.length = 0;
  for (const action of ["read", "create", "update", "delete"]) {
    permissionStates[action] = granted(false);
  }
});

describe("OrganizationApiKeys（组织作用域 API Key 列表）", () => {
  it("创建者 → 权限查询禁用且全部操作可见", () => {
    memberRoleState = { data: { role: "owner" }, isPending: false };
    mount({ organizationId: "org1", organizationSlug: "acme" });
    const node = rendered();
    expect(node).not.toBeNull();
    expect(node?.getAttribute("data-pending")).toBe("false");
    expect(node?.getAttribute("data-hide-create")).toBe("false");
    expect(node?.getAttribute("data-hide-delete")).toBe("false");
    expect(node?.getAttribute("data-hide-update")).toBe("false");
    expect(node?.getAttribute("data-organization-id")).toBe("org1");
    expect(permissionOptions).toHaveLength(4);
    for (const options of permissionOptions) {
      expect(options.enabled).toBe(false);
      expect(options.organizationId).toBe("org1");
    }
    unmount();
  });

  it("多角色命中 creatorRole → 视为创建者", () => {
    memberRoleState = { data: { role: "admin,owner" }, isPending: false };
    mount();
    expect(rendered()?.getAttribute("data-hide-create")).toBe("false");
    expect(permissionOptions.every((options) => options.enabled === false)).toBe(true);
    unmount();
  });

  it("非创建者且具备 read → 渲染列表，无 create/update/delete 权限时隐藏操作", () => {
    permissionStates.read = granted(true);
    mount();
    const node = rendered();
    expect(node).not.toBeNull();
    expect(node?.getAttribute("data-hide-create")).toBe("true");
    expect(node?.getAttribute("data-hide-update")).toBe("true");
    expect(node?.getAttribute("data-hide-delete")).toBe("true");
    // 非创建者：权限查询启用
    expect(permissionOptions.every((options) => options.enabled === true)).toBe(true);
    unmount();
  });

  it("非创建者具备全部权限 → 操作全部可见", () => {
    for (const action of ["read", "create", "update", "delete"]) {
      permissionStates[action] = granted(true);
    }
    mount();
    const node = rendered();
    expect(node?.getAttribute("data-hide-create")).toBe("false");
    expect(node?.getAttribute("data-hide-update")).toBe("false");
    expect(node?.getAttribute("data-hide-delete")).toBe("false");
    unmount();
  });

  it("非创建者缺少 read → 不渲染列表", () => {
    mount();
    expect(rendered()).toBeNull();
    unmount();
  });

  it("memberRole 查询中 → 以 isPending 渲染并隐藏全部操作", () => {
    memberRoleState = { isPending: true };
    mount();
    const node = rendered();
    expect(node?.getAttribute("data-pending")).toBe("true");
    expect(node?.getAttribute("data-hide-create")).toBe("true");
    expect(node?.getAttribute("data-hide-update")).toBe("true");
    expect(node?.getAttribute("data-hide-delete")).toBe("true");
    unmount();
  });

  it("权限查询未完成 → 以 isPending 渲染", () => {
    permissionStates.read = granted(false, true);
    mount();
    expect(rendered()?.getAttribute("data-pending")).toBe("true");
    unmount();
  });

  it("className 透传给 ApiKeys", () => {
    permissionStates.read = granted(true);
    mount({ className: "custom-class", organizationId: "org2", organizationSlug: "beta" });
    expect(rendered()?.getAttribute("data-class")).toBe("custom-class");
    expect(rendered()?.getAttribute("data-organization-id")).toBe("org2");
    unmount();
  });
});
