/// <reference lib="dom" />

/**
 * 用户列表筛选下拉测试（A-71 角色目录 / A-72 登录方式目录）
 *
 * 用户故事：作为平台管理员，我希望按角色 / 登录方式 / 账号状态 / 手机号绑定与验证
 * 过滤用户列表，任一筛选变更后自动回到第 1 页。
 *
 * 验收标准：
 * - 六个受控下拉按固定顺序渲染，当前值来自 filters
 * - 类型下拉包含「全部类型」/员工/APP
 * - 角色下拉包含「全部角色」与角色目录，停用角色带后缀标注
 * - 登录方式候选来自传入目录（email 凭证 + oauth provider）
 * - 每次变更只写回对应字段，并附带 page: 1
 */
import { describe, it, expect, mock, beforeEach, afterEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  /* Happy DOM 已在其他测试文件中注册 */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot, type Root } from "react-dom/client";

import type { ListFilters } from "./list-filters";

/** admin-users 字典桩：返回 key，仅验证 wiring（文案由 content 测试覆盖） */
const USERS_DICT = new Proxy({}, { get: (_target, key) => String(key) });

/** admin-pages 字典桩 */
const SHARED_DICT = new Proxy({}, { get: (_target, key) => String(key) });

mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) => {
    if (key === "admin-users") return USERS_DICT;
    if (key === "admin-pages") return SHARED_DICT;
    return {};
  },
}));

/** Select 桩：记录受控值与变更回调，直接渲染选项文本（不依赖 Radix 浮层） */
interface SelectRenderProps {
  value?: string;
  onValueChange?: (value: string) => void;
  children?: React.ReactNode;
}
const selectProps: SelectRenderProps[] = [];

function SelectStub(props: SelectRenderProps) {
  selectProps.push(props);
  return <div data-slot="select">{props.children}</div>;
}

function SelectTriggerStub(props: React.ComponentProps<"div">) {
  return <div {...props} data-slot="select-trigger" />;
}

function SelectValueStub() {
  return <span data-slot="select-value" />;
}

function SelectContentStub(props: { children?: React.ReactNode }) {
  return <div data-slot="select-content">{props.children}</div>;
}

function SelectItemStub(props: { value?: string; children?: React.ReactNode }) {
  return (
    <div data-slot="select-item" data-value={props.value}>
      {props.children}
    </div>
  );
}

mock.module("@/components/ui/select", () => ({
  Select: SelectStub,
  SelectTrigger: SelectTriggerStub,
  SelectValue: SelectValueStub,
  SelectContent: SelectContentStub,
  SelectItem: SelectItemStub,
}));

// mock.module 必须先于被测模块加载，故用动态 import
const { UserFilterSelects } = await import("./user-filters");

const ROLE_OPTIONS = [
  { name: "admin", enabled: true },
  { name: "normal-user", enabled: true },
  { name: "auditor", enabled: false },
];

const LOGIN_METHOD_OPTIONS = [
  { id: "email", label: "邮箱密码" },
  { id: "casdoor", label: "Casdoor" },
];

const ALL_FILTERS = {
  kind: "all" as const,
  devices: "all" as const,
  policy: "all" as const,
  consent: "all" as const,
  role: "all",
  loginMethod: "all",
  status: "all" as const,
  phoneBound: "all" as const,
  phoneVerified: "all" as const,
};

let root: Root | null = null;

async function render(ui: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(ui);
  });
}

afterEach(async () => {
  if (root) {
    const current = root;
    await act(async () => {
      current.unmount();
    });
  }
  root = null;
  document.body.innerHTML = "";
});

beforeEach(() => {
  selectProps.length = 0;
});

/** 下拉触发器按渲染顺序返回 */
function triggers(): HTMLElement[] {
  return Array.from(document.body.querySelectorAll<HTMLElement>('[data-slot="select-trigger"]'));
}

