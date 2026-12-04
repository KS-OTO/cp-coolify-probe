/**
 * 通知域处理器（P3-04：API-36 列表 / API-37 标记已读）。
 *
 * 裁决顺序固定：通道 → 主体（`master`）→ 参数（视角/游标/组合）→ 频控 → 读写。
 * `scope=group` 只对主控开放：子设备请求回 403 `EC-29`，不回空列表伪装成功。
 *
 * @remarks
 * 匿名设备（已注册未 claim）没有账号，通知是账号级产物 → 回空列表与 0 未读，
 * 而不是 403：端侧首页铃铛在登录前也要能渲染。
 */
import { ORPCError, implement } from "@orpc/server";

import {
  countUnreadNotifications,
  countVisibleNotifications,
  listAppNotifications,
  markNotificationsRead,
  type NotificationCursor,
} from "@/data/app-notifications";
import { readDevice } from "@/data/devices";
import { asEnum } from "@/db/rows";
import {
  NOTIFICATION_KINDS,
  NOTIFICATION_PAGE_SIZE,
  NOTIFICATION_READ_IDS_MAX,
  NOTIFICATION_READ_LIMIT_MAX,
  NOTIFICATION_RATE_WINDOW_MS,
  NOTIFICATION_SEVERITIES,
  NOTIFICATION_SOURCES,
  NOTIFICATION_WRITE_LIMIT_MAX,
  isNotificationKind,
  isNotificationScope,
  type NotificationKind,
  type NotificationScope,
} from "@/lib/contract/app-notifications";
import { CursorError } from "@/lib/contract/cursor";
import {
  createSlidingWindowLimiter,
  RateLimitExceeded,
  writeRateLimitHeaders,
} from "@/lib/contract/rate-limit";
import {
  decodeCursor as decodeOpaqueCursor,
  encodeCursor as encodeOpaqueCursor,
} from "@/lib/cursor";
import type { Context } from "@/server/context";

import { deviceOrAccountAuthMiddleware, type EitherAuthOutContext } from "../devices/middleware";
import { NOTIFICATION_ERROR_CODES, notificationErrors, notificationsContract } from "./contracts";

/** 读频控（30 次/分钟/主体） */
const READ_LIMIT = createSlidingWindowLimiter({
  limit: NOTIFICATION_READ_LIMIT_MAX,
  windowMs: NOTIFICATION_RATE_WINDOW_MS,
});

/** 写频控（30 次/分钟/主体） */
const WRITE_LIMIT = createSlidingWindowLimiter({
  limit: NOTIFICATION_WRITE_LIMIT_MAX,
  windowMs: NOTIFICATION_RATE_WINDOW_MS,
});

/** 频控桶类型 */
type NotificationLimiter = typeof READ_LIMIT;

/** 清空频控桶（仅测试） */
export function resetNotificationRateLimits(): void {
  READ_LIMIT.reset();
  WRITE_LIMIT.reset();
}

const impl = implement(notificationsContract)
  .$context<Context>()
  .use(deviceOrAccountAuthMiddleware);

/** 调用方视角 */
interface NotificationCaller {
  /** 账号标识（匿名设备为空） */
  accountId: string | null;
  /** 设备标识（账号令牌未绑定设备时为空） */
  deviceId: string | null;
  /** 是否主控 */
  master: boolean;
  /** 频控主体键（`dev:`/`acc:` 前缀区分通道） */
  subject: string;
}

/**
 * 401 `EC-03`。
 *
 * @param message - 对外文案
 * @returns oRPC 错误
 */
function notAuthenticated(message: string): ORPCError<string, object> {
  return new ORPCError(NOTIFICATION_ERROR_CODES.notAuthenticated, { message, data: {} });
}

/**
 * 403 `EC-29`。
 *
 * @param message - 对外文案
 * @returns oRPC 错误
 */
function forbidden(message: string): ORPCError<string, object> {
  return new ORPCError(NOTIFICATION_ERROR_CODES.forbidden, { message, data: {} });
}

/**
 * 422 `EC-55`（`data.field` 供端侧定位）。
 *
 * @param field - 字段名
 * @param reason - 原因
 * @returns oRPC 错误
 */
