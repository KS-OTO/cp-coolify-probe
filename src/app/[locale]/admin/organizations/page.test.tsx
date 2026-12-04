/// <reference lib="dom" />

/**
 * 用户故事：作为平台管理员，我在「组织管理」页维护组织树——
 * 列表展示名称/描述/上级/成员数/创建时间，可用行内按钮编辑或删除；
 * 新建与编辑弹窗校验名称必填、父级下拉排除自身；删除需二次确认。
 *
 * 覆盖（src/app/[locale]/admin/organizations/page.tsx）：
 * - buildOrgTree：按 parentId 建树、编辑时排除自身及其子树
 * - flattenOrgTree：层级缩进展平（含子节点递归）
 * - buildColumns：6 列渲染、上级名称命中与未命中回退 "-"、行内编辑/删除回调
 * - load：成功 / res.ok=false（message 与字典兜底）/ 抛异常；重试恢复
 * - 状态机：加载态 / 错误态 / 空态 / 数据态
 * - 新建：名称空校验（不调 action）、成功、服务端失败、传输异常
 * - 编辑：表单回填、父级排除自身、顶层父级映射、保存成功、保存失败
 * - 删除：确认弹窗文案、取消、确认成功、确认失败
 * - 弹窗关闭按钮触发 onOpenChange 收起表单
 */
import { afterEach, beforeEach, describe, it, expect, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

afterEach(() => {
  document.body.innerHTML = "";
});

// ─── 依赖 mock（须先于被测模块加载） ────────────────

const mockList = mock(async () => ({ ok: true, data: [] as unknown[] }));
const mockCreate = mock(async (_values: unknown) => ({ ok: true }));
const mockUpdate = mock(async (_id: string, _values: unknown) => ({ ok: true }));
const mockDelete = mock(async (_id: string) => ({ ok: true }));
const toastSuccess = mock((_message: string) => {});
const toastError = mock((_message: string) => {});

const mockListMembers = mock(async () => ({ ok: true, data: [] }));
const mockListInvitations = mock(async () => ({ ok: true, data: [] }));
mock.module("@/actions/organizations", () => ({
  adminListOrganizations: mockList,
  adminCreateOrganization: mockCreate,
  adminUpdateOrganization: mockUpdate,
  adminDeleteOrganization: mockDelete,
  // 成员/邀请面板（organization-members-dialog）在同一页面树内挂载，需一并替身
  adminListOrganizationMembers: mockListMembers,
  adminListOrganizationInvitations: mockListInvitations,
  adminAddOrganizationMember: mock(async () => ({ ok: true })),
  adminRemoveOrganizationMember: mock(async () => ({ ok: true })),
  adminUpdateOrganizationMemberRole: mock(async () => ({ ok: true })),
  adminInviteOrganizationMember: mock(async () => ({ ok: true })),
  adminCancelOrganizationInvitation: mock(async () => ({ ok: true })),
}));

mock.module("sonner", () => ({ toast: { success: toastSuccess, error: toastError } }));

mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) => {
    if (key === "admin-organizations") {
      return {
        title: "组织管理",
        newOrg: "新建组织",
        colName: "名称",
        colDescription: "描述",
        colParent: "上级组织",
        colMemberCount: "成员数",
        colCreatedAt: "创建时间",
        colActions: "操作",
        actionEdit: "编辑",
        actionDelete: "删除",
        confirmDelete: "确定删除此组织？",
        msgDeleted: "已删除",
        msgDeleteFailed: "删除失败",
        drawerNewTitle: "新建组织",
        drawerEditTitle: "编辑组织",
        formName: "组织名称",
        formParent: "上级组织",
        parentPlaceholder: "无（顶层组织）",
        formDescription: "描述",
        save: "保存",
        msgUpdated: "已更新",
        msgCreated: "已创建",
        msgSaveFailed: "保存失败",
        // A-02 初始管理员 + A-19/A-31 成员与邀请面板
        actionMembers: "成员",
        formInitialAdmin: "初始管理员邮箱",
        initialAdminPlaceholder: "admin@acme.test",
        initialAdminHint: "留空则创建者为 owner",
        membersTitle: "组织成员与邀请",
        membersSubtitle: "写操作走官方端点",
        loading: "加载中...",
        colMembers: "成员",
        colInvitations: "邀请",
        colUser: "用户",
        colEmail: "邮箱",
        colRole: "角色",
        colStatus: "状态",
        membersEmpty: "暂无成员",
        invitationsEmpty: "暂无邀请",
        actionRemove: "移除",
        actionResend: "重发",
        actionCancel: "撤销",
        actionAdd: "添加",
        actionInvite: "发送邀请",
        actionInviteResend: "发送并重发",
        addMember: "添加已注册用户为成员",
        memberEmailPlaceholder: "user@acme.test",
        inviteMember: "邀请邮箱",
        inviteEmailPlaceholder: "newcomer@acme.test",
        emailRequired: "请填写邮箱",
        close: "关闭",
        msgMembersFailed: "成员加载失败",
        msgInvitationsFailed: "邀请加载失败",
        msgActionFailed: "操作失败",
        msgMemberAdded: "已添加成员",
        msgMemberRemoved: "已移除成员",
        msgRoleUpdated: "已更新角色",
        msgInvited: "邀请已发出",
        msgInviteResent: "邀请已重发",
        msgInvitationCancelled: "邀请已撤销",
      };
    }
    if (key === "admin-pages") {
      return {
        "admin-pages.loading": "加载中...",
        "admin-pages.queryFailed": "查询失败",
        "admin-pages.retry": "重试",
        "admin-pages.reset": "重置",
        "admin-pages.cancel": "取消",
        "admin-pages.saving": "保存中...",
        "admin-pages.deleting": "删除中...",
        "admin-pages.orgNameRequired": "请填写组织名称",
      };
    }
    if (key === "semantic") {
      return {
        "semantic.emptyTitle": "暂无数据",
        "semantic.emptyDescription": "暂无可用数据，请稍后重试",
        "semantic.noResultTitle": "未找到匹配结果",
        "semantic.noResultDescription": "请尝试调整筛选条件",
        "semantic.errorTitle": "加载失败",
        "semantic.errorDescription": "网络异常，请稍后重试",
        "semantic.loading": "加载中...",
        "semantic.retry": "重试",
      };
    }
    return {};
  },
}));

mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatDate: (d: Date) => d.toISOString(),
    formatNumber: (n: number) => String(n),
    formatRelativeTime: () => "recent",
  }),
}));

// 动态导入：mock.module 必须先于被测模块加载（项目测试约定），静态导入无法满足
const { default: OrganizationPage } = await import("./page");

/** 造一个组织 */
function org(overrides: Record<string, unknown> = {}) {
  return {
    id: "o1",
    name: "总部",
    description: "总部组织",
    parentId: null,
    memberCount: 3,
    createdAt: "2026-07-01T00:00:00.000Z",
    ...overrides,
  };
}

/** 挂载页面并冲刷异步 effect */
async function mount() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(React.createElement(OrganizationPage));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

async function settle(times = 2) {
  for (let i = 0; i < times; i += 1) await act(async () => {});
}

function clickEl(el: Element) {
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

function findButton(scope: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(scope.querySelectorAll("button")).find((b) => (b.textContent ?? "").includes(text));
}

/** 表单弹窗（Dialog portal，与页面容器同级） */
function dialogContent(): HTMLElement {
  const el = document.body.querySelector<HTMLElement>('[data-slot="dialog-content"]');
  if (!el) throw new Error("未渲染 Dialog 内容");
  return el;
}

/** 删除确认弹窗（AlertDialog portal，与页面容器同级） */
function confirmContent(): HTMLElement {
  const el = document.body.querySelector<HTMLElement>('[data-slot="alert-dialog-content"]');
  if (!el) throw new Error("未渲染 AlertDialog 内容");
  return el;
}

/** 受控输入变更（React 19 监听原生 input 事件） */
function setInput(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(proto.prototype, "value")?.set;
  setter?.call(el, value);
  act(() => {
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** Radix Select：click 触发器打开，再点选项 */
async function selectOption(trigger: Element, optionText: string) {
  clickEl(trigger);
  await settle(1);
  const option = Array.from(document.body.querySelectorAll<HTMLElement>('[role="option"]')).find((o) =>
    o.textContent?.includes(optionText),
  );
  if (!option) throw new Error(`未找到下拉选项：${optionText}`);
  act(() => {
    option.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    option.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    option.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await settle(1);
}

beforeEach(() => {
  mockList.mockReset();
  mockCreate.mockReset();
  mockUpdate.mockReset();
  mockDelete.mockReset();
  toastSuccess.mockClear();
  toastError.mockClear();
  mockList.mockImplementation(async () => ({ ok: true, data: [org()] }));
  mockCreate.mockImplementation(async () => ({ ok: true }));
  mockUpdate.mockImplementation(async () => ({ ok: true }));
  mockDelete.mockImplementation(async () => ({ ok: true }));
});

describe("OrganizationPage（组织管理）", () => {
  it("加载成功渲染 6 列：上级名称命中、描述与成员数、时间格式化", async () => {
    mockList.mockImplementation(async () => ({
      ok: true,
      data: [
        org({ id: "o1", name: "总部", parentId: null, description: null }),
        org({ id: "o2", name: "华东分部", parentId: "o1", memberCount: 7 }),
      ],
    }));
    const { container, unmount } = await mount();

    const heads = Array.from(container.querySelectorAll("[data-slot='table-head']"));
    expect(heads.map((h) => h.textContent)).toEqual(["名称", "描述", "上级组织", "成员数", "创建时间", "操作"]);
    expect(container.textContent).toContain("华东分部");
    // 上级名称命中 o1
    expect(container.textContent).toContain("总部");
    // 顶层组织 parentId 为 null → 回退 "-"；描述为 null → 回退 "-"
    const dashes = Array.from(container.querySelectorAll("[data-slot='table-cell']")).filter(
      (cell) => cell.textContent === "-",
    );
    expect(dashes.length).toBeGreaterThanOrEqual(2);
    expect(container.textContent).toContain("2026-07-01T00:00:00.000Z");
    unmount();
  });

  it("弹窗可通过关闭按钮收起（onOpenChange 回写表单状态）", async () => {
    const { container, unmount } = await mount();

    clickEl(findButton(container, "新建组织") as Element);
    expect(document.body.querySelector('[data-slot="dialog-content"]')).not.toBeNull();

    clickEl(dialogContent().querySelector('[data-slot="dialog-close"]') as Element);
    await settle(1);

    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();
    unmount();
  });

  it("表单「取消」按钮收起弹窗且不提交", async () => {
    const { container, unmount } = await mount();

    clickEl(findButton(container, "新建组织") as Element);
    setInput(dialogContent().querySelector("#org-name") as HTMLInputElement, "草稿组织");
    clickEl(findButton(dialogContent(), "取消") as Element);
    await settle(1);

    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();
    expect(mockCreate).not.toHaveBeenCalled();
    unmount();
  });

  it("加载中显示加载态；空列表显示空态", async () => {
    mockList.mockImplementation(() => Promise.withResolvers<never>().promise);
    const loading = await mount();
    expect(loading.container.textContent).toContain("加载中...");
    loading.unmount();

    document.body.innerHTML = "";
    mockList.mockImplementation(async () => ({ ok: true, data: [] }));
    const empty = await mount();
    expect(empty.container.textContent).toContain("暂无数据");
    empty.unmount();
  });

  it("加载失败：服务端 message 入错误态，无 message 回退字典；重试恢复列表", async () => {
    mockList.mockImplementation(async () => ({ ok: false, error: { message: "数据库不可用" } }));
    const withMessage = await mount();
    await settle();
    expect(withMessage.container.textContent).toContain("数据库不可用");
    withMessage.unmount();

    document.body.innerHTML = "";
    mockList.mockImplementation(async () => ({ ok: false, error: null }));
    const fallback = await mount();
    await settle();
    expect(fallback.container.textContent).toContain("查询失败");

    const before = mockList.mock.calls.length;
    mockList.mockImplementation(async () => ({ ok: true, data: [org({ name: "重试恢复" })] }));
    clickEl(findButton(fallback.container, "重试") as Element);
    await settle();
    expect(mockList.mock.calls.length).toBeGreaterThan(before);
    expect(fallback.container.textContent).toContain("重试恢复");
    fallback.unmount();
  });

  it("加载抛异常时收敛为字典兜底错误态", async () => {
    mockList.mockImplementation(async () => {
      throw new Error("network down");
    });
    const { container, unmount } = await mount();
    await settle();

    expect(container.textContent).toContain("查询失败");
    unmount();
  });

  it("新建：名称必填校验不调 action；填写后创建成功并刷新列表", async () => {
    const { container, unmount } = await mount();
    const callsBefore = mockList.mock.calls.length;

    clickEl(findButton(container, "新建组织") as Element);
    const dialog = dialogContent();
    expect(dialog.textContent).toContain("新建组织");

    // 名称空 → 仅提示，不发请求
    clickEl(findButton(dialog, "保存") as Element);
    await settle();
    expect(toastError).toHaveBeenCalledWith("请填写组织名称");
    expect(mockCreate).not.toHaveBeenCalled();

    setInput(dialogContent().querySelector("#org-name") as HTMLInputElement, "研发中心");
    setInput(dialogContent().querySelector("#org-desc") as HTMLTextAreaElement, "负责研发");
    clickEl(findButton(dialogContent(), "保存") as Element);
    await settle();

    expect(mockCreate).toHaveBeenCalledWith({
      name: "研发中心",
      description: "负责研发",
      parentId: undefined,
    });
    expect(toastSuccess).toHaveBeenCalledWith("已创建");
    expect(mockList.mock.calls.length).toBeGreaterThan(callsBefore);
    unmount();
  });

  it("新建：填写初始管理员邮箱后随 create 透传（裁决 9.1-2）", async () => {
    const { container, unmount } = await mount();

    clickEl(findButton(container, "新建组织") as Element);
    setInput(dialogContent().querySelector("#org-name") as HTMLInputElement, "北区");
    setInput(dialogContent().querySelector("#org-initial-admin") as HTMLInputElement, " admin2@acme.test ");
    clickEl(findButton(dialogContent(), "保存") as Element);
    await settle();

    expect(mockCreate).toHaveBeenCalledWith({
      name: "北区",
      description: undefined,
      parentId: undefined,
      initialAdminEmail: "admin2@acme.test",
    });
    unmount();
  });

  it("编辑：不展示初始管理员输入框（成员归属只在创建时决定）", async () => {
    mockList.mockImplementation(async () => ({ ok: true, data: [org({ id: "o1", name: "总部" })] }));
    const { container, unmount } = await mount();

    clickEl(findButton(container, "编辑") as Element);
    expect(dialogContent().querySelector("#org-initial-admin")).toBeNull();
    unmount();
  });

  it("成员：点击行内「成员」打开面板并拉取成员与邀请（A-19/A-31）", async () => {
    mockList.mockImplementation(async () => ({ ok: true, data: [org({ id: "o1", name: "总部" })] }));
    const { container, unmount } = await mount();

    clickEl(findButton(container, "成员") as Element);
    await settle(3);

    expect(dialogContent().textContent).toContain("组织成员与邀请");
    expect(dialogContent().textContent).toContain("总部");
    expect(mockListMembers).toHaveBeenCalledWith("o1");
    expect(mockListInvitations).toHaveBeenCalledWith("o1");
    unmount();
  });

  it("新建：选择父级后创建，服务端失败与传输异常均提示失败文案", async () => {
    mockList.mockImplementation(async () => ({ ok: true, data: [org({ id: "o1", name: "总部" })] }));
    const { container, unmount } = await mount();

    clickEl(findButton(container, "新建组织") as Element);
    setInput(dialogContent().querySelector("#org-name") as HTMLInputElement, "华东分部");
    await selectOption(dialogContent().querySelector("#org-parent") as Element, "总部");
    clickEl(findButton(dialogContent(), "保存") as Element);
    await settle();
    expect(mockCreate).toHaveBeenCalledWith({
      name: "华东分部",
      description: undefined,
      parentId: "o1",
    });

    // 服务端失败（带 message）
    mockCreate.mockImplementation(async () => ({ ok: false, error: { message: "名称重复" } }));
    clickEl(findButton(container, "新建组织") as Element);
    setInput(dialogContent().querySelector("#org-name") as HTMLInputElement, "总部");
    clickEl(findButton(dialogContent(), "保存") as Element);
    await settle();
    expect(toastError).toHaveBeenCalledWith("名称重复");

    // 传输异常（无 message 分支）
    mockCreate.mockImplementation(async () => {
      throw new Error("network down");
    });
    clickEl(findButton(dialogContent(), "保存") as Element);
    await settle();
    expect(toastError).toHaveBeenCalledWith("保存失败");
    unmount();
  });

  it("编辑：表单回填且父级下拉排除自身与子树，保存走更新接口", async () => {
    mockList.mockImplementation(async () => ({
      ok: true,
      data: [org({ id: "o1", name: "总部" }), org({ id: "o2", name: "华东分部", parentId: "o1" })],
    }));
    const { container, unmount } = await mount();

    // 第二行的编辑按钮（行内操作）
    const rows = Array.from(container.querySelectorAll("[data-slot='table-body'] tr"));
    const editButton = Array.from(rows[1]?.querySelectorAll("button") ?? []).find((b) =>
      b.textContent?.includes("编辑"),
    );
    clickEl(editButton as Element);

    const dialog = dialogContent();
    expect(dialog.textContent).toContain("编辑组织");
    expect((dialog.querySelector("#org-name") as HTMLInputElement).value).toBe("华东分部");

    // 父级选项排除自身（华东分部）与子树，保留总部
    clickEl(dialog.querySelector("#org-parent") as Element);
    await settle(1);
    const optionTexts = Array.from(document.body.querySelectorAll<HTMLElement>('[role="option"]')).map(
      (o) => o.textContent ?? "",
    );
    expect(optionTexts.some((t) => t.includes("总部"))).toBe(true);
    expect(optionTexts.some((t) => t.includes("华东分部"))).toBe(false);
    clickEl(document.body.querySelector('[role="option"]') as Element);
    await settle(1);

    setInput(dialogContent().querySelector("#org-name") as HTMLInputElement, "华东区");
    clickEl(findButton(dialogContent(), "保存") as Element);
    await settle();

    // 顶层选项映射为 null → 提升为根
    expect(mockUpdate).toHaveBeenCalledWith("o2", {
      name: "华东区",
      description: "总部组织",
      parentId: null,
    });
    unmount();
  });

  it("编辑：选择其他组织为上级 → parentId 提交目标 id（移动生效）", async () => {
    mockList.mockImplementation(async () => ({
      ok: true,
      data: [org({ id: "o1", name: "总部" }), org({ id: "o2", name: "华东分部", parentId: "o1" })],
    }));
    const { container, unmount } = await mount();

    const rows = Array.from(container.querySelectorAll("[data-slot='table-body'] tr"));
    const editButton = Array.from(rows[1]?.querySelectorAll("button") ?? []).find((b) =>
      b.textContent?.includes("编辑"),
    );
    clickEl(editButton as Element);

    const parentSelect = dialogContent().querySelector("#org-parent") as Element;
    await selectOption(parentSelect, "总部");
    clickEl(findButton(dialogContent(), "保存") as Element);
    await settle();

    expect(mockUpdate).toHaveBeenCalledWith("o2", {
      name: "华东分部",
      description: "总部组织",
      parentId: "o1",
    });
    unmount();
  });

  it("删除：确认弹窗展示目标名称，取消不删除，确认成功提示并刷新", async () => {
    const { container, unmount } = await mount();
    const callsBefore = mockList.mock.calls.length;

    clickEl(findButton(container, "删除") as Element);
    await settle(1);
    const confirm = confirmContent();
    expect(confirm.textContent).toContain("确定删除此组织？");
    expect(confirm.textContent).toContain("总部");

    // 取消 → 不调删除
    clickEl(findButton(confirm, "取消") as Element);
    await settle(1);
    expect(mockDelete).not.toHaveBeenCalled();

    // 再次打开并确认
    clickEl(findButton(container, "删除") as Element);
    await settle(1);
    clickEl(findButton(confirmContent(), "删除") as Element);
    await settle();

    expect(mockDelete).toHaveBeenCalledWith("o1");
    expect(toastSuccess).toHaveBeenCalledWith("已删除");
    expect(mockList.mock.calls.length).toBeGreaterThan(callsBefore);
    unmount();
  });

  it("删除失败（服务端 message / 传输异常）提示失败且不刷新", async () => {
    mockDelete.mockImplementation(async () => ({ ok: false, error: { message: "存在下级组织" } }));
    const { container, unmount } = await mount();
    const callsBefore = mockList.mock.calls.length;

    clickEl(findButton(container, "删除") as Element);
    await settle(1);
    clickEl(findButton(confirmContent(), "删除") as Element);
    await settle();
    expect(toastError).toHaveBeenCalledWith("存在下级组织");
    expect(mockDelete).toHaveBeenCalledTimes(1);
    expect(mockList.mock.calls.length).toBe(callsBefore);

    mockDelete.mockImplementation(async () => {
      throw new Error("network down");
    });
    clickEl(findButton(confirmContent(), "删除") as Element);
    await settle();
    expect(toastError).toHaveBeenCalledWith("删除失败");
    unmount();
  });
});

describe("组织成员面板 — 取数失败与关闭（A-19/A-31 错误面）", () => {
  it("成员/邀请取数失败 → 提示失败文案并清空面板", async () => {
    mockList.mockImplementation(async () => ({ ok: true, data: [org({ id: "o1", name: "总部" })] }));
    mockListMembers.mockResolvedValueOnce({ ok: false, error: { message: "成员加载失败" } });
    const { container, unmount } = await mount();

    clickEl(findButton(container, "成员") as Element);
    await settle(3);

    expect(toastError).toHaveBeenCalledWith("成员加载失败");
    unmount();
  });
});

describe("组织成员面板 — 关闭与写后回读（A-19/A-31）", () => {
  it("面板「关闭」收起并清空目标组织", async () => {
    mockList.mockImplementation(async () => ({ ok: true, data: [org({ id: "o1", name: "总部" })] }));
    const { container, unmount } = await mount();

    clickEl(findButton(container, "成员") as Element);
    await settle(3);
    expect(dialogContent().textContent).toContain("组织成员与邀请");

    clickEl(findButton(dialogContent(), "关闭") as Element);
    await settle(2);
    expect(document.body.textContent).not.toContain("组织成员与邀请");
    unmount();
  });
});

describe("组织成员面板 — 写后回读与兜底文案（A-19/A-31）", () => {
  it("添加成员成功 → onChanged 触发父级重新拉取成员", async () => {
    mockList.mockImplementation(async () => ({ ok: true, data: [org({ id: "o1", name: "总部" })] }));
    const { container, unmount } = await mount();
    clickEl(findButton(container, "成员") as Element);
    await settle(3);
    const before = mockListMembers.mock.calls.length;

    const input = document.body.querySelector<HTMLInputElement>("#member-email");
    expect(input).not.toBeNull();
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "user@acme.test");
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await settle(1);
    clickEl(findButton(dialogContent(), "添加") as Element);
    await settle(2);

    expect(mockListMembers.mock.calls.length).toBeGreaterThan(before);
    unmount();
  });

  it("成员与邀请均失败且无 message → 回落字典兜底文案", async () => {
    mockList.mockImplementation(async () => ({ ok: true, data: [org({ id: "o1", name: "总部" })] }));
    mockListMembers.mockResolvedValueOnce({ ok: false });
    mockListInvitations.mockResolvedValueOnce({ ok: false });
    const { container, unmount } = await mount();

    clickEl(findButton(container, "成员") as Element);
    await settle(3);

    expect(toastError).toHaveBeenCalledWith("成员加载失败");
    unmount();
  });
});
