/// <reference lib="dom" />

/**
 * 用户表格列定义测试（选择列 + 11 数据列 + 操作列）
 *
 * 用户故事：作为平台管理员，我希望在用户列表一眼看到姓名/身份类型/邮箱/手机号/
 * 设备数/防护配置/统计同意/角色/状态/最近登录方式/创建时间，并能对单行执行详情、
 * 编辑、重置密码、启停、伪装登录与删除。
 *
 * 验收标准：
 * - 十三列顺序固定；姓名列在强制改密时展示「待改密」徽章
 * - 身份类型列按 role + hasApp 展示员工 / APP / 员工+APP
 * - 设备列展示活跃/总数，无设备展示占位符；防护配置与统计同意按值展示
 * - 邮箱/手机号/最近登录方式空值展示占位符；手机号带验证状态徽章
 * - 角色与状态徽章按值着色；禁用用户的启停动作按当前状态切换文案与危险色
 * - 表头全选与行内勾选把 true/false 或用户 id 传给回调
 * - 六个行操作各自携带正确载荷
 */
import { describe, it, expect, mock, afterEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  /* Happy DOM 已在其他测试文件中注册 */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot, type Root } from "react-dom/client";

import type { UseAppFormatter } from "@/lib/i18n/use-app-formatter";

import type { UserItem, UserRowHandlers, UserSelection, UsersDictionary } from "./user-table";
import { buildUserColumns } from "./user-table";

/** admin-users 字典桩（仅覆盖表格读取的 key） */
/** admin-users 字典桩：key 直出；仅 consentSummary 保留占位符以验证替换 */
const USERS_DICT = new Proxy({ consentSummary: "{granted}/{revoked}/{unset}" } as Record<string, string>, {
  get: (target, key) => target[String(key)] ?? String(key),
});

const content = USERS_DICT as unknown as UsersDictionary;

/** 稳定可断言的日期格式化（记录传入的选项） */
const formatDate: UseAppFormatter["formatDate"] = (value, options) =>
  `${new Date(value).toISOString()}|${options?.dateStyle ?? ""}/${options?.timeStyle ?? ""}`;

const USER: UserItem = {
  id: "u1",
  name: "张三",
  email: "zhang@example.com",
  phoneNumber: "+8613800000000",
  phoneNumberVerified: true,
  role: "admin",
  banned: false,
  createdAt: "2026-01-02T03:04:05.000Z",
  lastLoginMethod: "email",
  mustChangePassword: false,
  hasApp: false,
  activeDevices: 0,
  totalDevices: 0,
  policyStatus: null,
  consentGranted: 0,
  consentRevoked: 0,
  consentUnset: 0,
  lastAuthAt: null,
};

/** 行操作回调夹具 */
function makeHandlers(): UserRowHandlers {
  return {
    openDetail: mock((_id: string) => {}),
    openEdit: mock((_user: UserItem) => {}),
    openResetModal: mock((_user: UserItem) => {}),
    openToggle: mock((_user: UserItem) => {}),
    openImpersonate: mock((_user: UserItem) => {}),
    openDelete: mock((_user: UserItem) => {}),
  };
}

function makeSelection(selectedIds: string[] = [], allSelected = false): UserSelection {
  return {
    selectedIds: new Set(selectedIds),
    allSelected,
    toggleRow: mock((_id: string) => {}),
    toggleAll: mock((_checked: boolean) => {}),
  };
}

let root: Root | null = null;

/** 挂载单行表格探针并冲刷首帧 */
async function renderRow({
  user = USER,
  selection = makeSelection(),
  handlers = makeHandlers(),
}: {
  user?: UserItem;
  selection?: UserSelection;
  handlers?: UserRowHandlers;
} = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const columns = buildUserColumns(content, formatDate, handlers, selection);
  await act(async () => {
    root!.render(
      <table>
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col.key} data-col={col.key}>
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            {columns.map((col) => (
              <td key={col.key} data-col={col.key}>
                {col.render(user)}
              </td>
            ))}
          </tr>
        </tbody>
      </table>,
    );
  });
  return { selection, handlers };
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

function cell(key: string): HTMLElement {
  const el = document.body.querySelector<HTMLElement>(`td[data-col="${key}"]`);
  if (!el) throw new Error(`未找到单元格：${key}`);
  return el;
}

