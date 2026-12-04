/// <reference lib="dom" />

/**
 * ChangeOrganizationLogo 测试。
 *
 * - logo.enabled=false：不渲染
 * - 有 organization:update 权限：显示"Change logo"菜单（上传/删除）
 * - 无 logo 时删除项禁用
 * - 上传文件 → logo.upload 结果写入 updateOrganization({ data: { logo } })
 * - 删除 → updateOrganization({ data: { logo: "" } })，成功后调用 logo.delete
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

const mockUpdateOrganization = mock((_vars: unknown, options?: { onSuccess?: () => void }) => {
  options?.onSuccess?.();
});
const mockDeleteLogo = mock(async (_src: string) => {});

let logoEnabled = true;
let canUpdate: { success: boolean } | undefined = { success: true };
let activeOrganization: { id: string; name: string; logo?: string | null } | undefined = {
  id: "org-1",
  name: "Acme",
  logo: null,
};

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    authClient: {},
    localization: {
      errors: { imageUploadFailed: "Upload failed", imageDeleteFailed: "Delete failed" },
    },
  }),
  useAuthPlugin: () => ({
    localization: {
      logo: "Logo",
      changeLogo: "Change logo",
      uploadLogo: "Upload logo",
      deleteLogo: "Delete logo",
      logoChangedSuccess: "Logo changed",
      logoDeletedSuccess: "Logo deleted",
    },
    logo: {
      enabled: logoEnabled,
      size: 128,
      extension: "png",
      upload: async () => "https://cdn.example.com/new.png",
      delete: mockDeleteLogo,
    },
  }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useActiveOrganization: () => ({ data: activeOrganization, isPending: false }),
  useHasPermission: () => ({ data: canUpdate, isPending: false }),
  useUpdateOrganization: () => ({ mutate: mockUpdateOrganization, isPending: false }),
}));

type StubProps = {
  children?: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  variant?: string;
};

mock.module("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: StubProps) => React.createElement(React.Fragment, null, children),
  DropdownMenuTrigger: ({ children, disabled }: StubProps) =>
    React.createElement("button", { type: "button", disabled }, children),
  DropdownMenuContent: ({ children }: StubProps) =>
    React.createElement("div", { "data-slot": "dropdown-menu-content" }, children),
  DropdownMenuItem: ({ children, onClick, disabled }: StubProps) =>
    React.createElement("button", { type: "button", onClick, disabled }, children),
}));

const { ChangeOrganizationLogo } = await import("./change-organization-logo");

afterEach(() => {
  document.body.innerHTML = "";
  logoEnabled = true;
  canUpdate = { success: true };
  activeOrganization = { id: "org-1", name: "Acme", logo: null };
  mockUpdateOrganization.mockClear();
  mockDeleteLogo.mockClear();
});

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(ChangeOrganizationLogo));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

function menuItems(container: HTMLElement) {
  return Array.from(container.querySelectorAll<HTMLButtonElement>('[data-slot="dropdown-menu-content"] button'));
}

describe("ChangeOrganizationLogo", () => {
  it("logo.enabled=false：不渲染", () => {
    logoEnabled = false;
    const { container, unmount } = render();
    expect(container.childElementCount).toBe(0);
    unmount();
  });

  it("无 update 权限且查询完成：隐藏菜单", () => {
    canUpdate = { success: false };
    const { container, unmount } = render();

    expect(container.textContent).toContain("Logo");
    expect(menuItems(container)).toHaveLength(0);

    unmount();
  });

  it("有权限：渲染上传/删除项，无 logo 时删除项禁用", () => {
    const { container, unmount } = render();

    const items = menuItems(container);
    expect(items.map((item) => item.textContent)).toEqual(["Upload logo", "Delete logo"]);
    expect(items[0]?.disabled).toBe(false);
    expect(items[1]?.disabled).toBe(true);

    unmount();
  });

  it("上传文件 → updateOrganization({ data: { logo } })", async () => {
    const { container, unmount } = render();

    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("file input missing");

    const file = new File(["logo"], "logo.png", { type: "image/png" });
    Object.defineProperty(input, "files", { configurable: true, value: [file] });

    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockUpdateOrganization).toHaveBeenCalledWith(
      { data: { logo: "https://cdn.example.com/new.png" } },
      expect.anything(),
    );

    unmount();
  });

  it("删除：清空 logo，成功后调用 logo.delete(当前地址)", async () => {
    activeOrganization = {
      id: "org-1",
      name: "Acme",
      logo: "https://cdn.example.com/old.png",
    };
    const { container, unmount } = render();

    const deleteItem = menuItems(container).find((item) => item.textContent?.includes("Delete logo"));
    await act(async () => {
      deleteItem?.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockUpdateOrganization).toHaveBeenCalledWith({ data: { logo: "" } }, expect.anything());
    expect(mockDeleteLogo).toHaveBeenCalledWith("https://cdn.example.com/old.png");

    unmount();
  });
});
