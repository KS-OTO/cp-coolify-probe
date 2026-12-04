/// <reference lib="dom" />

/**
 * 用户故事（issue #17 覆盖率补强）：外部 OAuth 认证管理页（admin-oauth-providers）。
 *
 * 作为平台管理员，我在「外部 OAuth 认证管理」页需要：
 * - 打开页面即看到全部 OAuth 提供方（名称 / Provider ID / 类型徽标 / Client ID / 启用状态 / 排序）；
 *   加载中显示加载态，无数据显示空态，查询失败显示「查询失败 + 重试」而不是伪装空数据；
 * - 行内开关启停某个提供方（调用 adminUpdateOAuthProvider 的 enabled），成功/失败均有反馈；
 * -「角色规则」入口按当前语言前缀跳转（OCR-M1：raw <a> 会经 302 落错 locale），
 *   且仅对 supportsRoles=true 的源展示（不支持角色的源无规则可配，登录改用默认角色）；
 * - 删除提供方需 AlertDialog 二次确认，确认后调用 adminDeleteOAuthProvider；
 * - 所有失败路径只展示服务端或字典文案，不暴露内部细节。
 *
 * 4 步向导（新增/编辑）见 oauth-provider-wizard.test.tsx 与 oauth-provider-edit.test.tsx；
 * 公共模块桩与交互辅助见 test-utils.ts。
 */
import { afterEach, beforeEach, describe, expect, it } from "bun:test";

import {
  clickEl,
  findButton,
  lastToast,
  mockDelete,
  mockGetLocalizedUrl,
  mockList,
  mockToastError,
  mockToastSuccess,
  mockUpdate,
  mount,
  mountLoaded,
  PROVIDER_NO_ROLES,
  PROVIDER_ROLE_CAPABLE,
  q,
  resetHarness,
  rows,
  settle,
} from "./test-utils";

beforeEach(resetHarness);

afterEach(() => {
  document.body.innerHTML = "";
});

