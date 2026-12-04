/// <reference lib="dom" />

/**
 * SlugField / sanitizeSlug 测试。
 *
 * - sanitizeSlug：小写化、非法字符折叠为单个短横线
 * - 输入变更 → onChange(sanitizeSlug(...))
 * - slugPrefix 渲染前缀；禁用态透传
 * - 未开启 checkSlug：不渲染可用性指示
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

let checkSlugEnabled = true;
let slugPrefix = "";

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    authClient: {},
    localization: { auth: { fieldRequired: "Required" } },
  }),
  useAuthPlugin: () => ({
    localization: {
      slug: "Slug",
      slugPlaceholder: "my-organization",
      required: "Required",
    },
    checkSlug: checkSlugEnabled,
    slugPrefix,
  }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useCheckSlug: () => ({
    mutate: mock(() => {}),
    data: undefined,
    error: null,
    reset: mock(() => {}),
  }),
}));

const { SlugField, sanitizeSlug } = await import("./slug-field");

afterEach(() => {
  document.body.innerHTML = "";
  checkSlugEnabled = true;
  slugPrefix = "";
});

function render(props: React.ComponentProps<typeof SlugField>) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(SlugField, props));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("sanitizeSlug", () => {
  it("小写化并将非法字符折叠为单个短横线", () => {
    expect(sanitizeSlug("Hello World")).toBe("hello-world");
    expect(sanitizeSlug("Acme__Corp!!")).toBe("acme-corp-");
    expect(sanitizeSlug("already-fine")).toBe("already-fine");
  });
});

describe("SlugField", () => {
  it("渲染标签、占位与当前值", () => {
    const { container, unmount } = render({ onChange: () => {}, value: "acme" });

    expect(container.textContent).toContain("Slug");
    const input = container.querySelector<HTMLInputElement>('input[name="slug"]');
    expect(input?.value).toBe("acme");
    expect(input?.placeholder).toBe("my-organization");
    expect(input?.required).toBe(true);

    unmount();
  });

  it("输入变更 → onChange(sanitizeSlug(...))", () => {
    const onChange = mock(() => {});
    const { container, unmount } = render({ onChange, value: "" });

    const input = container.querySelector<HTMLInputElement>('input[name="slug"]');
    if (!input) throw new Error("slug input missing");

    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setter?.call(input, "My Org!");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(onChange).toHaveBeenCalledWith("my-org-");

    unmount();
  });

  it("slugPrefix 渲染输入前缀", () => {
    slugPrefix = "acme/";
    const { container, unmount } = render({ onChange: () => {}, value: "" });
    expect(container.textContent).toContain("acme/");
    unmount();
  });

  it("checkSlug 关闭：不渲染可用性指示", () => {
    checkSlugEnabled = false;
    const { container, unmount } = render({ onChange: () => {}, value: "acme" });

    expect(container.querySelector('[role="status"]')).toBeNull();
    expect(container.querySelector(".lucide-check")).toBeNull();
    expect(container.querySelector(".lucide-x")).toBeNull();

    unmount();
  });

  it("checkSlug 开启且有未校验的新值：渲染 spinner 指示", () => {
    const { container, unmount } = render({ onChange: () => {}, value: "acme" });
    expect(container.querySelector('[role="status"]')).not.toBeNull();
    unmount();
  });

  it("disabled 透传到输入", () => {
    const { container, unmount } = render({ disabled: true, onChange: () => {}, value: "acme" });
    expect(container.querySelector<HTMLInputElement>("input")?.disabled).toBe(true);
    unmount();
  });
});
