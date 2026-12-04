/**
 * better-auth 审计/校验/通知钩子（从 config.ts 抽取，A8：控制单文件规模）。
 *
 * 职责：
 * - user.update.before：字段白名单校验（SEC-9）+ 改邮箱完成 `email_changed`
 *   双通知（A-34/A-35；官方无完成后钩子，旧邮箱从自签 token 还原）
 * - user.update.after：users 行变更审计
 * - account.update.before：密码变更审计（S4 归属修正）+ 自助改密 `password_changed`
 *   通知（A-69；与 onPasswordReset / W7 管理员重置三方互斥不双写）
 * - session.create.after：登录成功审计；hooks.after /sign-in：登录失败审计
 * - organization/member/invitation/apikey after：插件端点写审计（A-20/P1-8）
 *
 * @remarks
 * - A-63：审计旁路 catch 统一 `observeAuditWriteFailure` 计数+告警，不静默；
 *   写失败永不阻断认证主流程
 * - 操作类型字典唯一来源 `@/data/audit-logs` AUDIT_OPERATION（动态装载，见 auditDal）
 */
import type { BetterAuthOptions } from "better-auth";

import { jwtVerify } from "jose";

import type { AuthEmailEventWriter } from "@/data/email";
import { resolveAuditRequestId } from "@/lib/audit-request-id";
import { signInFailureAuditInput } from "@/lib/auth/sign-in-failure-audit";
import { contractInput } from "@/lib/contract/input";
import { asRecord } from "@/lib/json";
import { resolveClientIp } from "@/lib/net/client-ip";
import { displayText } from "@/lib/text";
import { normalizeClientIp } from "@/lib/utils/ip";

/**
 * 审计 DAL 装载（动态 import：@/data/audit-logs 携带 server-only + @/db 链，
 * 本文件被 config.ts 静态引用——保持「配置模块不拉 DB 链」的仓库约定）。
 */
async function auditDal() {
  return import("@/data/audit-logs");
}

/** 读取非空字符串（其它/空串 → null；A-34 通知解析共用） */
function readNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** 审计写失败观测（A-63；观测器自身装载失败降级 console，绝不抛出） */
async function observeFailure(context: string, error: unknown): Promise<void> {
  try {
    const { observeAuditWriteFailure } = await auditDal();
    observeAuditWriteFailure(context, error);
  } catch {
    // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring -- 单模板串 + 上下文对象
    console.error(`[audit] 审计写入失败（${context}）:`, error);
  }
}

/**
 * 校验头像字段白名单（SEC-9，#89 收紧）：仅允许 http(s) 绝对地址或站点相对
 * 路径（本地驱动 `/api/uploads/…`）；**dataURL 一律拒绝**——dataURL 会经
 * cookieCache 进入会话 Cookie，引发 #89 全站 502（历史事故：头像 dataURL
 * 导致反向代理拒绝全部认证请求）。
 */