// ---------------------------------------------------------------------------
// 列表加载 / 空态 / 错误态
// ---------------------------------------------------------------------------
describe("OAuthProviderPage 列表（加载 / 空态 / 错误重试）", () => {
  it("先显示加载态，加载完成后渲染提供方的全部列表字段", async () => {
    mockList.mockResolvedValue({ ok: true, data: [PROVIDER_ROLE_CAPABLE, PROVIDER_NO_ROLES] });
    const { container, unmount } = mount();

    // 首帧：加载态，且不渲染表格
    expect(container.textContent).toContain("加载中...");
    expect(container.querySelector("table")).toBeNull();

    await settle();
    expect(mockList).toHaveBeenCalledTimes(1);
    expect(container.querySelector("table")).not.toBeNull();

    const [first, second] = rows(container);
    expect(first.textContent).toContain("Casdoor");
    expect(first.textContent).toContain("casdoor");
    expect(first.textContent).toContain("OIDC");
    expect(first.textContent).toContain("casdoor-client-id");
    expect(first.textContent).toContain("3");
    expect(second.textContent).toContain("Google");
    expect(second.textContent).toContain("OAUTH2");
    expect(second.textContent).toContain("google-client-id");
    // 表头列名与行内操作入口
    expect(container.textContent).toContain("Provider ID");
    expect(container.textContent).toContain("操作");
    expect(first.textContent).toContain("编辑");
    expect(first.textContent).toContain("删除");
    unmount();
  });

  it("列表渲染不泄露 clientSecretMasked（敏感字段不展示）", async () => {
    const { container, unmount } = await mountLoaded([PROVIDER_ROLE_CAPABLE]);
    expect(container.textContent).not.toContain("****");
    expect(container.textContent).not.toContain("clientSecret");
    unmount();
  });

  it("无障碍：每行启停开关以启用/禁用文案作为 aria-label", async () => {
    const { container, unmount } = await mountLoaded([PROVIDER_ROLE_CAPABLE, PROVIDER_NO_ROLES]);
    const switches = Array.from(container.querySelectorAll<HTMLElement>('[role="switch"]'));
    expect(switches.length).toBe(2);
    expect(switches[0].getAttribute("aria-label")).toBe("启用");
    expect(switches[0].getAttribute("aria-checked")).toBe("true");
    expect(switches[1].getAttribute("aria-label")).toBe("禁用");
    expect(switches[1].getAttribute("aria-checked")).toBe("false");
    unmount();
  });

  it("无提供方时展示空态（不渲染表格）", async () => {
    const { container, unmount } = await mountLoaded([]);
    expect(container.textContent).toContain("暂无数据");
    expect(container.querySelector("table")).toBeNull();
    unmount();
  });

  it("查询失败：展示持久错误与重试入口，并透出服务端错误文案", async () => {
    mockList.mockResolvedValue({ ok: false, error: { message: "外部身份源服务不可用" } });
    const { container, unmount } = mount();
    await settle();

    expect(container.textContent).toContain("查询失败");
    expect(container.textContent).toContain("重试");
    // 不伪装空数据
    expect(container.textContent).not.toContain("暂无数据");
    expect(lastToast(mockToastError)).toBe("外部身份源服务不可用");

    // 重试成功后恢复列表
    mockList.mockResolvedValue({ ok: true, data: [PROVIDER_ROLE_CAPABLE] });
    clickEl(findButton(container, "重试"));
    await settle();
    expect(mockList).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("Casdoor");
    unmount();
  });

  it("查询抛异常：透出通用查询失败文案且可重试", async () => {
    mockList.mockRejectedValue(new Error("connect ECONNREFUSED"));
    const { container, unmount } = mount();
    await settle();

    expect(container.textContent).toContain("查询失败");
    expect(lastToast(mockToastError)).toBe("查询失败");
    // 错误细节不外泄到界面
    expect(container.textContent).not.toContain("ECONNREFUSED");

    mockList.mockResolvedValue({ ok: true, data: [PROVIDER_NO_ROLES] });
    clickEl(findButton(container, "重试"));
    await settle();
    expect(container.textContent).toContain("Google");
    unmount();
  });
});