function click(el: Element) {
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

function rowButtons(): HTMLButtonElement[] {
  return Array.from(cell("actions").querySelectorAll<HTMLButtonElement>("button"));
}

describe("buildUserColumns 表格列", () => {
  it("十三列按固定顺序渲染，表头文案来自字典", async () => {
    await renderRow();

    const keys = Array.from(document.body.querySelectorAll("th")).map((th) => th.getAttribute("data-col"));
    expect(keys).toEqual([
      "select",
      "name",
      "kind",
      "email",
      "phone",
      "devices",
      "policy",
      "consent",
      "role",
      "status",
      "lastLoginMethod",
      "createdAt",
      "actions",
    ]);
    expect(
      Array.from(document.body.querySelectorAll("th"))
        .slice(1)
        .map((th) => th.textContent?.trim()),
    ).toEqual([
      "colName",
      "colKind",
      "colEmail",
      "colPhone",
      "colDevices",
      "colPolicy",
      "colConsent",
      "colRole",
      "colStatus",
      "colLastLogin",
      "colCreatedAt",
      "colActions",
    ]);
  });

  it("身份类型列按 role + hasApp 展示员工 / APP / 员工+APP", async () => {
    await renderRow({ user: { ...USER, role: "admin", hasApp: false } });
    expect(cell("kind").textContent).toBe("kindStaff");

    await act(async () => {
      root!.unmount();
    });
    document.body.innerHTML = "";
    await renderRow({ user: { ...USER, role: "admin", hasApp: true } });
    expect(cell("kind").textContent).toBe("kindBoth");

    await act(async () => {
      root!.unmount();
    });
    document.body.innerHTML = "";
    await renderRow({ user: { ...USER, role: "normal-user", hasApp: true } });
    expect(cell("kind").textContent).toBe("kindApp");

    await act(async () => {
      root!.unmount();
    });
    document.body.innerHTML = "";
    await renderRow({ user: { ...USER, role: "normal-user", hasApp: false } });
    expect(cell("kind").textContent).toBe("—");
  });

  it("设备列展示活跃/总数，无设备展示占位符", async () => {
    await renderRow({ user: { ...USER, activeDevices: 2, totalDevices: 3 } });
    expect(cell("devices").textContent).toBe("2/3");

    await act(async () => {
      root!.unmount();
    });
    document.body.innerHTML = "";
    await renderRow({ user: { ...USER, activeDevices: 0, totalDevices: 0 } });
    expect(cell("devices").textContent).toBe("—");
  });

  it("防护配置与统计同意列按值展示", async () => {
    await renderRow({
      user: {
        ...USER,
        policyStatus: "active",
        consentGranted: 2,
        consentRevoked: 1,
        consentUnset: 0,
      },
    });
    expect(cell("policy").textContent).toBe("policyActive");
    expect(cell("policy").querySelector('[data-slot="badge"]')?.className).toContain("text-success");
    expect(cell("consent").textContent).toBe("2/1/0");

    await act(async () => {
      root!.unmount();
    });
    document.body.innerHTML = "";
    await renderRow({ user: { ...USER, policyStatus: "archived" } });
    expect(cell("policy").textContent).toBe("policyArchived");

    await act(async () => {
      root!.unmount();
    });
    document.body.innerHTML = "";
    await renderRow({ user: { ...USER, policyStatus: null } });
    expect(cell("policy").textContent).toBe("policyNone");
  });

  it("强制改密的用户在姓名列带「待改密」徽章，普通用户不带", async () => {
    await renderRow({ user: { ...USER, mustChangePassword: true } });
    expect(cell("name").textContent).toContain("张三");
    expect(cell("name").textContent).toContain("badgeMustChangePassword");

    const badge = cell("name").querySelector('[data-slot="badge"]');
    expect(badge?.className).toContain("text-warning");
  });

  it("普通用户姓名列不渲染待改密徽章", async () => {
    await renderRow({ user: { ...USER, mustChangePassword: false } });
    expect(cell("name").textContent).toContain("张三");
    expect(cell("name").textContent).not.toContain("badgeMustChangePassword");
    expect(cell("name").querySelector('[data-slot="badge"]')).toBeNull();
  });

  it("邮箱与手机号为空时展示占位符，不渲染验证徽章", async () => {
    await renderRow({ user: { ...USER, email: null, phoneNumber: null } });
    expect(cell("email").textContent).toBe("-");
    expect(cell("phone").textContent).toBe("—");
    expect(cell("phone").querySelector('[data-slot="badge"]')).toBeNull();
  });

  it("手机号按验证状态展示徽章与颜色", async () => {
    await renderRow({ user: { ...USER, phoneNumberVerified: true } });
    expect(cell("phone").textContent).toContain("+8613800000000");
    expect(cell("phone").textContent).toContain("phoneVerified");
    expect(cell("phone").querySelector('[data-slot="badge"]')?.className).toContain("text-success");

    await act(async () => {
      root!.unmount();
    });
    document.body.innerHTML = "";
    await renderRow({ user: { ...USER, phoneNumberVerified: false } });
    expect(cell("phone").textContent).toContain("phoneUnverified");
    expect(cell("phone").querySelector('[data-slot="badge"]')?.className).toContain("text-muted-foreground");
  });

  it("角色与状态徽章按值着色", async () => {
    await renderRow();
    expect(cell("role").textContent).toBe("admin");
    expect(cell("role").querySelector('[data-slot="badge"]')?.className).toContain("text-destructive");
    expect(cell("status").textContent).toBe("statusActive");
    expect(cell("status").querySelector('[data-slot="badge"]')?.className).toContain("text-success");

    await act(async () => {
      root!.unmount();
    });
    document.body.innerHTML = "";
    await renderRow({ user: { ...USER, role: "normal-user", banned: true } });
    expect(cell("role").querySelector('[data-slot="badge"]')?.className).toContain("text-info");
    expect(cell("status").textContent).toBe("statusBanned");
    expect(cell("status").querySelector('[data-slot="badge"]')?.className).toContain("text-destructive");
  });

  it("最近登录方式为空展示占位符，创建时间交给应用格式化器", async () => {
    await renderRow({ user: { ...USER, lastLoginMethod: null } });
    expect(cell("lastLoginMethod").textContent).toBe("-");
    expect(cell("createdAt").textContent).toBe("2026-01-02T03:04:05.000Z|medium/medium");

    await act(async () => {
      root!.unmount();
    });
    document.body.innerHTML = "";
    await renderRow({ user: { ...USER, lastLoginMethod: "casdoor" } });
    expect(cell("lastLoginMethod").textContent).toBe("casdoor");
  });

  it("六个行操作按顺序渲染，分别携带 id 或用户对象", async () => {
    const { handlers } = await renderRow();

    expect(rowButtons().map((btn) => btn.textContent)).toEqual([
      "actionDetail",
      "actionEdit",
      "actionResetPassword",
      "actionDisable",
      "actionImpersonate",
      "actionDeleteUser",
    ]);

    click(rowButtons()[0]!);
    expect(handlers.openDetail).toHaveBeenCalledWith("u1");
    click(rowButtons()[1]!);
    expect(handlers.openEdit).toHaveBeenCalledWith(USER);
    click(rowButtons()[2]!);
    expect(handlers.openResetModal).toHaveBeenCalledWith(USER);
    click(rowButtons()[3]!);
    expect(handlers.openToggle).toHaveBeenCalledWith(USER);
    click(rowButtons()[4]!);
    expect(handlers.openImpersonate).toHaveBeenCalledWith(USER);
    click(rowButtons()[5]!);
    expect(handlers.openDelete).toHaveBeenCalledWith(USER);
  });

  it("禁用用户的启停动作显示启用且不带危险色", async () => {
    await renderRow({ user: { ...USER, banned: true } });
    const toggle = rowButtons().find((btn) => btn.textContent?.includes("actionEnable"));
    expect(toggle).toBeDefined();
    expect(toggle!.className).not.toContain("text-destructive");
    expect(rowButtons().find((btn) => btn.textContent === "actionDisable")).toBeUndefined();
  });

  it("正常用户的禁用动作与删除/伪装登录使用危险色", async () => {
    await renderRow();
    const destructive = rowButtons().filter((btn) => btn.className.includes("text-destructive"));
    expect(destructive.map((btn) => btn.textContent)).toEqual([
      "actionDisable",
      "actionImpersonate",
      "actionDeleteUser",
    ]);
  });

  it("表头全选把布尔值传给 toggleAll", async () => {
    const { selection } = await renderRow({ selection: makeSelection([], false) });
    const headerCheckbox = document.body.querySelector<HTMLElement>('th[data-col="select"] [data-slot="checkbox"]');
    expect(headerCheckbox).not.toBeNull();
    click(headerCheckbox!);
    expect(selection.toggleAll).toHaveBeenCalledWith(true);

    await act(async () => {
      root!.unmount();
    });
    document.body.innerHTML = "";
    const checked = makeSelection(["u1"], true);
    await renderRow({ selection: checked });
    const headerChecked = document.body.querySelector<HTMLElement>('th[data-col="select"] [data-slot="checkbox"]');
    expect(headerChecked?.getAttribute("aria-checked")).toBe("true");
    click(headerChecked!);
    expect(checked.toggleAll).toHaveBeenCalledWith(false);
  });

  it("行内勾选受控于 selectedIds，点击回传用户 id", async () => {
    const { selection } = await renderRow({ selection: makeSelection([], false) });
    const rowCheckbox = document.body.querySelector<HTMLElement>('td[data-col="select"] [data-slot="checkbox"]');
    expect(rowCheckbox?.getAttribute("aria-checked")).toBe("false");
    expect(rowCheckbox?.getAttribute("aria-label")).toBe("colSelect：张三");
    click(rowCheckbox!);
    expect(selection.toggleRow).toHaveBeenCalledWith("u1");

    await act(async () => {
      root!.unmount();
    });
    document.body.innerHTML = "";
    const selected = makeSelection(["u1"], false);
    await renderRow({ selection: selected });
    const checkedBox = document.body.querySelector<HTMLElement>('td[data-col="select"] [data-slot="checkbox"]');
    expect(checkedBox?.getAttribute("aria-checked")).toBe("true");
  });
});