function isValidImage(image: unknown): boolean {
  if (image == null) return true;
  const value = displayText(image);
  if (/^https?:\/\//i.test(value)) return true;
  return value.startsWith("/") && !value.startsWith("//");
}

/** 校验姓名字段：1-100 字符 */
function isValidName(name: unknown): boolean {
  if (typeof name !== "string") return true;
  return name.length > 0 && name.length <= 100;
}

/** 校验简介字段：≤500 字符 */
function isValidBio(bio: unknown): boolean {
  if (typeof bio !== "string") return true;
  return bio.length <= 500;
}

/** 校验时区字段：≤64 字符（IANA 名长度上限；U7 偏好页真实写入后的服务端兜底） */
function isValidTimezone(timezone: unknown): boolean {
  if (typeof timezone !== "string") return true;
  return timezone.length > 0 && timezone.length <= 64;
}

/** 校验用户更新字段（user.update.before 调用；非法返回 false 阻止更新） */
function validateUserUpdateFields(user: Record<string, unknown>): boolean {
  if ("image" in user && !isValidImage(user.image)) return false;
  if ("name" in user && !isValidName(user.name)) return false;
  if ("bio" in user && !isValidBio(user.bio)) return false;
  if ("timezone" in user && !isValidTimezone(user.timezone)) return false;
  return true;
}

/**
 * 解析密码变更审计的目标用户（S4 多角色审查）。
 *
 * 取值顺序：更新对象 data.userId（若有）→ 请求体 userId（admin set-password
 * 传目标用户）→ 兜底操作者本人（用户自改密码）。
 */
function resolvePasswordChangeTarget(
  data: Record<string, unknown>,
  context: { body?: unknown } | null,
  operatorId: string | undefined,
): string | undefined {
  const bodyUserId =
    context?.body &&
    typeof context.body === "object" &&
    "userId" in context.body &&
    typeof context.body.userId === "string"
      ? context.body.userId
      : undefined;
  return (typeof data.userId === "string" ? data.userId : undefined) ?? bodyUserId ?? operatorId;
}

/** 密码变更审计上下文（better-auth hook context 的窄化投影） */
type ChangePasswordAuditContext = {
  request?: { headers?: Headers | null } | null;
  context?: {
    session?: {
      user?: { id?: string; name?: string; email?: string; role?: string } | null;
    } | null;
  } | null;
  body?: unknown;
};

/** 从 hook context 提取操作者（会话用户；email 供 A-69 自助改密通知收件） */
function getSessionOperator(
  context: ChangePasswordAuditContext | null | undefined,
): { id?: string; name?: string; email?: string; role?: string } | null {
  return context?.context?.session?.user ?? null;
}

/** 判定是否自助改密（operator==target；管理员重置由 action 审计覆盖） */
function isSelfPasswordChange(
  operator: { id?: string } | null,
  targetUserId: string | undefined,
): boolean {
  if (!operator?.id || !targetUserId) return true; // 信息不足时按自助处理（保守写入）
  return operator.id === targetUserId;
}

/** 密码变更审计入参（操作者信息随数据一并返回；exactOptional 兼容显式 undefined） */
interface PasswordChangeAuditInput {
  userId?: string | undefined;
  targetId?: string | undefined;
  ip: string;
  userName?: string;
}

/** hook 上下文客户端 IP（统一 request→headers 窄化；null=不可解析） */
function hookClientIp(
  context: { request?: { headers?: Headers | null } | null } | null | undefined,
): string | null {
  return resolveClientIp(context?.request?.headers ?? null);
}

/** 组装密码变更审计入参 */
function buildPasswordChangeAuditInput(
  data: Record<string, unknown>,
  context: ChangePasswordAuditContext | null | undefined,
): PasswordChangeAuditInput | null {
  const operator = getSessionOperator(context);
  const targetUserId = resolvePasswordChangeTarget(data, context ?? null, operator?.id);
  // SEC-02：仅自助改密走钩子审计——管理员重置（adminResetPassword/W7 路径）
  // 由 action 层显式 recordAudit（带完整 IP），避免双写
  if (!isSelfPasswordChange(operator, targetUserId)) return null;
  const input: PasswordChangeAuditInput = {
    userId: operator?.id,
    targetId: targetUserId,
    ip: hookClientIp(context) ?? "",
  };
  const userName = readNonEmptyString(operator?.name);
  if (userName !== null) input.userName = userName;
  return input;
}

/**
 * A-37：清除首登强制改密标记（自助改密成功路径）。
 *
 * @param targetId - 目标用户 ID（self-change 判定已保证存在；缺省直接跳过）
 */
async function clearMustChangePassword(targetId: string | undefined): Promise<void> {
  if (!targetId) return;
  try {
    const { setMustChangePassword } = await import("@/data/users-admin");
    await setMustChangePassword(targetId, false);
  } catch (error) {
    await observeFailure("user:must-change-password-clear", error);
  }
}

/**
 * 密码变更审计写入 + 自助改密安全通知（A-69）。
 *
 * 通知去重三方互斥（已核）：邮件重置=onPasswordReset 发（此处 operator 缺失不发）；
 * 管理员重置=W7 专用路径发（operator≠target 不发）；自助改密=仅此钩子发。
 * 失败静默（observe）不阻断业务。
 */
// oxlint-disable-next-line complexity -- 顺序化审计字段分支，拆分会打散同一事务语义
async function writePasswordChangeAudit(
  data: Record<string, unknown>,
  context: unknown,
  emailOutbox?: AuthEmailEventWriter,
): Promise<void> {
  try {
    const { recordAuditEvent, AUDIT_OPERATION, AUDIT_SOURCE } = await auditDal();
    const ctx = contractInput<ChangePasswordAuditContext | null | undefined>(context);
    const input = buildPasswordChangeAuditInput(data, ctx);
    if (!input) return; // 管理员重置路径由 action 审计覆盖
    // A-37：自助改密成功 → 清除首登强制改密标记（解除 resolveMustChangePasswordGate
    // 拦截）。与审计解耦：清除失败仅观测，不阻断本次改密（下次改密重试）。
    await clearMustChangePassword(input.targetId);
    const operator = getSessionOperator(ctx);
    await recordAuditEvent({
      action: AUDIT_OPERATION.USER_CHANGE_PASSWORD,
      resource: "user",
      userId: input.userId,
      userName: input.userName,
      actorRole: operator?.role,
      targetId: input.targetId,
      summary: "修改密码",
      ip: input.ip || undefined,
      requestId: resolveAuditRequestId(ctx?.request?.headers ?? null),
      source: AUDIT_SOURCE.AUTH_HOOK,
    });
    const selfEmail =
      operator?.id && operator.id === input.targetId && operator.email ? operator.email : null;
    if (emailOutbox && selfEmail) {
      await emailOutbox.insert({
        source: "better_auth",
        scenario: "password_changed",
        recipient: selfEmail,
        variables: { timestamp: new Date().toISOString() },
      });
    }
  } catch (error) {
    await observeFailure("operation-log:user.change-password", error);
  }
}

/**
 * 从 verify-email 完成路径的签名 token 还原「旧邮箱 → 新邮箱」对（A-34/A-35）。
 *
 * change-email 完成分支以 HS256 + BETTER_AUTH_SECRET 签发
 * `{ email: old, updateTo: new }` verification token；官方无完成后通知钩子，
 * 此为唯一可信旧邮箱来源（服务端自签自验，不可伪造）。
 */
async function resolveEmailChangeFromToken(
  context: unknown,
): Promise<{ oldEmail: string; newEmail: string } | null> {
  const token = readNonEmptyString(asRecord(asRecord(context)?.query)?.token);
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!token || !secret) return null;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
      algorithms: ["HS256"],
    });
    const oldEmail = readNonEmptyString(payload.email);
    const newEmail = readNonEmptyString(payload.updateTo);
    return oldEmail && newEmail ? { oldEmail, newEmail } : null;
  } catch {
    return null; // 非法/过期 token：通知尽力而为，不阻断
  }
}

