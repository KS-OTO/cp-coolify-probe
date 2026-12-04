/**
 * 插件模型审计（A-20）单测：
 * - 官方 `organizationHooks` → recordAuditEvent 行（action/resource/
 *   targetId/summary/actor 归属 + source=plugin-hook/requestId）
 * - 组织创建同时记组织 + owner 成员；接受邀请同时记邀请 + 成员
 * - 写入失败 → observeAuditWriteFailure 计数（不抛）
 *
 * @remarks 插件写库不经过 internalAdapter，`databaseHooks` 对这四个模型不触发；
 * 覆盖路径改为官方 `organizationHooks`（apikey 无等价钩子，见模块头注释）。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const mockRecordAuditEvent = mock(async () => {});
const mockObserve = mock(() => {});
mock.module("@/data/audit-logs", () => ({
  recordAuditEvent: mockRecordAuditEvent,
  observeAuditWriteFailure: mockObserve,
}));

const { buildOrganizationAuditHooks, recordPluginAudit } = await import("./plugin-model-audit");

beforeEach(() => {
  mockRecordAuditEvent.mockClear();
  mockObserve.mockClear();
  mockRecordAuditEvent.mockResolvedValue(undefined);
});

describe("buildOrganizationAuditHooks", () => {
  it("afterCreateInvitation：操作者归属 + 低敏摘要（无 request → ip undefined）", async () => {
    const hooks = buildOrganizationAuditHooks();
    await hooks.afterCreateInvitation({
      invitation: { id: "inv-1", email: "e@x.test", status: "pending" },
      organization: { id: "o-1" },
      user: { id: "admin-1", name: "Alice" },
    });
    const payload = mockRecordAuditEvent.mock.calls[0]?.[0] as {
      action: string;
      resource: string;
      targetId: string;
      summary: string;
      ip: string | undefined;
      userId: string;
      userName: string;
      requestId: string;
      source: string;
    };
    expect(payload).toMatchObject({
      action: "invitation.create",
      resource: "invitation",
      targetId: "inv-1",
      summary: "邀请 e@x.test（pending）",
      ip: undefined,
      userId: "admin-1",
      userName: "Alice",
      source: "plugin-hook",
    });
    expect(payload.requestId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
  });

  it("afterCreateOrganization 同时记组织与 owner 成员", async () => {
    const hooks = buildOrganizationAuditHooks();
    await hooks.afterCreateOrganization({
      organization: { id: "o-2", name: "Acme" },
      member: { id: "m-1", userId: "u-1", organizationId: "o-2", role: "owner" },
      user: { id: "u-1", name: "Owner" },
    });
    const operations = (mockRecordAuditEvent.mock.calls as unknown as Array<[{ action: string }]>).map(
      ([arg]) => arg.action,
    );
    expect(operations).toEqual(["organization.create", "member.create"]);
  });

  it("afterUpdateMemberRole / afterRemoveMember 使用行内 actor 回退", async () => {
    const hooks = buildOrganizationAuditHooks();
    await hooks.afterUpdateMemberRole({
      member: { id: "m-2", userId: "u-7", organizationId: "o-1", role: "admin" },
    });
    expect(mockRecordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "u-7",
        action: "member.update",
        summary: expect.stringContaining("u-7"),
      }),
    );
    await hooks.afterRemoveMember({
      member: { id: "m-3", userId: "u-8", organizationId: "o-1", role: "member" },
    });
    expect(mockRecordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "member.delete", targetId: "m-3" }),
    );
  });

  it("afterAddMember / afterCancelInvitation 记录成员与邀请操作", async () => {
    const hooks = buildOrganizationAuditHooks();
    await hooks.afterAddMember({
      member: { id: "m-5", userId: "u-10", organizationId: "o-1", role: "member" },
    });
    await hooks.afterCancelInvitation({
      invitation: { id: "inv-3", email: "c@x.test", status: "canceled" },
      organization: { id: "o-1" },
    });
    const operations = (mockRecordAuditEvent.mock.calls as unknown as Array<[{ action: string }]>).map(
      ([arg]) => arg.action,
    );
    expect(operations).toContain("member.create");
    expect(operations).toContain("invitation.delete");
  });

  it("afterAcceptInvitation 记录邀请更新 + 成员创建", async () => {
    const hooks = buildOrganizationAuditHooks();
    await hooks.afterAcceptInvitation({
      invitation: { id: "inv-2", email: "a@x.test", status: "accepted" },
      member: { id: "m-4", userId: "u-9", organizationId: "o-1", role: "member" },
      organization: { id: "o-1" },
    });
    const operations = (mockRecordAuditEvent.mock.calls as unknown as Array<[{ action: string }]>).map(
      ([arg]) => arg.action,
    );
    expect(operations).toEqual(["invitation.update", "member.create"]);
  });

  it("写入失败 observe 计数不抛（fail-open）", async () => {
    mockRecordAuditEvent.mockRejectedValueOnce(new Error("db down"));
    const hooks = buildOrganizationAuditHooks();
    await expect(hooks.afterDeleteOrganization({ organization: { id: "o-9", name: "Acme" } })).resolves.toBeUndefined();
    expect(mockObserve).toHaveBeenCalledWith("operation-log:organization.delete", expect.any(Error));
  });
});

describe("recordPluginAudit", () => {
  it("请求上下文存在时解析单值 XFF 与 request_id", async () => {
    await recordPluginAudit(
      "member",
      "delete",
      { id: "m-9", userId: "u-1", organizationId: "o-1", role: "member" },
      {
        request: {
          headers: new Headers({
            "x-forwarded-for": "203.0.113.5",
            "x-request-id": "3f2a4c1e-9b8d-4e7f-a6c5-0d1e2f3a4b5c",
          }),
        },
        context: { session: { user: { id: "admin-1", name: "Alice", role: "admin" } } },
      },
    );
    expect(mockRecordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        ip: "203.0.113.5",
        userId: "admin-1",
        actorRole: "admin",
        requestId: "3f2a4c1e-9b8d-4e7f-a6c5-0d1e2f3a4b5c",
        source: "plugin-hook",
      }),
    );
  });
});
