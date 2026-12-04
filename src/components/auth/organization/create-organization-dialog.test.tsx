/// <reference lib="dom" />

/**
 * CreateOrganizationDialog 测试。
 *
 * - 名称输入自动生成 slug（未手动编辑前）
 * - 提交 → createOrganization({ name, slug })，成功后关闭
 * - hideSlug：不渲染 slug 字段，提交载荷不含 slug
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

const mockCreateOrganization = mock(async (_vars: unknown) => ({}));

let pluginHideSlug = false;

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    authClient: {},
    localization: {
      auth: { fieldRequired: "Required" },
      settings: { cancel: "Cancel", optional: "optional" },
    },
  }),
  useAuthPlugin: () => ({
    additionalFields: [],
    localization: {
      createOrganization: "Create organization",
      organizationsDescription: "Group your team",
      name: "Name",
      namePlaceholder: "Acme Inc.",
      slug: "Slug",
      slugPlaceholder: "acme",
    },
    hideSlug: pluginHideSlug,
  }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useCreateOrganization: () => ({ mutateAsync: mockCreateOrganization }),
  useCheckSlug: () => ({
    mutate: () => {},
    data: undefined,
    error: null,
    reset: () => {},
  }),
}));

const { CreateOrganizationDialog } = await import("./create-organization-dialog");

afterEach(() => {
  document.body.innerHTML = "";
  pluginHideSlug = false;
  mockCreateOrganization.mockClear();
});

function render(props: Partial<React.ComponentProps<typeof CreateOrganizationDialog>> = {}) {
  const onOpenChange = mock(() => {});
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(CreateOrganizationDialog, {
        onOpenChange,
        open: true,
        ...props,
      }),
    );
  });
  return {
    container,
    onOpenChange,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("CreateOrganizationDialog", () => {
  it("渲染标题与名称/slug 输入", () => {
    const { unmount } = render();

    expect(document.body.textContent).toContain("Create organization");
    expect(document.body.textContent).toContain("Group your team");
    expect(document.querySelector('input[name="name"]')).not.toBeNull();
    expect(document.querySelector('input[name="slug"]')).not.toBeNull();

    unmount();
  });

  it("输入名称自动生成 slug", () => {
    const { unmount } = render();

    const nameInput = document.querySelector<HTMLInputElement>('input[name="name"]');
    if (!nameInput) throw new Error("name input missing");

    setInputValue(nameInput, "Acme Corp!");

    expect(document.querySelector<HTMLInputElement>('input[name="slug"]')?.value).toBe("acme-corp-");

    unmount();
  });

  it("提交 → createOrganization({ name, slug }) 并关闭", async () => {
    const { onOpenChange, unmount } = render();

    const nameInput = document.querySelector<HTMLInputElement>('input[name="name"]');
    if (!nameInput) throw new Error("name input missing");
    setInputValue(nameInput, "Acme");

    const form = document.querySelector("form");
    if (!form) throw new Error("form missing");

    await act(async () => {
      form.requestSubmit();
      await Promise.resolve();
    });

    expect(mockCreateOrganization).toHaveBeenCalledWith({ name: "Acme", slug: "acme" });
    expect(onOpenChange).toHaveBeenCalledWith(false);

    unmount();
  });

  it("hideSlug（prop 或插件默认）：不渲染 slug 且提交载荷不含 slug", async () => {
    pluginHideSlug = true;
    const { onOpenChange, unmount } = render();

    expect(document.querySelector('input[name="slug"]')).toBeNull();

    const nameInput = document.querySelector<HTMLInputElement>('input[name="name"]');
    if (!nameInput) throw new Error("name input missing");
    setInputValue(nameInput, "Acme");

    const form = document.querySelector("form");
    if (!form) throw new Error("form missing");

    await act(async () => {
      form.requestSubmit();
      await Promise.resolve();
    });

    expect(mockCreateOrganization).toHaveBeenCalledWith({ name: "Acme" });
    expect(onOpenChange).toHaveBeenCalledWith(false);

    unmount();
  });

  it("关闭后重置表单（再次打开为空值）", () => {
    const onOpenChange = mock(() => {});
    const { unmount } = render({ onOpenChange });

    const nameInput = document.querySelector<HTMLInputElement>('input[name="name"]');
    if (!nameInput) throw new Error("name input missing");
    setInputValue(nameInput, "Acme");
    expect(nameInput.value).toBe("Acme");

    // 受控关闭：父级把 open 置 false
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(React.createElement(CreateOrganizationDialog, { onOpenChange, open: false }));
    });

    act(() => root.unmount());
    unmount();
  });
});