function invalidField(field: string, reason: string): ORPCError<string, object> {
  return new ORPCError(NOTIFICATION_ERROR_CODES.paramInvalid, {
    message: "参数非法",
    data: { field, reason },
  });
}

/**
 * 400 `EC-54`（缺少不得补默认的字段）。
 *
 * @param field - 字段名
 * @returns oRPC 错误
 */
function missingField(field: string): ORPCError<string, object> {
  return new ORPCError(NOTIFICATION_ERROR_CODES.malformed, {
    message: notificationErrors[NOTIFICATION_ERROR_CODES.malformed].message,
    data: { field },
  });
}

/**
 * 解析调用方（双通道）。
 *
 * @param context - oRPC 上下文
 * @returns 调用方视角
 */
async function resolveNotificationCaller(
  context: Context & Partial<EitherAuthOutContext>,
): Promise<NotificationCaller> {
  const device = context.device ?? null;
  if (device !== null) {
    return {
      accountId: device.accountId,
      deviceId: device.deviceId,
      master: await isActiveMaster(device.deviceId),
      subject: `dev:${device.deviceId}`,
    };
  }
  const app = context.app ?? null;
  if (app === null) throw notAuthenticated("未携带任何有效凭证");
  return resolveAccountChannel(app);
}

/**
 * 设备是否处于活跃主控态（降权/停用即时失效）。
 *
 * @param deviceId - 设备标识
 * @returns 主控返回 true
 */
async function isActiveMaster(deviceId: string): Promise<boolean> {
  const row = await readDevice(deviceId);
  return row?.role === "master" && row.status === "active";
}

/**
 * 账号通道视角（未绑定设备视为主控）。
 *
 * @param app - 账号令牌主体
 * @returns 调用方视角
 */
async function resolveAccountChannel(
  app: NonNullable<(Context & Partial<EitherAuthOutContext>)["app"]>,
): Promise<NotificationCaller> {
  const accountId = app.userId;
  const master = app.deviceId === null ? true : await isActiveMaster(app.deviceId);
  return { accountId, deviceId: app.deviceId, master, subject: `acc:${accountId}` };
}

/**
 * 取一次频控额度，并把 `RateLimit-*`（成功响应同样下发）写进响应头。
 *
 * @param limiter - 频控桶
 * @param subject - 主体键
 * @param resHeaders - 响应头
 * @param now - 当前时间（测试注入）
 * @throws {@link ORPCError} `RATE_LIMITED`（同时写 `Retry-After`）
 */
function takeSlot(
  limiter: NotificationLimiter,
  subject: string,
  resHeaders: Headers | undefined,
  now = Date.now(),
): void {
  try {
    const { remaining } = limiter.take(subject, now);
    writeRateLimitHeaders(resHeaders, limiter.limit, limiter.windowMs, now, remaining);
  } catch (error) {
    if (!(error instanceof RateLimitExceeded)) throw error;
    writeRateLimitHeaders(resHeaders, limiter.limit, limiter.windowMs, now, 0, error.retryAfter);
    throw new ORPCError(NOTIFICATION_ERROR_CODES.rateLimited, {
      message: notificationErrors[NOTIFICATION_ERROR_CODES.rateLimited].message,
      data: { retryAfter: error.retryAfter },
    });
  }
}

/** 游标绑定：账号 + 视角 + 类别（三者任一变化都不接受旧游标） */
interface CursorBinding {
  /** 账号标识（匿名设备为空，绑定空串） */
  accountId: string | null;
  /** 可见视角 */
  scope: NotificationScope;
  /** 类别过滤（缺省表示全部） */
  kind: NotificationKind | undefined;
}

/**
 * 编码 keyset 游标（AES-256-GCM，契约 C-05）。
 *
 * 除排序键外绑定 `a/s/k`：跨账号、跨视角、换类别复用同一游标一律拒绝，
 * 避免明文游标被改写后跳读任意区间（P1-6）。
 *
 * @param cursor - 末条位置
 * @param binding - 当前请求的账号/视角/类别
 * @returns 不透明游标
 */
