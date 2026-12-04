/// <reference lib="dom" />

/**
 * A12 展示零件测试：列定义与单元格文案。
 *
 * 覆盖：IdP host 归一、同意聚合文案、最近认证时间分流、
 * 列数固定、设备/策略/操作单元格渲染。
 */
import { afterEach, describe, expect, it } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { buildColumns, consentLabel, issuerHost, lastAuthLabel } from "./admin-view-parts";
import type { AdminViewContent, AdminViewFormatter } from "./admin-view-parts";

const content = new Proxy({}, { get: (_target, key) => ({ value: String(key) }) }) as AdminViewContent;

const format: AdminViewFormatter = {
  formatDate: (value: Date | string | number) => `date:${new Date(value).toISOString()}`,
  formatNumber: (value: number) => String(value),
  formatRelativeTime: (value: Date | string | number) => `rel:${new Date(value).toISOString()}`,
};

const ROW = {
  accountId: "acc_demo01",
  displayName: null,
  emailMasked: "a***@example.com",
  locale: null,
  timezone: null,
  idpIssuer: "https://auth.example.com/realms/app",
  lastAuthAt: null,
  createdAt: "2026-10-01T00:00:00.000Z",
  activeDevices: 2,
  totalDevices: 3,
  policyId: "pol_demo01",
  policyName: "主策略",
  policyStatus: "active" as const,
  grantedConsents: 2,
  revokedConsents: 1,
  unsetConsents: 0,
};

const column = (key: string) => {
  const found = buildColumns({ content, format, locale: "en" }).find((item) => item.key === key);
  if (!found?.render) throw new Error(`列 ${key} 不存在`);
  return found.render;
};

const renderCell = async (key: string, row = ROW): Promise<{ text: string; html: string }> => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<>{column(key)(row)}</>);
  });
  const text = container.textContent ?? "";
  const html = container.innerHTML;
  await act(async () => root.unmount());
  container.remove();
  return { text, html };
};

afterEach(() => {
  document.body.innerHTML = "";
});

describe("A12 展示零件", () => {
  it("IdP host 取 host，非法串原样保留，空值返回 null", () => {
    expect(issuerHost("https://auth.example.com/realms/app")).toBe("auth.example.com");
    expect(issuerHost(null)).toBeNull();
    expect(issuerHost("auth.example.com")).toBe("auth.example.com");
  });

  it("同意聚合：无声明走占位文案，有声明按给定标签聚合", () => {
    expect(consentLabel({ ...ROW, grantedConsents: 0, revokedConsents: 0 }, "授权", "撤回", "未表态")).toBe("未表态");
    expect(consentLabel(ROW, "授权", "撤回", "未表态")).toBe("授权 2 · 撤回 1");
  });

  it("最近认证：空值给「从未」，7 天内相对时间，超期绝对时间", () => {
    expect(lastAuthLabel(null, "从未认证", format).text).toBe("从未认证");
    const recent = new Date(Date.now() - 60 * 1000).toISOString();
    expect(lastAuthLabel(recent, "从未认证", format).text).toBe(`rel:${recent}`);
    const old = "2026-01-01T00:00:00.000Z";
    expect(lastAuthLabel(old, "从未认证", format).text).toBe(`date:${old}`);
  });

  it("列定义固定 10 列且操作列指向账号详情", () => {
    const columns = buildColumns({ content, format, locale: "en" });
    expect(columns.map((item) => item.key)).toEqual([
      "accountId",
      "displayName",
      "email",
      "devices",
      "policy",
      "consent",
      "idp",
      "lastAuthAt",
      "createdAt",
      "actions",
    ]);
    expect(column("actions")(ROW)).toBeDefined();
    const actions = column("actions")(ROW) as React.ReactElement<{ actions: Array<{ href: string }> }>;
    expect(actions.props.actions[0]?.href).toBe("/en/admin/app-accounts/acc_demo01");
  });

  it("设备单元格展示「活跃 / 总数」", async () => {
    const cell = await renderCell("devices");
    expect(cell.text).toBe("2 / 3");
  });

  it("策略单元格：名称为主、状态为辅，缺失走占位", async () => {
    expect((await renderCell("policy")).text).toBe("主策略policyActive");
    expect((await renderCell("policy", { ...ROW, policyStatus: "archived" })).text).toBe("主策略policyArchived");
    expect((await renderCell("policy", { ...ROW, policyId: null, policyName: null, policyStatus: null })).text).toBe(
      "policyNone",
    );
  });

  it("仅认证与建档两列可排序", () => {
    const columns = buildColumns({ content, format, locale: "en" });
    const sortableKeys = columns.filter((item) => item.sortable).map((item) => item.key);
    expect(sortableKeys).toEqual(["lastAuthAt", "createdAt"]);
  });

  it("身份源与认证单元格对空值降级为占位", async () => {
    expect((await renderCell("idp", { ...ROW, idpIssuer: null })).text).toBe("—");
    expect((await renderCell("lastAuthAt")).text).toBe("neverAuthed");
  });
});
