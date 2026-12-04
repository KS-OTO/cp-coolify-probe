import { APIError } from "better-auth/api";

/**
 * 组织会话清理钩子单测。
 *
 * - `afterRemoveMember`：管理员移除成员 → 按组织+用户清 active org；
 *   缺字段跳过；DAL 失败 fail-open（console.error，不抛出）。
 * - `/organization/leave` 独立 after 钩子：成功退出清理；失败响应（APIError）跳过；
 *   matcher 只命中退出端点。
 *
 * @remarks 动态导入被测模块：`mock.module` 必须先于模块求值注册（测试边界例外）。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

const mockClear = mock(async () => 1);
const mockRevokeMemberKeys = mock(async () => 1);
const mockRevokeOrgKeys = mock(async () => 1);
mock.module("./api-key-revoke", () => ({
  revokeApiKeysForMemberRemoval: mockRevokeMemberKeys,
  revokeApiKeysForOrganization: mockRevokeOrgKeys,
}));

mock.module("@/data/organizations", () => ({
  clearActiveOrganizationForMember: mockClear,
}));

const { buildOrganizationSessionHooks, buildOrganizationSessionPlugin, mergeOrganizationHooks } =
  await import("./organization-session-hooks");

/** after 钩子 handler 的最小调用形状（只声明被测路径读取的字段） */
type AfterHookHandler = (context: {
  path?: string;
  body?: unknown;
  headers?: Headers;
  context: { session?: { user?: { id?: string } } | null; returned?: unknown };
}) => Promise<unknown>;

function leaveHandler(): AfterHookHandler {
  const plugin = buildOrganizationSessionPlugin();
  const hook = plugin.hooks?.after?.[0];
  if (!hook) throw new Error("organization-session 插件缺少 after 钩子");
  return hook.handler as unknown as AfterHookHandler;
}

function leaveMatcher(): (context: { path?: string }) => boolean {
  const plugin = buildOrganizationSessionPlugin();
  const hook = plugin.hooks?.after?.[0];
  if (!hook) throw new Error("organization-session 插件缺少 after 钩子");
  return hook.matcher;
}

beforeEach(() => {
  mockClear.mockClear();
  mockClear.mockResolvedValue(1);
  mockRevokeMemberKeys.mockClear();
  mockRevokeMemberKeys.mockResolvedValue(1);
  mockRevokeOrgKeys.mockClear();
  mockRevokeOrgKeys.mockResolvedValue(1);
});

describe("mergeOrganizationHooks（审计 + 会话清理串联）", () => {
  it("保留审计其它键，且 afterRemoveMember 先审计后清理", async () => {
    const order: string[] = [];
    const auditRemove = mock(async () => {
      order.push("audit");
    });
    const auditCreate = mock(async () => {});
    const merged = mergeOrganizationHooks({
      afterCreateOrganization: auditCreate,
      afterRemoveMember: auditRemove,
    });

    expect(merged.afterCreateOrganization).toBe(auditCreate);
    mockClear.mockImplementationOnce(async () => {
      order.push("cleanup");
      return 1;
    });
    await merged.afterRemoveMember({
      organization: { id: "org-1" },
      member: { userId: "user-1" },
    });
    expect(auditRemove).toHaveBeenCalledWith({
      organization: { id: "org-1" },
      member: { userId: "user-1" },
    });
    expect(mockClear).toHaveBeenCalledWith("org-1", "user-1");
    expect(order).toEqual(["audit", "cleanup"]);
  });

  it("审计钩子缺失时仍执行会话清理", async () => {
    const merged = mergeOrganizationHooks({});
    await merged.afterRemoveMember({
      organization: { id: "org-2" },
      member: { userId: "user-2" },
    });
    expect(mockClear).toHaveBeenCalledWith("org-2", "user-2");
  });
});

