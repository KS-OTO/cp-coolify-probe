/// <reference lib="dom" />

/**
 * Field（纯 HTML + Label 组合）：Field/FieldLabel/FieldDescription/FieldError
 * 均为就地渲染（无 portal），用 container 断言 data-slot。
 */
import { describe, it, expect } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.matchMedia ??= (q: string) =>
  ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
    media: q,
    onchange: null,
  }) as MediaQueryList;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  FieldTitle,
} from "./field";

function renderComponent(ui: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(ui);
  });
  return {
    container,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      document.body.removeChild(container);
    },
  };
}

describe("Field（表单字段组件）", () => {
  it("渲染 Field/Label/Description/Error 并带默认 orientation", () => {
    const { container, unmount } = renderComponent(
      <Field>
        <FieldLabel>邮箱</FieldLabel>
        <FieldDescription>请输入邮箱</FieldDescription>
        <FieldError errors={[{ message: "必填" }]} />
      </Field>,
    );
    const field = container.querySelector("[data-slot='field']");
    expect(field?.getAttribute("role")).toBe("group");
    expect(field?.getAttribute("data-orientation")).toBe("vertical");
    expect(container.querySelector("[data-slot='field-label']")?.textContent).toContain("邮箱");
    expect(container.querySelector("[data-slot='field-description']")?.textContent).toContain("请输入邮箱");
    expect(container.querySelector("[data-slot='field-error']")?.getAttribute("role")).toBe("alert");
    expect(container.querySelector("[data-slot='field-error']")?.textContent).toContain("必填");
    unmount();
  });

  it("orientation=horizontal 时反映 data-orientation", () => {
    const { container, unmount } = renderComponent(
      <Field orientation="horizontal">
        <FieldLabel>姓名</FieldLabel>
      </Field>,
    );
    expect(container.querySelector("[data-slot='field']")?.getAttribute("data-orientation")).toBe("horizontal");
    unmount();
  });

  it("无 children 且无 errors 时 FieldError 不渲染", () => {
    const { container, unmount } = renderComponent(
      <Field>
        <FieldLabel>姓名</FieldLabel>
        <FieldError />
      </Field>,
    );
    expect(container.querySelector("[data-slot='field-error']")).toBeNull();
    unmount();
  });

  it("多个不同错误渲染去重后的列表", () => {
    const { container, unmount } = renderComponent(
      <FieldError errors={[{ message: "格式错误" }, { message: "格式错误" }, { message: "长度不足" }]} />,
    );
    const error = container.querySelector("[data-slot='field-error']");
    const items = error?.querySelectorAll("li");
    expect(items?.length).toBe(2);
    expect(error?.textContent).toContain("格式错误");
    expect(error?.textContent).toContain("长度不足");
    unmount();
  });

  it("children 优先于 errors 渲染", () => {
    const { container, unmount } = renderComponent(<FieldError errors={[{ message: "必填" }]}>自定义错误</FieldError>);
    const error = container.querySelector("[data-slot='field-error']");
    expect(error?.textContent).toContain("自定义错误");
    expect(error?.querySelector("li")).toBeNull();
    unmount();
  });

  it("FieldSet / FieldLegend 渲染分组与图例语义", () => {
    const { container, unmount } = renderComponent(
      <FieldSet className="custom-set">
        <FieldLegend>账户信息</FieldLegend>
        <FieldGroup>
          <Field>
            <FieldContent>
              <FieldTitle>标题</FieldTitle>
            </FieldContent>
          </Field>
        </FieldGroup>
      </FieldSet>,
    );
    const set = container.querySelector("[data-slot='field-set']");
    expect(set).not.toBeNull();
    expect(set!.className).toContain("custom-set");
    const legend = container.querySelector("[data-slot='field-legend']");
    expect(legend!.getAttribute("data-variant")).toBe("legend");
    expect(legend!.textContent).toBe("账户信息");
    expect(container.querySelector("[data-slot='field-group']")).not.toBeNull();
    expect(container.querySelector("[data-slot='field-content']")).not.toBeNull();
    expect(container.querySelector("[data-slot='field-label']")?.textContent).toBe("标题");
    unmount();
  });

  it("FieldLegend variant=label 切换 data-variant", () => {
    const { container, unmount } = renderComponent(<FieldLegend variant="label">标签</FieldLegend>);
    expect(container.querySelector("[data-slot='field-legend']")?.getAttribute("data-variant")).toBe("label");
    unmount();
  });

  it("FieldSeparator 无内容时不渲染分隔文案，有内容时居中展示", () => {
    const { container, unmount } = renderComponent(
      <div>
        <FieldSeparator data-testid="plain" />
        <FieldSeparator>或</FieldSeparator>
      </div>,
    );
    const separators = container.querySelectorAll("[data-slot='field-separator']");
    expect(separators.length).toBe(2);
    expect(separators[0]!.getAttribute("data-content")).toBe("false");
    expect(separators[1]!.getAttribute("data-content")).toBe("true");
    const content = container.querySelector("[data-slot='field-separator-content']");
    expect(content?.textContent).toBe("或");
    unmount();
  });
});