function encodeCursor(cursor: NotificationCursor, binding: CursorBinding): string {
  return encodeOpaqueCursor({
    v: 1,
    a: binding.accountId ?? "",
    s: binding.scope,
    k: binding.kind ?? null,
    c: cursor.createdAt.toISOString(),
    i: cursor.notificationId,
  });
}

/** 游标绑定不匹配（跨账号/跨视角/换类别）→ 422 */
function assertCursorBinding(payload: Record<string, unknown>, binding: CursorBinding): void {
  if (
    payload.a !== (binding.accountId ?? "") ||
    payload.s !== binding.scope ||
    (payload.k ?? null) !== (binding.kind ?? null)
  ) {
    throw invalidField("cursor", "invalid");
  }
}

/** 从解密载荷取排序键（形状/时间非法 → 422） */
function cursorPosition(payload: Record<string, unknown>): NotificationCursor {
  const { c, i } = payload;
  if (typeof c !== "string" || typeof i !== "string" || i === "") {
    throw invalidField("cursor", "invalid");
  }
  const createdAt = new Date(c);
  if (Number.isNaN(createdAt.getTime())) throw invalidField("cursor", "invalid");
  return { createdAt, notificationId: i };
}

/**
 * 解析游标（非法/篡改/跨账号/跨视角一律 422，不回退首屏：APP 册要求 `cursor` 非法 422）。
 *
 * @param raw - 端侧游标
 * @param binding - 当前请求的账号/视角/类别
 * @returns 游标位置
 */
function decodeCursor(
  raw: string | undefined,
  binding: CursorBinding,
): NotificationCursor | undefined {
  if (raw === undefined) return undefined;
  let payload: Record<string, unknown>;
  try {
    payload = decodeOpaqueCursor(raw);
  } catch (error) {
    // 密钥缺失是配置错误（500），不能伪装成端侧参数问题
    if (!(error instanceof CursorError)) throw error;
    throw invalidField("cursor", "invalid");
  }
  assertCursorBinding(payload, binding);
  return cursorPosition(payload);
}

/**
 * 解析视角（子设备只能 `self`）。
 *
 * @param caller - 调用方
 * @param raw - 请求值
 * @returns 视角
 */
function resolveScope(caller: NotificationCaller, raw: string | undefined): NotificationScope {
  if (raw === undefined) return "self";
  if (!isNotificationScope(raw)) throw invalidField("scope", "unknown");
  if (raw === "group" && !caller.master) throw forbidden("仅主控可查看账号级通知");
  return raw;
}

/** 列表处理器 */
export const listNotifications = impl.listNotifications.handler(async ({ input, context }) => {
  const caller = await resolveNotificationCaller(context);
  const now = new Date();
  const scope = resolveScope(caller, input.scope);
  const kind = input.kind;
  if (kind !== undefined && !isNotificationKind(kind)) throw invalidField("kind", "unknown");
  const cursor = decodeCursor(input.cursor, { accountId: caller.accountId, scope, kind });
  takeSlot(READ_LIMIT, `${caller.subject}:list`, context.resHeaders);

  if (caller.accountId === null) {
    return { items: [], nextCursor: null, unreadCount: 0 };
  }

  const rows = await listAppNotifications({
    accountId: caller.accountId,
    deviceId: caller.deviceId,
    scope,
    unreadOnly: input.unreadOnly ?? false,
    kind,
    cursor,
    limit: NOTIFICATION_PAGE_SIZE + 1,
    now,
  });
  const hasMore = rows.length > NOTIFICATION_PAGE_SIZE;
  const page = hasMore ? rows.slice(0, NOTIFICATION_PAGE_SIZE) : rows;
  const last = page.at(-1);

  const unreadCount = await countUnreadNotifications({
    accountId: caller.accountId,
    deviceId: caller.deviceId,
    scope,
    now,
  });

  return {
    items: page.map((row) => ({
      notificationId: row.id,
      kind: asEnum(row.kind, NOTIFICATION_KINDS, "protection"),
      title: row.titleKey,
      body: row.bodyKey,
      deepLink: row.deepLink,
      read: row.read,
      source: asEnum(row.source, NOTIFICATION_SOURCES, "local"),
      severity: asEnum(row.severity, NOTIFICATION_SEVERITIES, "info"),
      relatedEntityId: row.relatedEntityId,
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
    })),
    nextCursor:
      hasMore && last !== undefined
        ? encodeCursor(
            { createdAt: last.createdAt, notificationId: last.id },
            { accountId: caller.accountId, scope, kind },
          )
        : null,
    unreadCount,
  };
});

