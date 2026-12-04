/// <reference lib="dom" />

/**
 * 组织管理路由（dashboard/organization/[...segments]/page.tsx）测试：
 * - 单段路径（无 slug）与双段路径（@slug + view）均渲染官方 Organization shell；
 * - 非法视图段 / 空段 → notFound。
 */
import { describe, it, expect, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  /* 已在 test-setup.ts 注册 */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React from "react";

import { renderToStaticMarkup } from "react-dom/server";

const mockNotFound = mock((): never => {
  throw new Error("NEXT_NOT_FOUND");
});
const mockRedirect = mock((url: string): never => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
mock.module("next/navigation", () => ({ notFound: mockNotFound, redirect: mockRedirect }));

// 组织 shell stub（避免加载完整组织组件树）
mock.module("@/components/auth/organization/organization", () => ({
  Organization: ({ path }: { path: string }) =>
    React.createElement("div", { "data-testid": "organization", "data-path": path }),
}));
mock.module("@/lib/auth/organization-plugin", () => ({
  organizationPlugin: () => ({
    viewPaths: {
      organization: { settings: "settings", people: "people", teams: "teams", roles: "roles" },
    },
  }),
  ORGANIZATION_SLUG_PREFIX: "@",
}));

const { default: OrganizationPage } = await import("./page");

/**
 * 渲染页面并返回静态 HTML。
 *
 * @param segments - 路由 catch-all 段
 * @returns HTML 字符串
 */
async function renderPage(segments: string[]): Promise<string> {
  const element = await OrganizationPage({
    params: Promise.resolve({ locale: "zh-CN", segments }),
  });
  return renderToStaticMarkup(element);
}

describe("OrganizationPage（组织管理路由）", () => {
  it("单段路径（当前激活组织）渲染对应视图", async () => {
    const html = await renderPage(["settings"]);
    expect(html).toContain('data-testid="organization"');
    expect(html).toContain('data-path="settings"');
  });

  it("双段路径（@slug + 视图）渲染对应视图", async () => {
    const html = await renderPage(["@acme", "people"]);
    expect(html).toContain('data-path="people"');
  });

  it("teams / roles 视图纳入白名单（teams + dynamicAccessControl 已启用）", async () => {
    expect(await renderPage(["@acme", "teams"])).toContain('data-path="teams"');
    expect(await renderPage(["roles"])).toContain('data-path="roles"');
  });

  it("URL 编码的 @slug 段仍可解码渲染", async () => {
    const html = await renderPage([encodeURIComponent("@华东大区"), "settings"]);
    expect(html).toContain('data-path="settings"');
  });

  it("非法视图段触发 notFound", async () => {
    mockNotFound.mockClear();
    await expect(renderPage(["hack"])).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });

  it("空段触发 notFound", async () => {
    await expect(renderPage([])).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("A-83：多余段（@acme/settings/extra）404，不再渲染 settings", async () => {
    mockNotFound.mockClear();
    await expect(renderPage(["@acme", "settings", "extra"])).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });

  it("A-44：无 @ 前缀的双段（settings/extra）不再被当作 slug 查询，直接 404", async () => {
    await expect(renderPage(["settings", "extra"])).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("A-44：裸 @slug（缺视图段）纠正到 @slug/settings", async () => {
    mockNotFound.mockClear();
    await expect(renderPage(["@acme"])).rejects.toThrow("NEXT_REDIRECT:");
    expect(mockNotFound).not.toHaveBeenCalled();
  });

  it("非法 locale 回退默认语言后仍可重定向", async () => {
    const element = await OrganizationPage({
      params: Promise.resolve({ locale: "xx-YY", segments: ["@acme"] }),
    }).catch(() => null);
    expect(element).toBeNull();
  });
});
