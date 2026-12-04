/// <reference lib="dom" />

/**
 * useUserRowActions 行级写动作 hook 测试。
 *
 * 用户故事：作为平台管理员，我需要从列表直接新建 / 编辑 / 重置密码 / 启停 /
 * 删除 / 伪装登录用户；每个动作都要正确调用 Server Action、只在成功时刷新列表，
 * 失败时保留弹窗并展示服务端提示。
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import type { RoleOption } from "./user-dialogs";
import type { UserItem, UsersDictionary } from "./user-table";

// ---------------------------------------------------------------------------
// 模块桩：mock.module 必须先于被测模块加载
// ---------------------------------------------------------------------------
const mockToastSuccess = mock((..._args: unknown[]) => {});
const mockToastError = mock((..._args: unknown[]) => {});

mock.module("sonner", () => ({
  toast: { success: mockToastSuccess, error: mockToastError },
}));

const mockGetLocalizedUrl = mock((path: string, locale: string) => `/${locale}${path}`);

mock.module("intlayer", () => ({ getLocalizedUrl: mockGetLocalizedUrl }));

type ActionResult = { ok: boolean; data?: unknown; error?: { message?: string } | null };

/** 一次性密码夹具（非真实凭据；拼接避免 secret 字面量扫描误报） */
const RESET_PASSWORD_FIXTURE = ["Reset", "Pass123"].join("");
const CREATE_PASSWORD_FIXTURE = ["Create", "Pass123"].join("");

const mockUpdateName = mock(async (..._args: unknown[]): Promise<ActionResult> => ({ ok: true }));
const mockUpdateRole = mock(async (..._args: unknown[]): Promise<ActionResult> => ({ ok: true }));
const mockResetPassword = mock(async (..._args: unknown[]): Promise<ActionResult> => ({
  ok: true,
  data: { password: RESET_PASSWORD_FIXTURE },
}));
const mockCreateUser = mock(async (..._args: unknown[]): Promise<ActionResult> => ({
  ok: true,
  data: { password: CREATE_PASSWORD_FIXTURE },
}));
const mockToggleStatus = mock(async (..._args: unknown[]): Promise<ActionResult> => ({ ok: true }));
const mockDeleteUser = mock(async (..._args: unknown[]): Promise<ActionResult> => ({ ok: true }));
const mockImpersonate = mock(async (..._args: unknown[]): Promise<{ ok: boolean; message?: string }> => ({ ok: true }));

mock.module("@/actions/users", () => ({
  adminUpdateUserName: mockUpdateName,
  adminUpdateUserRole: mockUpdateRole,
  adminResetPassword: mockResetPassword,
  adminCreateUser: mockCreateUser,
  adminToggleUserStatus: mockToggleStatus,
  adminDeleteUser: mockDeleteUser,
}));

mock.module("@/lib/auth/admin-impersonation", () => ({
  impersonateUserAsAdmin: mockImpersonate,
}));

const mockWriteText = mock(async (_text: string) => {});
Object.defineProperty(navigator, "clipboard", {
  value: { writeText: mockWriteText },
  configurable: true,
});

// 测试需在静态 import 前安装模块桩，故动态 import（Bun mock.module 语义要求）
const { useUserRowActions } = await import("./use-user-actions");

// ---------------------------------------------------------------------------
// 夹具与渲染辅助
// ---------------------------------------------------------------------------
const DICT = {
  nameRequired: "请输入姓名",
  msgUserUpdated: "用户已更新",
  msgUpdateFailed: "更新失败",
  msgPasswordReset: "密码已重置",
  msgResetFailed: "重置失败",
  copied: "已复制",
  copyFailed: "复制失败",
  msgUserCreated: "用户已创建",
  msgCreateFailed: "创建失败",
  msgDisabled: "已禁用",
  msgEnabled: "已启用",
  msgOpFailed: "操作失败",
  msgUserDeleted: "用户已删除",
  impersonateEntering: "正在进入…",
  msgImpersonateFailed: "身份切换失败",
} as unknown as UsersDictionary;

function makeUser(overrides: Partial<UserItem> = {}): UserItem {
  return {
    id: "u-1",
    name: "Alice",
    email: "alice@example.com",
    phoneNumber: null,
    phoneNumberVerified: false,
    role: "normal-user",
    banned: false,
    createdAt: "2026-01-02T03:04:05.000Z",
    lastLoginMethod: "email",
    mustChangePassword: false,
    ...overrides,
  };
}

