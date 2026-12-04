/**
 * 通知域处理器单测（P3-04 / APP API-36、API-37）。
 *
 * 台账全部替身：只用例锁契约行为——视角门禁、游标非法 422、组合校验、
 * 越权 403、游标翻页、未读计数与频控。
 */
import "@orpc/openapi/extensions/route";
import { call, os } from "@orpc/server";

import { beforeEach, describe, expect, it, mock } from "bun:test";

import type { AppNotification } from "@/db/schema/app-notifications";

/** 台账替身 */
const dal = {
  list: mock(async (): Promise<AppNotification[]> => []),
  unread: mock(async (): Promise<number> => 0),
  visible: mock(async (): Promise<number> => 0),
  mark: mock(async (): Promise<number> => 0),
};

mock.module("@/data/app-notifications", () => ({
  listAppNotifications: dal.list,
  countUnreadNotifications: dal.unread,
  countVisibleNotifications: dal.visible,
  markNotificationsRead: dal.mark,
}));

/** 设备台账替身（主控判定） */
const devices = { role: "master" as string, status: "active" as string };

mock.module("@/data/devices", () => ({
  readDevice: async (deviceId: string) =>
    deviceId === "" ? null : { deviceId, role: devices.role, status: devices.status },
}));

/** 双通道中间件替身（透传，不解析令牌） */
mock.module("@/extensions/internal/devices/middleware", () => ({
  deviceOrAccountAuthMiddleware: os
    .$context()
    .middleware(async ({ context, next }) =>
      next({ context: { ...context, device: context.device, app: context.app } }),
    ),
}));

const { notificationProcedures, resetNotificationRateLimits } = await import("./procedures");
const { NOTIFICATION_PAGE_SIZE, NOTIFICATION_READ_IDS_MAX } = await import("@/lib/contract/app-notifications");
const { NOTIFICATION_ERROR_CODES } = await import("./contracts");

/** 设备通道上下文 */
function deviceContext(accountId: string | null = "acc_01") {
  return {
    headers: new Headers(),
    resHeaders: new Headers(),
    ip: "10.0.0.1",
    requestId: "req_ntf",
    user: null,
    authType: "device" as const,
    device: { deviceId: "dev_01", accountId },
    app: null,
  };
}

/** 账号通道上下文（`deviceId` 可空） */
function accountContext(deviceId: string | null) {
  return {
    ...deviceContext(),
    authType: "app" as const,
    device: null,
    app: { userId: "acc_01", deviceId },
  };
}

/** 通知行 */
function row(overrides: Partial<AppNotification> = {}): AppNotification {
  return {
    id: "ntf_01",
    accountId: "acc_01",
    deviceId: null,
    kind: "policy",
    titleKey: "notification.policy.updated.title",
    bodyKey: "notification.policy.updated.body",
    deepLink: "app://policies/pp_01",
    read: false,
    readAt: null,
    source: "cloud",
    severity: "info",
    relatedEntityId: "pp_01",
    createdAt: new Date("2026-11-21T01:00:00.000Z"),
    expiresAt: new Date("2026-12-21T01:00:00.000Z"),
    ...overrides,
  };
}

/** 满页夹具（`PAGE_SIZE+1` 行，`createdAt` 递增） */
function fullPage(): AppNotification[] {
  return Array.from({ length: NOTIFICATION_PAGE_SIZE + 1 }, (_, index) =>
    row({
      id: `ntf_${String(index).padStart(2, "0")}`,
      createdAt: new Date(Date.UTC(2026, 10, 21, 1, 0, index)),
    }),
  );
}

/** 取错误码 */
async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return (error as { code?: string }).code ?? "unknown";
  }
  throw new Error("预期抛错但成功返回");
}

/** 取错误数据 */
async function dataOf(promise: Promise<unknown>): Promise<Record<string, unknown>> {
  try {
    await promise;
  } catch (error) {
    return ((error as { data?: Record<string, unknown> }).data ?? {}) as Record<string, unknown>;
  }
  throw new Error("预期抛错但成功返回");
}