/** 归一化后的写请求 */
interface ReadWrite {
  /** 目标 id（`all` 语义时为 null） */
  ids: string[] | null;
  /** 是否全量 */
  all: boolean;
  /** 目标状态 */
  read: boolean;
}

/**
 * 校验 `ids` / `all` / `read` 的组合（缺失 400 `EC-54`，同缺或同给 422 `EC-55`）。
 *
 * @param input - 请求体
 * @returns 归一化写请求
 */
function resolveWrite(input: {
  ids?: string[] | undefined;
  all?: boolean | undefined;
  read?: boolean | undefined;
}): ReadWrite {
  if (input.read === undefined) throw missingField("read");
  const hasIds = input.ids !== undefined;
  const all = input.all === true;
  if (hasIds === all) throw invalidField("ids", hasIds ? "mutually_exclusive" : "required");
  const ids = input.ids ?? null;
  if (ids !== null) assertIdList(ids);
  return { ids, all, read: input.read };
}

/**
 * 校验 `ids` 条数与单值（1~200，单值非空且 ≤64）。
 *
 * @param ids - 目标 id 列表
 */
function assertIdList(ids: readonly string[]): void {
  if (ids.length === 0 || ids.length > NOTIFICATION_READ_IDS_MAX) {
    throw invalidField("ids", "length");
  }
  if (ids.some((id) => id.trim().length === 0 || id.length > 64)) {
    throw invalidField("ids", "invalid");
  }
}

/**
 * 校验目标 id 全部落在调用方可见范围内（否则 403 `EC-29`）。
 *
 * @param caller - 调用方
 * @param scope - 可见视角
 * @param ids - 目标 id
 * @param now - 当前时刻
 */
async function assertVisible(
  caller: NotificationCaller,
  scope: NotificationScope,
  ids: readonly string[],
  now: Date,
): Promise<void> {
  const visible = await countVisibleNotifications({
    accountId: caller.accountId ?? "",
    deviceId: caller.deviceId,
    scope,
    ids: [...ids],
    now,
  });
  if (visible !== ids.length) throw forbidden("仅能标记自己的通知");
}

/** 标记已读处理器 */
export const markRead = impl.markRead.handler(async ({ input, context }) => {
  const caller = await resolveNotificationCaller(context);
  const now = new Date();
  const write = resolveWrite(input);

  takeSlot(WRITE_LIMIT, `${caller.subject}:read`, context.resHeaders);

  if (caller.accountId === null) {
    if (write.ids !== null) await assertVisible(caller, "self", write.ids, now);
    return { unreadCount: 0, updatedCount: 0, replayed: false };
  }

  // `all` 恒为 self 语义；按 id 标记时主控可覆盖账号级范围
  const scope: NotificationScope = write.ids !== null && caller.master ? "group" : "self";
  if (write.ids !== null) await assertVisible(caller, scope, write.ids, now);

  // 未读数必须在标记写入之后统计，因此把计数挂在写 Promise 上再一并等待
  const accountId = caller.accountId;
  const markPromise = markNotificationsRead({
    accountId,
    deviceId: caller.deviceId,
    scope,
    ids: write.ids ?? undefined,
    all: write.all,
    read: write.read,
    now,
  });

  const [updatedCount, unreadCount] = await Promise.all([
    markPromise,
    markPromise.then(() =>
      countUnreadNotifications({
        accountId,
        deviceId: caller.deviceId,
        scope: "self",
        now,
      }),
    ),
  ]);

  return { unreadCount, updatedCount, replayed: false };
});

/** 通知域路由（API-36 列表 / API-37 标记已读） */
export const notificationProcedures = { listNotifications, markRead };