describe("buildOrganizationSessionHooks（afterRemoveMember）", () => {
  it("按组织 + 被移除用户清理会话", async () => {
    const hooks = buildOrganizationSessionHooks();
    await hooks.afterRemoveMember({
      organization: { id: "org-1" },
      member: { userId: "user-1" },
    });
    expect(mockClear).toHaveBeenCalledTimes(1);
    expect(mockClear).toHaveBeenCalledWith("org-1", "user-1");
    expect(mockRevokeMemberKeys).toHaveBeenCalledWith("org-1", "user-1");
  });

  it("缺少组织或成员用户时跳过（不误清全组织）", async () => {
    const hooks = buildOrganizationSessionHooks();
    await hooks.afterRemoveMember({ organization: { id: "org-1" } });
    await hooks.afterRemoveMember({ member: { userId: "user-1" } });
    await hooks.afterRemoveMember({ organization: null, member: null });
    expect(mockClear).not.toHaveBeenCalled();
  });

  it("organization 删除 → 级联吊销组织 Key", async () => {
    const hooks = buildOrganizationSessionHooks();
    await hooks.afterDeleteOrganization({ organization: { id: "org-9" } });
    expect(mockRevokeOrgKeys).toHaveBeenCalledWith("org-9");
  });

  it("成员组织 Key 吊销失败仅观测，不阻断", async () => {
    const originalError = console.error;
    const errorSpy = mock(() => {});
    console.error = errorSpy as never;
    try {
      mockRevokeMemberKeys.mockRejectedValueOnce(new Error("revoke down"));
      const hooks = buildOrganizationSessionHooks();
      await expect(
        hooks.afterRemoveMember({ organization: { id: "org-1" }, member: { userId: "user-1" } }),
      ).resolves.toBeUndefined();
      expect(errorSpy).toHaveBeenCalledTimes(1);
    } finally {
      console.error = originalError;
    }
  });

  it("组织删除 Key 吊销失败仅观测", async () => {
    const originalError = console.error;
    const errorSpy = mock(() => {});
    console.error = errorSpy as never;
    try {
      mockRevokeOrgKeys.mockRejectedValueOnce(new Error("revoke down"));
      const hooks = buildOrganizationSessionHooks();
      await expect(hooks.afterDeleteOrganization({ organization: { id: "org-1" } })).resolves.toBeUndefined();
      expect(errorSpy).toHaveBeenCalledTimes(1);
    } finally {
      console.error = originalError;
    }
  });

  it("DAL 失败仅观测（fail-open），钩子不抛出", async () => {
    const originalError = console.error;
    const errorSpy = mock(() => {});
    console.error = errorSpy as never;
    try {
      mockClear.mockRejectedValueOnce(new Error("db down"));
      const hooks = buildOrganizationSessionHooks();
      await expect(
        hooks.afterRemoveMember({
          organization: { id: "org-1" },
          member: { userId: "user-1" },
        }),
      ).resolves.toBeUndefined();
      // 会话清理失败 + 组织 Key 吊销失败各一条观测，均不抛出
      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(String(errorSpy.mock.calls[0]?.[0])).toContain("[organization-session]");
    } finally {
      console.error = originalError;
    }
  });
});

describe("mergeOrganizationHooks（afterDeleteOrganization 串联）", () => {
  it("先审计后吊销组织 Key", async () => {
    const audit = mock(async () => undefined);
    const merged = mergeOrganizationHooks({ afterDeleteOrganization: audit });
    await merged.afterDeleteOrganization({ organization: { id: "org-3" } });
    expect(audit).toHaveBeenCalledWith({ organization: { id: "org-3" } });
    expect(mockRevokeOrgKeys).toHaveBeenCalledWith("org-3");
  });
});

describe("buildOrganizationSessionPlugin（/organization/leave）", () => {
  it("matcher 只命中自行退出端点", () => {
    const matcher = leaveMatcher();
    expect(matcher({ path: "/organization/leave" })).toBe(true);
    expect(matcher({ path: "/organization/remove-member" })).toBe(false);
    expect(matcher({})).toBe(false);
  });

  it("成功退出：按请求体组织 + 当前会话用户清理全部会话", async () => {
    await leaveHandler()({
      path: "/organization/leave",
      body: { organizationId: "org-9" },
      headers: new Headers(),
      context: { session: { user: { id: "user-9" } }, returned: { id: "member-9" } },
    });
    expect(mockClear).toHaveBeenCalledWith("org-9", "user-9");
  });

  it("失败响应（APIError）不清理：成员关系未变", async () => {
    await leaveHandler()({
      path: "/organization/leave",
      body: { organizationId: "org-9" },
      headers: new Headers(),
      context: {
        session: { user: { id: "user-9" } },
        returned: new APIError("BAD_REQUEST", {
          message: "You cannot leave the organization as the only owner",
        }),
      },
    });
    expect(mockClear).not.toHaveBeenCalled();
  });

  it("缺少 organizationId / 会话用户时跳过", async () => {
    const handler = leaveHandler();
    await handler({
      path: "/organization/leave",
      body: {},
      context: { session: { user: { id: "user-9" } }, returned: {} },
    });
    await handler({
      path: "/organization/leave",
      body: { organizationId: "org-9" },
      context: { session: null, returned: {} },
    });
    expect(mockClear).not.toHaveBeenCalled();
  });
});