beforeEach(() => {
  resetNotificationRateLimits();
  devices.role = "master";
  devices.status = "active";
  dal.list.mockReset();
  dal.list.mockImplementation(async () => []);
  dal.unread.mockReset();
  dal.unread.mockImplementation(async () => 0);
  dal.visible.mockReset();
  dal.visible.mockImplementation(async () => 0);
  dal.mark.mockReset();
  dal.mark.mockImplementation(async () => 0);
});

describe("API-36 通知列表", () => {
  it("设备通道缺省 self：回项、未读数与空游标", async () => {
    dal.list.mockImplementation(async () => [row()]);
    dal.unread.mockImplementation(async () => 1);

    const result = await call(notificationProcedures.listNotifications, {}, { context: deviceContext() });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.notificationId).toBe("ntf_01");
    expect(result.items[0]?.title).toBe("notification.policy.updated.title");
    expect(result.items[0]?.deepLink).toBe("app://policies/pp_01");
    expect(result.unreadCount).toBe(1);
    expect(result.nextCursor).toBeNull();

    const calls = dal.list.mock.calls as unknown as Array<[{ scope: string; limit: number }]>;
    expect(calls[0]?.[0].scope).toBe("self");
    expect(calls[0]?.[0].limit).toBe(NOTIFICATION_PAGE_SIZE + 1);
  });

  it("满页时回可复用游标，且游标能被自己解码", async () => {
    dal.list.mockImplementation(async () => fullPage());

    const first = await call(notificationProcedures.listNotifications, {}, { context: deviceContext() });
    expect(first.items).toHaveLength(NOTIFICATION_PAGE_SIZE);
    expect(first.nextCursor).not.toBeNull();

    await call(
      notificationProcedures.listNotifications,
      { cursor: first.nextCursor ?? "" },
      { context: deviceContext() },
    );

    const calls = dal.list.mock.calls as unknown as Array<[{ cursor?: { notificationId: string } }]>;
    expect(calls[1]?.[0].cursor?.notificationId).toBe(`ntf_${NOTIFICATION_PAGE_SIZE - 1}`);
  });

  it("跨账号复用游标 → 422 EC-55（绑定 accountId）", async () => {
    dal.list.mockImplementation(async () => fullPage());
    const other = await call(notificationProcedures.listNotifications, {}, { context: deviceContext("acc_02") });
    expect(other.nextCursor).not.toBeNull();

    const error = await codeOf(
      call(
        notificationProcedures.listNotifications,
        { cursor: other.nextCursor ?? "" },
        { context: deviceContext("acc_01") },
      ),
    );
    expect(error).toBe("EC-55");
  });

  it("跨 scope 复用游标 → 422 EC-55（self 游标不能用于 group）", async () => {
    dal.list.mockImplementation(async () => fullPage());
    const selfPage = await call(notificationProcedures.listNotifications, {}, { context: deviceContext() });

    const error = await codeOf(
      call(
        notificationProcedures.listNotifications,
        { cursor: selfPage.nextCursor ?? "", scope: "group" },
        { context: deviceContext() },
      ),
    );
    expect(error).toBe("EC-55");
  });

  it("换 kind 复用游标 → 422 EC-55（绑定 kind）", async () => {
    dal.list.mockImplementation(async () => fullPage());
    const unfiltered = await call(notificationProcedures.listNotifications, {}, { context: deviceContext() });

    const error = await codeOf(
      call(
        notificationProcedures.listNotifications,
        { cursor: unfiltered.nextCursor ?? "", kind: "policy" },
        { context: deviceContext() },
      ),
    );
    expect(error).toBe("EC-55");
  });

  it("篡改游标密文 → 422 EC-55（GCM 认证失败，不像明文那样可改写）", async () => {
    dal.list.mockImplementation(async () => fullPage());
    const page = await call(notificationProcedures.listNotifications, {}, { context: deviceContext() });
    const token = page.nextCursor ?? "";
    const tampered = `${token.slice(0, 10)}${token[10] === "A" ? "B" : "A"}${token.slice(11)}`;

    const error = await codeOf(
      call(notificationProcedures.listNotifications, { cursor: tampered }, { context: deviceContext() }),
    );
    expect(error).toBe("EC-55");
  });

  it("旧明文 base64url JSON 游标 → 422 EC-55（明文格式不再接受）", async () => {
    const legacy = Buffer.from(JSON.stringify({ c: "2026-11-21T01:00:00.000Z", i: "ntf_01" }), "utf8").toString(
      "base64url",
    );

    const error = await codeOf(
      call(notificationProcedures.listNotifications, { cursor: legacy }, { context: deviceContext() }),
    );
    expect(error).toBe("EC-55");
    expect(dal.list.mock.calls).toHaveLength(0);
  });

  it("非法游标 → 422 EC-55 且字段为 cursor（不回退首屏）", async () => {
    const error = await codeOf(
      call(notificationProcedures.listNotifications, { cursor: "!!!not-base64!!!" }, { context: deviceContext() }),
    );
    expect(error).toBe("EC-55");
    const data = await dataOf(
      call(notificationProcedures.listNotifications, { cursor: "!!!" }, { context: deviceContext() }),
    );
    expect(data.field).toBe("cursor");
  });

  it("子设备请求 scope=group → 403 EC-29（不回空列表）", async () => {
    devices.role = "member";
    const error = await codeOf(
      call(notificationProcedures.listNotifications, { scope: "group" }, { context: deviceContext() }),
    );
    expect(error).toBe("EC-29");
    expect(dal.list.mock.calls).toHaveLength(0);
  });

  it("主控请求 scope=group → 放行并透传视角", async () => {
    await call(notificationProcedures.listNotifications, { scope: "group" }, { context: deviceContext() });
    const calls = dal.list.mock.calls as unknown as Array<[{ scope: string }]>;
    expect(calls[0]?.[0].scope).toBe("group");
  });

  it("匿名设备（无账号）回空列表与 0 未读，不查台账", async () => {
    const result = await call(
      notificationProcedures.listNotifications,
      { unreadOnly: true },
      { context: deviceContext(null) },
    );
    expect(result).toEqual({ items: [], nextCursor: null, unreadCount: 0 });
    expect(dal.list.mock.calls).toHaveLength(0);
  });

  it("账号通道未绑定设备视为主控", async () => {
    await call(notificationProcedures.listNotifications, { scope: "group" }, { context: accountContext(null) });
    const calls = dal.list.mock.calls as unknown as Array<[{ scope: string; deviceId: string | null }]>;
    expect(calls[0]?.[0].deviceId).toBeNull();
  });

  it("31 次/分钟 → 429 RATE_LIMITED", async () => {
    const context = deviceContext();
    for (let index = 0; index < 30; index += 1) {
      await call(notificationProcedures.listNotifications, {}, { context });
    }
    const error = await codeOf(call(notificationProcedures.listNotifications, {}, { context: deviceContext() }));
    expect(error).toBe("RATE_LIMITED");
  });

  it("成功响应写 RateLimit-*（读 30 次/分钟，剩余随请求递减）", async () => {
    const context = deviceContext();
    await call(notificationProcedures.listNotifications, {}, { context });

    expect(context.resHeaders.get("ratelimit-limit")).toBe("30");
    expect(context.resHeaders.get("ratelimit-remaining")).toBe("29");
    expect(Number(context.resHeaders.get("ratelimit-reset"))).toBeGreaterThan(0);
    expect(context.resHeaders.get("retry-after")).toBeNull();
  });

  it("第 31 次 → 429 且写 RateLimit-Remaining: 0 / Retry-After", async () => {
    const context = deviceContext();
    for (let index = 0; index < 30; index += 1) {
      await call(notificationProcedures.listNotifications, {}, { context });
    }
    const resHeaders = new Headers();
    const error = await codeOf(
      call(notificationProcedures.listNotifications, {}, { context: { ...context, resHeaders } }),
    );
    expect(error).toBe("RATE_LIMITED");
    expect(resHeaders.get("ratelimit-remaining")).toBe("0");
    expect(Number(resHeaders.get("retry-after"))).toBeGreaterThanOrEqual(1);
  });
});