/**
 * 改邮箱完成双通知（A-34/A-35 + Main 指令）：官方无完成后钩子，经 email-outbox
 * 补发 `email_changed`——旧邮箱（被改告警）+ 新邮箱（变更确认），variables 契约
 * [oldEmail, newEmail]。失败静默（observe），绝不阻断改邮箱主流程。
 */
async function notifyEmailChanged(
  user: Record<string, unknown>,
  context: unknown,
  emailOutbox: AuthEmailEventWriter,
): Promise<void> {
  try {
    const newEmail = readNonEmptyString(user.email);
    if (!newEmail) return; // 非邮箱变更
    const locale = readNonEmptyString(user.locale);
    const pair = await resolveEmailChangeFromToken(context);
    // 无签名 token（updateEmailWithoutVerification 直改分支）：旧邮箱不可得——
    // 仅向新邮箱发变更确认（oldEmail 空串占位，模板按缺省渲染）
    const recipients = pair ? [pair.oldEmail, pair.newEmail] : [newEmail];
    const oldEmail = pair?.oldEmail ?? "";
    for (const recipient of recipients) {
      await emailOutbox.insert({
        source: "better_auth",
        scenario: "email_changed",
        recipient,
        ...(locale ? { locale } : {}),
        variables: { oldEmail, newEmail },
      });
    }
  } catch (error) {
    await observeFailure("email-changed-notify", error);
  }
}

/**
 * 构建用户更新审计/校验/通知钩子。
 *
 * @param emailOutbox - 邮件 outbox（存在时启用 A-34/A-35/A-69 通知）
 */
/**
 * 非「资料变更」的 user.update 标记（before 写入 → after 消费）。
 *
 * `lastLoginMethod({ storeInDatabase: true })` 在每次登录后经
 * `internalAdapter.updateUser(userId, { lastLoginMethod })` 回写，
 * 会命中同一个 user.update 钩子；若不抑制，每次登录都会追加一条
 * 「更新资料」操作日志（审计事实被污染 + operation_logs 膨胀）。
 */
const nonAuditableUserUpdate = new WeakSet<object>();

/** 消费 before 阶段打的「非资料变更」标记（同一 context 对象） */
function consumeNonAuditableMark(context: unknown): boolean {
  if (context === null || typeof context !== "object") return false;
  if (!nonAuditableUserUpdate.has(context)) return false;
  nonAuditableUserUpdate.delete(context);
  return true;
}

/** 本次 update 是否只含插件回写字段（lastLoginMethod/updatedAt；id 为定位键） */
const NON_AUDITABLE_UPDATE_KEYS = new Set(["lastLoginMethod", "updatedAt", "id"]);
function isNonAuditableUpdate(user: Record<string, unknown>): boolean {
  const keys = Object.keys(user);
  return (
    keys.some((key) => key === "lastLoginMethod") &&
    keys.every((key) => NON_AUDITABLE_UPDATE_KEYS.has(key))
  );
}