describe("UserFilterSelects 列表筛选下拉", () => {
  it("按固定顺序渲染九个受控下拉，当前值来自 filters", async () => {
    await render(
      <UserFilterSelects
        filters={ALL_FILTERS}
        onFilterChange={mock((_patch: Partial<ListFilters>) => {})}
        roleOptions={ROLE_OPTIONS}
        loginMethodOptions={LOGIN_METHOD_OPTIONS}
      />,
    );

    expect(triggers().map((el) => el.getAttribute("aria-label"))).toEqual([
      "colKind",
      "filterDevices",
      "filterPolicy",
      "filterConsent",
      "colRole",
      "colLoginMethod",
      "colStatus",
      "filterPhoneBound",
      "filterPhoneVerified",
    ]);
    expect(selectProps.map((props) => props.value)).toEqual([
      "all",
      "all",
      "all",
      "all",
      "all",
      "all",
      "all",
      "all",
      "all",
    ]);
  });

  it("角色与登录方式下拉展示目录项，停用角色带后缀标注", async () => {
    await render(
      <UserFilterSelects
        filters={ALL_FILTERS}
        onFilterChange={mock((_patch: Partial<ListFilters>) => {})}
        roleOptions={ROLE_OPTIONS}
        loginMethodOptions={LOGIN_METHOD_OPTIONS}
      />,
    );

    const [kindSelect, , , , roleSelect, loginSelect] = Array.from(
      document.body.querySelectorAll<HTMLElement>('[data-slot="select"]'),
    );
    expect(kindSelect!.textContent).toContain("filterAllKind");
    expect(kindSelect!.textContent).toContain("kindStaff");
    expect(kindSelect!.textContent).toContain("kindApp");
    expect(roleSelect!.textContent).toContain("admin-pages.allRoles");
    expect(roleSelect!.textContent).toContain("normal-user");
    expect(roleSelect!.textContent).toContain("auditoroptionDisabled");
    expect(loginSelect!.textContent).toContain("filterAllLoginMethods");
    expect(loginSelect!.textContent).toContain("邮箱密码");
    expect(loginSelect!.textContent).toContain("Casdoor");
  });

  it("状态/手机绑定/手机验证下拉展示全部选项文案", async () => {
    await render(
      <UserFilterSelects
        filters={ALL_FILTERS}
        onFilterChange={mock((_patch: Partial<ListFilters>) => {})}
        roleOptions={ROLE_OPTIONS}
        loginMethodOptions={LOGIN_METHOD_OPTIONS}
      />,
    );

    const selects = Array.from(document.body.querySelectorAll<HTMLElement>('[data-slot="select"]'));
    expect(selects[6]!.textContent).toContain("filterAllStatus");
    expect(selects[6]!.textContent).toContain("optionStatusActive");
    expect(selects[6]!.textContent).toContain("optionStatusBanned");
    expect(selects[7]!.textContent).toContain("filterAllPhoneBound");
    expect(selects[7]!.textContent).toContain("optionPhoneBound");
    expect(selects[7]!.textContent).toContain("optionPhoneUnbound");
    expect(selects[8]!.textContent).toContain("filterAllPhoneVerified");
    expect(selects[8]!.textContent).toContain("phoneVerified");
    expect(selects[8]!.textContent).toContain("phoneUnverified");
  });

  it("每个筛选变更只写回对应字段并回到第 1 页", async () => {
    const onFilterChange = mock((_patch: Partial<ListFilters>) => {});
    await render(
      <UserFilterSelects
        filters={ALL_FILTERS}
        onFilterChange={onFilterChange}
        roleOptions={ROLE_OPTIONS}
        loginMethodOptions={LOGIN_METHOD_OPTIONS}
      />,
    );

    const changes: Array<[number, string, Partial<ListFilters>]> = [
      [0, "app", { kind: "app", page: 1 }],
      [1, "active", { devices: "active", page: 1 }],
      [2, "none", { policy: "none", page: 1 }],
      [3, "revoked", { consent: "revoked", page: 1 }],
      [4, "admin", { role: "admin", page: 1 }],
      [5, "casdoor", { loginMethod: "casdoor", page: 1 }],
      [6, "banned", { status: "banned", page: 1 }],
      [7, "bound", { phoneBound: "bound", page: 1 }],
      [8, "verified", { phoneVerified: "verified", page: 1 }],
    ];
    for (const [index, value, expected] of changes) {
      act(() => {
        selectProps[index]!.onValueChange!(value);
      });
      expect(onFilterChange).toHaveBeenLastCalledWith(expected);
    }
    expect(onFilterChange).toHaveBeenCalledTimes(9);
  });

  it("非默认筛选值反映到对应下拉的受控值", async () => {
    await render(
      <UserFilterSelects
        filters={{
          kind: "app",
          devices: "active",
          policy: "none",
          consent: "revoked",
          role: "admin",
          loginMethod: "casdoor",
          status: "banned",
          phoneBound: "bound",
          phoneVerified: "verified",
        }}
        onFilterChange={mock((_patch: Partial<ListFilters>) => {})}
        roleOptions={ROLE_OPTIONS}
        loginMethodOptions={LOGIN_METHOD_OPTIONS}
      />,
    );

    expect(selectProps.map((props) => props.value)).toEqual([
      "app",
      "active",
      "none",
      "revoked",
      "admin",
      "casdoor",
      "banned",
      "bound",
      "verified",
    ]);
  });
});