describe("API-37 标记已读", () => {
  it("缺 read → 400 EC-54", async () => {
    const error = await codeOf(call(notificationProcedures.markRead, { all: true }, { context: deviceContext() }));
    expect(error).toBe("EC-54");
  });

  it("ids 与 all 同给 → 422 EC-55", async () => {
    const error = await codeOf(
      call(notificationProcedures.markRead, { ids: ["ntf_01"], all: true, read: true }, { context: deviceContext() }),
    );
    expect(error).toBe("EC-55");
  });

  it("ids 与 all 同缺 → 422 EC-55", async () => {
    const error = await codeOf(call(notificationProcedures.markRead, { read: true }, { context: deviceContext() }));
    expect(error).toBe("EC-55");
  });

  it("目标 id 越权 → 403 EC-29 且不改库", async () => {
    dal.visible.mockImplementation(async () => 0);
    const error = await codeOf(
      call(notificationProcedures.markRead, { ids: ["ntf_zz"], read: true }, { context: deviceContext() }),
    );
    expect(error).toBe("EC-29");
    expect(dal.mark.mock.calls).toHaveLength(0);
  });

  it("all=true 只动 self 并回真实变更数与未读数", async () => {
    dal.mark.mockImplementation(async () => 3);
    dal.unread.mockImplementation(async () => 0);

    const result = await call(notificationProcedures.markRead, { all: true, read: true }, { context: deviceContext() });

    expect(result).toEqual({ unreadCount: 0, updatedCount: 3, replayed: false });
    const calls = dal.mark.mock.calls as unknown as Array<[{ scope: string; all: boolean; read: boolean }]>;
    expect(calls[0]?.[0]).toMatchObject({ scope: "self", all: true, read: true });
  });

  it("主控按 id 标记时可见范围放开到 group", async () => {
    dal.visible.mockImplementation(async () => 1);
    await call(notificationProcedures.markRead, { ids: ["ntf_01"], read: true }, { context: deviceContext() });
    const calls = dal.visible.mock.calls as unknown as Array<[{ scope: string }]>;
    expect(calls[0]?.[0].scope).toBe("group");
  });

  it("ids 超 200 条 → 422 EC-55（reason=length）且不查库", async () => {
    const ids = Array.from({ length: NOTIFICATION_READ_IDS_MAX + 1 }, (_, index) => `ntf_${index}`);
    const promise = call(notificationProcedures.markRead, { ids, read: true }, { context: deviceContext() });
    expect(await codeOf(promise)).toBe("EC-55");
    expect((await dataOf(promise)).reason).toBe("length");
    expect(dal.visible.mock.calls).toHaveLength(0);
  });

  it("重复标记自然幂等：updatedCount=0 仍 200", async () => {
    dal.visible.mockImplementation(async () => 1);
    dal.mark.mockImplementation(async () => 0);
    const result = await call(
      notificationProcedures.markRead,
      { ids: ["ntf_01"], read: false },
      { context: deviceContext() },
    );
    expect(result.updatedCount).toBe(0);
  });
});