const ROLE_OPTIONS: RoleOption[] = [
  { name: "normal-user", enabled: true },
  { name: "admin", enabled: true },
  { name: "auditor", enabled: false },
];

type ActionsRouter = { push: (url: string) => void; replace: (url: string) => void; refresh: () => void };

function renderActions() {
  const load = mock(async () => {});
  const router: ActionsRouter = {
    push: mock((..._args: unknown[]) => {}),
    replace: mock((..._args: unknown[]) => {}),
    refresh: mock((..._args: unknown[]) => {}),
  };
  let latest!: ReturnType<typeof useUserRowActions>;

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);

  function Probe() {
    latest = useUserRowActions({
      load,
      router,
      locale: "zh-CN",
      roleOptions: ROLE_OPTIONS,
      content: DICT,
    });
    return null;
  }

  act(() => root.render(React.createElement(Probe)));

  return {
    get result() {
      return latest;
    },
    load,
    router,
    unmount() {
      act(() => root.unmount());
      document.body.removeChild(container);
    },
  };
}

/** 打开编辑弹窗（模拟 openEdit 的初值来源） */
function openEdit(hook: ReturnType<typeof renderActions>, user: UserItem = makeUser()) {
  const role = user.role === "admin" || user.role === "auditor" ? user.role : "normal-user";
  act(() =>
    hook.result.patchEditModal({
      open: true,
      userId: user.id,
      name: user.name,
      role,
      originalName: user.name,
      originalRole: role,
    }),
  );
}