// ---------------------------------------------------------------------------
// 行内启停 / 角色规则入口
// ---------------------------------------------------------------------------
describe("OAuthProviderPage 行内操作（启停 / 角色规则入口）", () => {
  it("启停开关：停用已启用源、启用已停用源，均调用 adminUpdateOAuthProvider 并刷新", async () => {
    const { container, unmount } = await mountLoaded([PROVIDER_ROLE_CAPABLE, PROVIDER_NO_ROLES]);
    const switches = Array.from(container.querySelectorAll<HTMLElement>('[role="switch"]'));

    clickEl(switches[0]);
    await settle();
    expect(mockUpdate).toHaveBeenCalledWith("p1", { enabled: false });
    expect(lastToast(mockToastSuccess)).toBe("禁用");
    expect(mockList).toHaveBeenCalledTimes(2);

    // 列表刷新后重新取节点
    clickEl(Array.from(container.querySelectorAll<HTMLElement>('[role="switch"]'))[1]);
    await settle();
    expect(mockUpdate).toHaveBeenLastCalledWith("p2", { enabled: true });
    expect(lastToast(mockToastSuccess)).toBe("启用");
    expect(mockList).toHaveBeenCalledTimes(3);
    unmount();
  });

  it("启停失败：透出服务端错误且不刷新列表", async () => {
    const { container, unmount } = await mountLoaded([PROVIDER_ROLE_CAPABLE]);
    const switchEl = q<HTMLElement>(container, '[role="switch"]');

    mockUpdate.mockResolvedValue({ ok: false, error: { message: "提供方不存在" } });
    clickEl(switchEl);
    await settle();

    expect(lastToast(mockToastError)).toBe("提供方不存在");
    expect(mockList).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("启停异常：回退到通用保存失败文案", async () => {
    const { container, unmount } = await mountLoaded([PROVIDER_ROLE_CAPABLE]);
    const switchEl = q<HTMLElement>(container, '[role="switch"]');

    mockUpdate.mockRejectedValue(new Error("db down"));
    clickEl(switchEl);
    await settle();

    expect(lastToast(mockToastError)).toBe("保存失败");
    unmount();
  });

  it("支持角色的行展示本地化「角色规则」入口，不支持角色的行不展示", async () => {
    const { container, unmount } = await mountLoaded([PROVIDER_ROLE_CAPABLE, PROVIDER_NO_ROLES]);
    const [first, second] = rows(container);

    expect(mockGetLocalizedUrl).toHaveBeenCalledWith("/admin/oauth-providers/casdoor/roles", "zh-CN");
    const link = q<HTMLAnchorElement>(first, "a");
    expect(link.getAttribute("href")).toBe("/zh-CN/admin/oauth-providers/casdoor/roles");
    expect(link.textContent).toContain("角色规则");
    expect(second.querySelector("a")).toBeNull();
    unmount();
  });
});

// ---------------------------------------------------------------------------
// 删除（AlertDialog 二次确认）
// ---------------------------------------------------------------------------
describe("OAuthProviderPage 删除提供方", () => {
  it("删除需二次确认：展示提供方名称，取消则不发请求", async () => {
    const { container, unmount } = await mountLoaded([PROVIDER_ROLE_CAPABLE]);
    const [first] = rows(container);

    clickEl(findButton(first, "删除"));
    const alert = q<HTMLElement>(document.body, '[data-slot="alert-dialog-content"]');
    expect(alert.textContent).toContain("确定删除此 OAuth 提供方？");
    expect(alert.textContent).toContain("Casdoor");

    clickEl(q(document.body, '[data-slot="alert-dialog-cancel"]'));
    await settle(1);
    expect(document.body.querySelector('[data-slot="alert-dialog-content"]')).toBeNull();
    expect(mockDelete).not.toHaveBeenCalled();
    unmount();
  });

  it("确认删除：调用 adminDeleteOAuthProvider 并刷新列表，提示已删除", async () => {
    const { container, unmount } = await mountLoaded([PROVIDER_ROLE_CAPABLE]);
    clickEl(findButton(rows(container)[0], "删除"));

    clickEl(q(document.body, '[data-slot="alert-dialog-action"]'));
    await settle();

    expect(mockDelete).toHaveBeenCalledWith("p1");
    expect(lastToast(mockToastSuccess)).toBe("已删除");
    expect(mockList).toHaveBeenCalledTimes(2);
    expect(document.body.querySelector('[data-slot="alert-dialog-content"]')).toBeNull();
    unmount();
  });

  it("删除失败：透出服务端错误并保持确认框", async () => {
    const { container, unmount } = await mountLoaded([PROVIDER_ROLE_CAPABLE]);
    clickEl(findButton(rows(container)[0], "删除"));

    mockDelete.mockResolvedValue({ ok: false, error: { message: "该提供方仍有角色规则" } });
    clickEl(q(document.body, '[data-slot="alert-dialog-action"]'));
    await settle();

    expect(lastToast(mockToastError)).toBe("该提供方仍有角色规则");
    expect(mockList).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("删除异常：回退到通用删除失败文案", async () => {
    const { container, unmount } = await mountLoaded([PROVIDER_ROLE_CAPABLE]);
    clickEl(findButton(rows(container)[0], "删除"));

    mockDelete.mockRejectedValue(new Error("db down"));
    clickEl(q(document.body, '[data-slot="alert-dialog-action"]'));
    await settle();

    expect(lastToast(mockToastError)).toBe("删除失败");
    unmount();
  });
});