describe("鉴权与 ids 边界", () => {
  it("双通道皆空 → NOT_AUTHENTICATED", async () => {
    const context = { ...deviceContext(), device: null, app: null };

    expect(await codeOf(call(notificationProcedures.listNotifications, {}, { context }))).toBe(
      NOTIFICATION_ERROR_CODES.notAuthenticated,
    );
  });

  it("账号通道以 users.id 为归属（不读 THIRD_PARTY_ISSUER）", async () => {
    delete process.env.THIRD_PARTY_ISSUER;

    await call(notificationProcedures.listNotifications, { scope: "group" }, { context: accountContext(null) });

    const calls = dal.list.mock.calls as unknown as Array<[{ accountId: string | null }]>;
    expect(calls.at(-1)?.[0].accountId).toBe("acc_01");
  });

  it("ids 含空白项 → 参数非法（field=ids）", async () => {
    const data = await dataOf(
      call(notificationProcedures.markRead, { ids: ["ntf_01", " "], read: true }, { context: deviceContext() }),
    );

    expect(data).toMatchObject({ field: "ids" });
  });

  it("未绑定账号的设备按 id 标记：只校验可见性并返回零计数", async () => {
    dal.visible.mockImplementation(async () => 1);
    const result = await call(
      notificationProcedures.markRead,
      { ids: ["ntf_01"], read: true },
      { context: deviceContext(null) },
    );

    expect(result).toEqual({ unreadCount: 0, updatedCount: 0, replayed: false });
    expect(dal.visible).toHaveBeenCalled();
  });
});
