/// <reference lib="dom" />

/**
 * 用户故事：作为管理员，我修改站点信息时，表单只回传变化的字段，
 * 保存按钮受本组 pending / dirty 状态约束，错误只在本组展示。
 *
 * 验收标准：
 * - 名称 / 地址 / 描述按 props 回填，占位符来自字典
 * - 每个输入只回传自己的字段补丁（不夹带其它字段）
 * - dirty/pending/disabled 决定保存按钮可用性与文案
 * - 点击保存提交所属表单；错误以本组 testid 展示
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { queryOrThrow, renderComponent, setValue } from "../../../../../tests/fixtures/react-form-harness";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const ADMIN_SYSTEM_DICT = new Proxy({}, { get: (_target, key) => String(key) });

const mockUploadSiteLogo = mock(async () => ({
  ok: true,
  data: { url: "https://cdn.example.com/logo.png" },
}));
const mockDeleteSiteLogo = mock(async () => ({ ok: true, data: { url: "" } }));
mock.module("@/actions/site-logo", () => ({
  adminUploadSiteLogo: mockUploadSiteLogo,
  adminDeleteSiteLogo: mockDeleteSiteLogo,
}));

mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) => (key === "admin-system" ? ADMIN_SYSTEM_DICT : {}),
}));

const { SiteSettingsForm } = await import("./site-settings-form");
type SiteFormProps = React.ComponentProps<typeof SiteSettingsForm>;
type SiteValues = SiteFormProps["values"];

const BASE_VALUES: SiteValues = {
  siteName: "Open Template",
  siteDescription: "国际化 SaaS 业务系统脚手架",
  siteUrl: "https://example.com",
};

const onSubmit = mock(() => {});
const onChange = mock(() => {});

function renderSiteForm(overrides: Partial<SiteFormProps> = {}) {
  return renderComponent(
    React.createElement(SiteSettingsForm, {
      values: BASE_VALUES,
      disabled: false,
      pending: false,
      dirty: false,
      error: null,
      onSubmit,
      onChange,
      ...overrides,
    }),
  );
}

beforeEach(() => {
  onSubmit.mockClear();
  onChange.mockClear();
  mockUploadSiteLogo.mockClear();
  mockUploadSiteLogo.mockResolvedValue({
    ok: true,
    data: { url: "https://cdn.example.com/logo.png" },
  });
  mockDeleteSiteLogo.mockClear();
  mockDeleteSiteLogo.mockResolvedValue({ ok: true, data: { url: "" } });
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("SiteSettingsForm（站点信息组）", () => {
  it("按 props 回填三个字段并渲染字典标签与占位符", () => {
    const { container, unmount } = renderSiteForm();

    expect(container.querySelector("[data-testid='settings-form-site']")).not.toBeNull();
    expect(container.textContent).toContain("groupSite");
    expect(container.textContent).toContain("groupSiteDescription");

    expect(queryOrThrow<HTMLInputElement>(container, "#setting-site-name").value).toBe("Open Template");
    expect(queryOrThrow<HTMLInputElement>(container, "#setting-site-url").value).toBe("https://example.com");
    expect(queryOrThrow<HTMLInputElement>(container, "#setting-site-url").type).toBe("url");
    expect(queryOrThrow<HTMLTextAreaElement>(container, "#setting-site-description").value).toBe(
      "国际化 SaaS 业务系统脚手架",
    );
    expect(queryOrThrow<HTMLInputElement>(container, "#setting-site-name").placeholder).toBe("siteNamePlaceholder");
    expect(queryOrThrow<HTMLTextAreaElement>(container, "#setting-site-description").placeholder).toBe(
      "siteDescriptionPlaceholder",
    );
    unmount();
  });

  it("修改站点名称只回传 siteName 补丁", async () => {
    const { container, unmount } = renderSiteForm({ onChange });

    await act(async () => {
      setValue(queryOrThrow<HTMLInputElement>(container, "#setting-site-name"), "  新站点名  ");
    });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith({ siteName: "  新站点名  " });
    unmount();
  });

  it("修改站点地址只回传 siteUrl 补丁", async () => {
    const { container, unmount } = renderSiteForm({ onChange });

    await act(async () => {
      setValue(queryOrThrow<HTMLInputElement>(container, "#setting-site-url"), "https://new.example.com");
    });

    expect(onChange).toHaveBeenLastCalledWith({ siteUrl: "https://new.example.com" });
    unmount();
  });

  it("修改站点描述只回传 siteDescription 补丁", async () => {
    const { container, unmount } = renderSiteForm({ onChange });

    await act(async () => {
      setValue(queryOrThrow<HTMLTextAreaElement>(container, "#setting-site-description"), "新的站点描述");
    });

    expect(onChange).toHaveBeenLastCalledWith({ siteDescription: "新的站点描述" });
    unmount();
  });

  it("未改动时保存禁用；有改动后可用并点击提交一次", async () => {
    const { container, unmount } = renderSiteForm({ dirty: true });

    const save = queryOrThrow<HTMLButtonElement>(container, "[data-testid='settings-save-site']");
    expect(save.disabled).toBe(false);
    await act(async () => {
      save.click();
    });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("未改动时保存禁用且点击不提交", async () => {
    const { container, unmount } = renderSiteForm({ dirty: false });

    const save = queryOrThrow<HTMLButtonElement>(container, "[data-testid='settings-save-site']");
    expect(save.disabled).toBe(true);
    await act(async () => {
      save.click();
    });
    expect(onSubmit).not.toHaveBeenCalled();
    unmount();
  });

  it("保存中按钮禁用并显示保存中", () => {
    const { container, unmount } = renderSiteForm({ dirty: true, pending: true });

    const save = queryOrThrow<HTMLButtonElement>(container, "[data-testid='settings-save-site']");
    expect(save.disabled).toBe(true);
    expect(save.textContent).toBe("saving");
    unmount();
  });

  it("disabled 时所有字段与保存按钮禁用，点击不提交", async () => {
    const { container, unmount } = renderSiteForm({ dirty: true, disabled: true });

    expect(queryOrThrow<HTMLInputElement>(container, "#setting-site-name").disabled).toBe(true);
    expect(queryOrThrow<HTMLInputElement>(container, "#setting-site-url").disabled).toBe(true);
    expect(queryOrThrow<HTMLTextAreaElement>(container, "#setting-site-description").disabled).toBe(true);
    const save = queryOrThrow<HTMLButtonElement>(container, "[data-testid='settings-save-site']");
    expect(save.disabled).toBe(true);

    await act(async () => {
      save.click();
    });
    expect(onSubmit).not.toHaveBeenCalled();
    unmount();
  });

  it("选择文件后即时上传并把 URL 交给父级基线", async () => {
    const onLogoCommitted = mock(() => {});
    const { container, unmount } = renderSiteForm({ onLogoCommitted });
    const input = queryOrThrow<HTMLInputElement>(container, "input[type='file']");
    const file = new File(["logo"], "logo.png", { type: "image/png" });
    Object.defineProperty(input, "files", { value: [file], configurable: true });

    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(mockUploadSiteLogo).toHaveBeenCalledWith(file);
    expect(onLogoCommitted).toHaveBeenCalledWith("https://cdn.example.com/logo.png");
    unmount();
  });

  it("上传失败展示本组错误", async () => {
    mockUploadSiteLogo.mockResolvedValueOnce({
      ok: false,
      error: { message: "上传被拒绝" },
    });
    const { container, unmount } = renderSiteForm();
    const input = queryOrThrow<HTMLInputElement>(container, "input[type='file']");
    Object.defineProperty(input, "files", {
      value: [new File(["logo"], "logo.png", { type: "image/png" })],
      configurable: true,
    });

    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(container.textContent).toContain("上传被拒绝");
    unmount();
  });

  it("已有 Logo 时可移除并回写空值", async () => {
    const onLogoCommitted = mock(() => {});
    const { container, unmount } = renderSiteForm({
      values: { ...BASE_VALUES, siteLogo: "https://cdn.example.com/logo.png" },
      onLogoCommitted,
    });
    const remove = [...container.querySelectorAll("button")].find((button) => button.textContent === "siteLogoRemove");

    await act(async () => remove?.click());

    expect(mockDeleteSiteLogo).toHaveBeenCalledTimes(1);
    expect(onLogoCommitted).toHaveBeenCalledWith("");
    unmount();
  });

  it("移除失败展示本组错误", async () => {
    mockDeleteSiteLogo.mockResolvedValueOnce({
      ok: false,
      error: { message: "删除被拒绝" },
    });
    const { container, unmount } = renderSiteForm({
      values: { ...BASE_VALUES, siteLogo: "https://cdn.example.com/logo.png" },
    });
    const remove = [...container.querySelectorAll("button")].find((button) => button.textContent === "siteLogoRemove");

    await act(async () => remove?.click());

    expect(container.textContent).toContain("删除被拒绝");
    unmount();
  });

  it("错误只以站点组 testid 展示", () => {
    const { container, unmount } = renderSiteForm({ error: "站点名称不能为空" });

    const alert = queryOrThrow<HTMLElement>(container, "[data-testid='settings-error-site']");
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toBe("站点名称不能为空");
    expect(container.querySelector("[data-testid='settings-error-email']")).toBeNull();
    unmount();
  });
});

describe("SiteSettingsForm logo picker", () => {
  it("点击上传按钮触发隐藏 file input", () => {
    const { container, unmount } = renderSiteForm();
    const input = queryOrThrow<HTMLInputElement>(container, "input[type='file']");
    const click = mock(() => {});
    input.click = click;
    const uploadButton = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "siteLogoUpload",
    );
    uploadButton?.click();
    expect(click).toHaveBeenCalledTimes(1);
    unmount();
  });
});