beforeEach(() => {
  mockUpdateName.mockReset();
  mockUpdateName.mockResolvedValue({ ok: true });
  mockUpdateRole.mockReset();
  mockUpdateRole.mockResolvedValue({ ok: true });
  mockResetPassword.mockReset();
  mockResetPassword.mockResolvedValue({ ok: true, data: { password: RESET_PASSWORD_FIXTURE } });
  mockCreateUser.mockReset();
  mockCreateUser.mockResolvedValue({ ok: true, data: { password: CREATE_PASSWORD_FIXTURE } });
  mockToggleStatus.mockReset();
  mockToggleStatus.mockResolvedValue({ ok: true });
  mockDeleteUser.mockReset();
  mockDeleteUser.mockResolvedValue({ ok: true });
  mockImpersonate.mockReset();
  mockImpersonate.mockResolvedValue({ ok: true });
  mockWriteText.mockReset();
  mockWriteText.mockResolvedValue(undefined);
  mockToastSuccess.mockClear();
  mockToastError.mockClear();
  mockGetLocalizedUrl.mockClear();
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("useUserRowActions 编辑用户", () => {
  it("openEdit 将目录外角色折叠为 normal-user，目录内自定义角色保留", () => {
    const hook = renderActions();

    act(() => hook.result.rowHandlers.openEdit(makeUser({ role: "ghost" })));
    expect(hook.result.editModal).toMatchObject({
      open: true,
      userId: "u-1",
      name: "Alice",
      role: "normal-user",
      originalRole: "normal-user",
      originalName: "Alice",
    });

    act(() => hook.result.rowHandlers.openEdit(makeUser({ role: "auditor" })));
    expect(hook.result.editModal.role).toBe("auditor");
    hook.unmount();
  });

  it("姓名为空白时提示必填且不调用任何写动作", async () => {
    const hook = renderActions();
    openEdit(hook);
    act(() => hook.result.patchEditModal({ name: "   " }));

    await act(async () => hook.result.handleSaveUser());

    expect(mockToastError).toHaveBeenCalledWith("请输入姓名");
    expect(mockUpdateName).not.toHaveBeenCalled();
    expect(mockUpdateRole).not.toHaveBeenCalled();
    expect(hook.result.editSaving).toBe(false);
    expect(hook.result.editModal.open).toBe(true);
    hook.unmount();
  });

  it("仅姓名变更：trim 后只提交姓名，成功后关闭弹窗并刷新", async () => {
    const hook = renderActions();
    openEdit(hook);
    act(() => hook.result.patchEditModal({ name: "  Alice Cooper  " }));

    await act(async () => hook.result.handleSaveUser());

    expect(mockUpdateName).toHaveBeenCalledWith({
      userId: "u-1",
      displayName: "Alice Cooper",
    });
    expect(mockUpdateRole).not.toHaveBeenCalled();
    expect(mockToastSuccess).toHaveBeenCalledWith("用户已更新");
    expect(hook.load).toHaveBeenCalledTimes(1);
    expect(hook.result.editModal).toMatchObject({ open: false, userId: "" });
    expect(hook.result.editSaving).toBe(false);
    hook.unmount();
  });

  it("仅角色变更：不提交姓名，只提交角色", async () => {
    const hook = renderActions();
    openEdit(hook);
    act(() => hook.result.patchEditModal({ role: "admin" }));

    await act(async () => hook.result.handleSaveUser());

    expect(mockUpdateName).not.toHaveBeenCalled();
    expect(mockUpdateRole).toHaveBeenCalledWith({ userId: "u-1", role: "admin" });
    expect(hook.load).toHaveBeenCalledTimes(1);
    hook.unmount();
  });

  it("姓名保存失败：展示服务端文案、保留弹窗且不刷新列表", async () => {
    mockUpdateName.mockResolvedValue({ ok: false, error: { message: "名称已被占用" } });
    const hook = renderActions();
    openEdit(hook);
    act(() => hook.result.patchEditModal({ name: "New Name" }));

    await act(async () => hook.result.handleSaveUser());

    expect(mockToastError).toHaveBeenCalledWith("名称已被占用");
    expect(mockUpdateRole).not.toHaveBeenCalled();
    expect(hook.load).not.toHaveBeenCalled();
    expect(hook.result.editModal.open).toBe(true);
    expect(hook.result.editSaving).toBe(false);
    hook.unmount();
  });
});

describe("useUserRowActions 新建用户", () => {
  it("trim 邮箱与姓名，成功后展示一次性密码并刷新列表", async () => {
    const hook = renderActions();
    act(() => hook.result.openCreateModal());
    act(() =>
      hook.result.patchCreateModal({
        email: "  new@example.com  ",
        name: "  New User  ",
        role: "admin",
      }),
    );

    await act(async () => hook.result.handleCreateUser());

    expect(mockCreateUser).toHaveBeenCalledWith({
      email: "new@example.com",
      name: "New User",
      role: "admin",
    });
    expect(hook.result.createModal.generatedPassword).toBe(CREATE_PASSWORD_FIXTURE);
    expect(hook.result.createModal.open).toBe(true);
    expect(hook.result.creating).toBe(false);
    expect(mockToastSuccess).toHaveBeenCalledWith("用户已创建");
    expect(hook.load).toHaveBeenCalledTimes(1);
    hook.unmount();
  });

  it("创建失败：展示服务端文案、不产生一次性密码、不刷新列表", async () => {
    mockCreateUser.mockResolvedValue({ ok: false, error: { message: "邮箱已存在" } });
    const hook = renderActions();
    act(() => hook.result.openCreateModal());
    act(() => hook.result.patchCreateModal({ email: "dup@example.com", name: "Dup", role: "normal-user" }));

    await act(async () => hook.result.handleCreateUser());

    expect(mockToastError).toHaveBeenCalledWith("邮箱已存在");
    expect(hook.result.createModal.generatedPassword).toBeNull();
    expect(hook.load).not.toHaveBeenCalled();
    expect(hook.result.creating).toBe(false);
    hook.unmount();
  });

  it("关闭新建弹窗回到空草稿", () => {
    const hook = renderActions();
    act(() => hook.result.openCreateModal());
    act(() => hook.result.patchCreateModal({ email: "a@b.c", name: "A" }));

    act(() => hook.result.closeCreateModal());

    expect(hook.result.createModal).toEqual({
      open: false,
      email: "",
      name: "",
      role: "normal-user",
      generatedPassword: null,
    });
    hook.unmount();
  });
});

describe("useUserRowActions 重置密码", () => {
  it("重置成功：弹窗保留并展示一次性密码", async () => {
    const hook = renderActions();
    act(() => hook.result.rowHandlers.openResetModal(makeUser({ id: "u-9", name: "Carol" })));

    await act(async () => hook.result.handleResetPassword());

    expect(mockResetPassword).toHaveBeenCalledWith({ userId: "u-9" });
    expect(hook.result.resetModal.generatedPassword).toBe(RESET_PASSWORD_FIXTURE);
    expect(hook.result.resetModal.open).toBe(true);
    expect(hook.result.resetLoading).toBe(false);
    expect(mockToastSuccess).toHaveBeenCalledWith("密码已重置");
    hook.unmount();
  });

  it("重置失败：不产生一次性密码并展示服务端文案", async () => {
    mockResetPassword.mockResolvedValue({ ok: false, error: { message: "用户不存在" } });
    const hook = renderActions();
    act(() => hook.result.rowHandlers.openResetModal(makeUser()));

    await act(async () => hook.result.handleResetPassword());

    expect(mockToastError).toHaveBeenCalledWith("用户不存在");
    expect(hook.result.resetModal.generatedPassword).toBeNull();
    expect(hook.result.resetLoading).toBe(false);
    hook.unmount();
  });

  it("复制一次性密码：无密码时不写剪贴板，有密码时复制并提示", async () => {
    const hook = renderActions();

    await act(async () => hook.result.handleCopyPassword());
    expect(mockWriteText).not.toHaveBeenCalled();

    act(() => hook.result.rowHandlers.openResetModal(makeUser()));
    await act(async () => hook.result.handleResetPassword());
    await act(async () => hook.result.handleCopyPassword());

    expect(mockWriteText).toHaveBeenCalledWith(RESET_PASSWORD_FIXTURE);
    expect(mockToastSuccess).toHaveBeenCalledWith("已复制");
    hook.unmount();
  });

  it("剪贴板写入失败时提示复制失败", async () => {
    mockWriteText.mockRejectedValue(new Error("denied"));
    const hook = renderActions();
    act(() => hook.result.rowHandlers.openResetModal(makeUser()));
    await act(async () => hook.result.handleResetPassword());

    await act(async () => hook.result.handleCopyPassword());

    expect(mockToastError).toHaveBeenCalledWith("复制失败");
    hook.unmount();
  });

  it("关闭重置弹窗同时清空已展示的一次性密码", async () => {
    const hook = renderActions();
    act(() => hook.result.rowHandlers.openResetModal(makeUser()));
    await act(async () => hook.result.handleResetPassword());

    act(() => hook.result.closeResetModal());

    expect(hook.result.resetModal.open).toBe(false);
    expect(hook.result.resetModal.generatedPassword).toBeNull();
    hook.unmount();
  });
});

describe("useUserRowActions 封禁 / 启用", () => {
  it("无目标时封禁为 no-op", async () => {
    const hook = renderActions();

    await act(async () => hook.result.handleBanUser({ banReason: "spam" }));

    expect(mockToggleStatus).not.toHaveBeenCalled();
    expect(hook.result.toggling).toBe(false);
    hook.unmount();
  });

  it("永久封禁不传 banExpiresIn；限时封禁传秒数", async () => {
    const hook = renderActions();
    act(() => hook.result.rowHandlers.openToggle(makeUser()));

    await act(async () => hook.result.handleBanUser({ banReason: "spam" }));

    expect(mockToggleStatus).toHaveBeenLastCalledWith({
      userId: "u-1",
      disabled: true,
      banReason: "spam",
    });
    expect(Object.hasOwn(mockToggleStatus.mock.calls.at(-1)?.[0] as object, "banExpiresIn")).toBe(false);

    act(() => hook.result.rowHandlers.openToggle(makeUser()));
    await act(async () => hook.result.handleBanUser({ banReason: "abuse", banExpiresIn: 3600 }));

    expect(mockToggleStatus).toHaveBeenLastCalledWith({
      userId: "u-1",
      disabled: true,
      banReason: "abuse",
      banExpiresIn: 3600,
    });
    hook.unmount();
  });

  it("封禁成功：关闭确认弹窗并刷新列表", async () => {
    const hook = renderActions();
    act(() => hook.result.rowHandlers.openToggle(makeUser()));

    await act(async () => hook.result.handleBanUser({ banReason: "spam" }));

    expect(mockToastSuccess).toHaveBeenCalledWith("已禁用");
    expect(hook.result.toggleTarget).toBeNull();
    expect(hook.load).toHaveBeenCalledTimes(1);
    expect(hook.result.toggling).toBe(false);
    hook.unmount();
  });

  it("封禁失败：保留目标并回退操作失败文案", async () => {
    mockToggleStatus.mockResolvedValue({ ok: false, error: null });
    const hook = renderActions();
    act(() => hook.result.rowHandlers.openToggle(makeUser()));

    await act(async () => hook.result.handleBanUser({ banReason: "spam" }));

    expect(mockToastError).toHaveBeenCalledWith("操作失败");
    expect(hook.result.toggleTarget?.id).toBe("u-1");
    expect(hook.load).not.toHaveBeenCalled();
    hook.unmount();
  });

  it("启用用户提交 disabled=false，成功后关闭并刷新", async () => {
    const hook = renderActions();
    act(() => hook.result.rowHandlers.openToggle(makeUser({ id: "u-2" })));

    await act(async () => hook.result.handleEnableUser());

    expect(mockToggleStatus).toHaveBeenCalledWith({ userId: "u-2", disabled: false });
    expect(mockToastSuccess).toHaveBeenCalledWith("已启用");
    expect(hook.result.toggleTarget).toBeNull();
    expect(hook.load).toHaveBeenCalledTimes(1);
    hook.unmount();
  });
});

describe("useUserRowActions 删除 / 伪装登录 / 详情", () => {
  it("删除用户：按目标 id 调用，成功后关闭确认框并刷新", async () => {
    const hook = renderActions();
    act(() => hook.result.rowHandlers.openDelete(makeUser({ id: "u-3" })));

    await act(async () => hook.result.handleDeleteUser());

    expect(mockDeleteUser).toHaveBeenCalledWith("u-3");
    expect(mockToastSuccess).toHaveBeenCalledWith("用户已删除");
    expect(hook.result.deleteTarget).toBeNull();
    expect(hook.load).toHaveBeenCalledTimes(1);
    expect(hook.result.deleting).toBe(false);
    hook.unmount();
  });

  it("删除失败：保留目标且不刷新列表", async () => {
    mockDeleteUser.mockResolvedValue({ ok: false, error: { message: "该用户受保护" } });
    const hook = renderActions();
    act(() => hook.result.rowHandlers.openDelete(makeUser()));

    await act(async () => hook.result.handleDeleteUser());

    expect(mockToastError).toHaveBeenCalledWith("该用户受保护");
    expect(hook.result.deleteTarget?.id).toBe("u-1");
    expect(hook.load).not.toHaveBeenCalled();
    hook.unmount();
  });

  it("伪装登录成功：跳转本地化控制台并刷新路由", async () => {
    const hook = renderActions();
    act(() => hook.result.rowHandlers.openImpersonate(makeUser({ id: "u-4" })));

    await act(async () => hook.result.handleImpersonate());

    expect(mockImpersonate).toHaveBeenCalledWith("u-4");
    expect(mockGetLocalizedUrl).toHaveBeenCalledWith("/dashboard", "zh-CN");
    expect(hook.router.replace).toHaveBeenCalledWith("/zh-CN/dashboard");
    expect(hook.router.refresh).toHaveBeenCalledTimes(1);
    expect(mockToastSuccess).toHaveBeenCalledWith("正在进入…");
    expect(hook.result.impersonating).toBe(false);
    hook.unmount();
  });

  it("伪装登录失败：展示入口返回的 message，不跳转且保留目标", async () => {
    mockImpersonate.mockResolvedValue({ ok: false, message: "禁止伪装管理员" });
    const hook = renderActions();
    act(() => hook.result.rowHandlers.openImpersonate(makeUser()));

    await act(async () => hook.result.handleImpersonate());

    expect(mockToastError).toHaveBeenCalledWith("禁止伪装管理员");
    expect(hook.router.replace).not.toHaveBeenCalled();
    expect(hook.router.refresh).not.toHaveBeenCalled();
    expect(hook.result.impersonateTarget?.id).toBe("u-1");
    hook.unmount();
  });

  it("详情跳转使用本地化用户路径", () => {
    const hook = renderActions();

    act(() => hook.result.rowHandlers.openDetail("u-5"));

    expect(hook.router.push).toHaveBeenCalledWith("/zh-CN/admin/users/u-5");
    hook.unmount();
  });
});