export function buildUserUpdateAuditHook(
  emailOutbox?: AuthEmailEventWriter,
): NonNullable<BetterAuthOptions["databaseHooks"]> {
  return {
    user: {
      update: {
        before: async (user, context) => {
          const data = user as Record<string, unknown>;
          const ok = validateUserUpdateFields(data);
          if (ok && emailOutbox) {
            await notifyEmailChanged(data, context, emailOutbox);
          }
          // 登录方式回写不是资料变更：打标后由 after 消费（同一 context 对象）
          if (ok && context !== null && typeof context === "object" && isNonAuditableUpdate(data)) {
            nonAuditableUserUpdate.add(context);
          }
          return ok;
        },
        // oxlint-disable-next-line complexity -- 审计 after 的顺序化分支（资料/邮箱/角色）
        after: async (user, context) => {
          if (consumeNonAuditableMark(context)) return;
          try {
            const { recordAuditEvent, AUDIT_OPERATION, AUDIT_SOURCE } = await auditDal();
            const ip = resolveClientIp(context?.request?.headers ?? null);
            const sessionUser = context?.context.session?.user as
              | { name?: string; role?: string }
              | null
              | undefined;
            await recordAuditEvent({
              action: AUDIT_OPERATION.USER_UPDATE,
              resource: "user",
              userId: user.id,
              userName: sessionUser?.name,
              actorRole: sessionUser?.role,
              targetId: user.id,
              summary: "更新资料",
              ip: ip ?? undefined,
              requestId: resolveAuditRequestId(context?.request?.headers ?? null),
              source: AUDIT_SOURCE.AUTH_HOOK,
            });
          } catch (error) {
            await observeFailure("operation-log:user.update", error);
          }
        },
      },
    },
    account: {
      update: {
        before: async (data, context) => {
          if (!("password" in data)) return;
          await writePasswordChangeAudit(data, context, emailOutbox);
        },
      },
    },
  };
}

/**
 * 构建登录审计钩子（会话创建成功时写入登录日志）。
 *
 * @returns databaseHooks 片段（session.create.after）
 */
export function buildLoginAuditHook(): NonNullable<BetterAuthOptions["databaseHooks"]> {
  return {
    session: {
      create: {
        // 登录成功（会话创建）时写入登录审计日志。
        // v2.2.5：OAuth 角色/快照写回已移至 session.create.before（判定同点原子消费+写回），
        // after 不再消费请求级上下文（ALS 机制已废弃）
        after: async (session) => {
          try {
            const { forceUserLastAuth } = await import("@/data/users-last-auth");
            await forceUserLastAuth(session.userId);
          } catch (error) {
            await observeFailure("last-auth:session-create", error);
          }
          try {
            // 动态 import：避免模块与 DB 链静态耦合（测试友好）
            const [{ insertLoginLog, AUDIT_SOURCE }, { getUserById }] = await Promise.all([
              auditDal(),
              import("@/data/users"),
            ]);
            // 补查用户邮箱（session 数据不含 email，审计页邮箱列需要）
            const user = await getUserById(session.userId);
            // 登录响应不应等待审计写入；失败计数观测后静默（A-63）。
            void (async () => {
              try {
                await insertLoginLog({
                  userId: session.userId,
                  email: user?.email ?? undefined,
                  // session.ipAddress 可能为 IPv6 未指定地址（本地开发占位），规范化后过滤
                  ip: normalizeClientIp(session.ipAddress) ?? undefined,
                  userAgent: session.userAgent ?? undefined,
                  result: "success",
                  source: AUDIT_SOURCE.AUTH_HOOK,
                });
              } catch (error) {
                await observeFailure("login-log:success", error);
              }
            })();
          } catch (error) {
            await observeFailure("login-log:success-lookup", error);
          }
        },
      },
    },
  };
}

/**
 * 构建登录失败审计 handler（/sign-in 端点返回错误时写入登录日志；
 * better-auth 的 after hooks 在端点返回 APIError 时同样执行，入参组装与
 * 判定见 signInFailureAuditInput）。
 *
 * @returns hooks.after handler
 */
export function buildSignInFailureHandler(): NonNullable<
  NonNullable<BetterAuthOptions["hooks"]>["after"]
> {
  return async (inputContext) => {
    try {
      const audit = signInFailureAuditInput(inputContext);
      if (audit) {
        const { insertLoginLog, AUDIT_SOURCE } = await auditDal();
        await insertLoginLog({ ...audit, source: AUDIT_SOURCE.AUTH_HOOK });
      }
    } catch (error) {
      await observeFailure("login-log:sign-in-failure", error);
    }
    // after hook 必须返回对象（dispatch 读取 result.headers/result.response）
    return {};
  };
}

// A-20/P1-8 插件模型审计实现见 ./plugin-model-audit.ts（≤500 行门）；
// 装配点在 plugins.ts 的 organizationHooks（databaseHooks 对插件写库不生效）。
