/**
 * 角色目录规则（契约 v2.2 §2.2/§4.3，U2-01~12）。
 *
 * v2.2 目标态角色集：admin / normal-user / paid-user（预置）+ 自定义。
 * 预置角色不可删除、不可编辑（名称/描述/权限锁定）、仅可禁用；admin 不可禁用。
 * 角色名写入白名单：目录精确匹配（区分大小写、trim）；保留字检查大小写/空白归一。
 *
 * @remarks
 * - 本模块为纯函数（无 DB 依赖）；LAST_ADMIN 等查询依赖规则在服务层（roles 域）实现
 * - 现有 src/config/roles.ts（BUILTIN_ROLES=['admin','user']）为 v2.1 旧集，
 *   随迁移 M2 统一切换到本模块常量（见契约 §2.6 配套变更）
 */
import { isStaticAssetPath, splitLocalePrefix } from "@/lib/auth/locale-path";

/** v2.2 预置角色名（RBAC 单一事实源） */
export const BUILTIN_ROLE_NAMES = ["admin", "normal-user", "paid-user"] as const;

/** 超级管理员角色名（客户端/服务端共享判定单一来源，OCR-M1） */
export const ADMIN_ROLE_NAME = "admin";

/** 预置角色类型 */

/**
 * 判断角色是否为预置角色。
 *
 * @param name - 角色名（trim 后比较）
 */
export function isBuiltinRole(name: string): boolean {
  // OCR-M1：与 isReservedRoleName 同语义（trim + lowercase）——
  // 存量/脏数据行名称变体（'Admin'/' admin '）也按预置角色对待
  return (BUILTIN_ROLE_NAMES as readonly string[]).includes(name.trim().toLowerCase());
}

/**
 * 保留字检查（大小写/空白归一）：预置角色名任意变体均拒绝。
 *
 * @param name - 待检查角色名
 * @returns true=命中保留字（'admin'/'Admin'/' admin ' 等）
 */
export function isReservedRoleName(name: string): boolean {
  const normalized = name.trim().toLowerCase();
  return (BUILTIN_ROLE_NAMES as readonly string[]).includes(normalized);
}

/**
 * 角色名写入校验（目录精确匹配语义）：trim 后非空、无控制字符。
 *
 * @param name - 角色名
 * @returns 规范化后的名称；非法返回 null
 */
export function normalizeRoleName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  // 拒绝控制字符/空白内部变体（防 'admin ' 与 'admin' 双写）；逐码点检查规避 no-control-regex
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code < 32 || code === 127) return null;
  }
  return trimmed;
}

/** 预置角色锁定错误码（复用契约 §4.5） */
export type RoleMutationErrorCode = "BUILTIN_ROLE_LOCKED" | "ROLE_NAME_RESERVED";

/**
 * 预置角色锁定规则（U2-02~05）。
 *
 * @param params - 角色当前状态与变更意图
 * @returns 拒绝码；null=允许
 */
export function assertRoleMutation(params: {
  isBuiltin: boolean;
  name: string;
  /** 更新字段（update 场景） */
  updates?: Record<string, unknown>;
  /** 目标 enabled（update 场景） */
  nextEnabled?: boolean;
  /** 操作类型：create | update | delete */
  action: "create" | "update" | "delete";
}): RoleMutationErrorCode | null {
  const { isBuiltin, name, updates, nextEnabled, action } = params;

  if (action === "create" && isReservedRoleName(name)) return "ROLE_NAME_RESERVED";

  if (!isBuiltin) return null;

  // 预置角色：仅 update 场景可操作（且仅允许 enabled 变更）
  if (action === "delete") return "BUILTIN_ROLE_LOCKED";
  if (action === "create") return "ROLE_NAME_RESERVED"; // 预置名不可创建（防绕过）

  // update：仅允许 enabled 字段；admin 不可禁用
  if (updates) {
    const editableKeys = new Set(Object.keys(updates).filter((k) => k !== "enabled"));
    if (editableKeys.size > 0) return "BUILTIN_ROLE_LOCKED";
  }
  if (name.trim().toLowerCase() === "admin" && nextEnabled === false) {
    return "BUILTIN_ROLE_LOCKED";
  }
  return null;
}

// ─── A-37：首登强制改密拦截（纯判定；中间件/布局接线由主代理落地） ───

/**
 * 强制改密页路径（better-auth-ui Settings `security` 段——改密/改邮箱/2FA
 * 的官方自助面板；locale 前缀由 {@link resolveMustChangePasswordGate} 保留）。
 */
export const MUST_CHANGE_PASSWORD_PATH = "/dashboard/settings/security";

/** 拦截生效时仍放行的页面（相对路径前缀；改密页 + 登出——用户拒绝改密的唯一逃生通道） */
const MUST_CHANGE_PASSWORD_ALLOW_PREFIXES: readonly string[] = [
  MUST_CHANGE_PASSWORD_PATH,
  "/auth/sign-out",
];

/** 首登强制改密拦截判定入参 */
export interface MustChangePasswordGateParams {
  /** 是否已登录（会话存在）——未登录不参与拦截 */
  signedIn: boolean;
  /** `AuthCaller.mustChangePassword`（users-admin 置位；仅严格 true 拦截） */
  mustChangePassword: boolean;
  /** 请求 pathname（含 locale 前缀，不含 query——接线方传 `request.nextUrl.pathname`） */
  pathname: string;
}

/** 拦截判定结局：allow=放行；redirect=强制导向改密页（to 保留 locale 前缀） */
export type MustChangePasswordGateDecision =
  | { action: "allow" }
  | { action: "redirect"; to: string };

/**
 * A-37 首登强制改密拦截：已登录且标记置位的用户，除「改密页 / 登出 / 静态资源」
 * 外一律导向改密页。
 *
 * @remarks
 * 纯函数（无 DB/请求依赖），与角色目录规则同源；标记清除由自助改密成功路径
 * （W1 audit-hooks → `setMustChangePassword(false)`）完成。接线点在中间件/
 * 布局层（主代理收尾），判定口径全部收敛在本函数：
 * - 未登录或标记未置位 → allow（零开销直通）
 * - `/_next/**` 与带扩展名的静态文件 → allow（资产不可重定向）
 * - 改密页本身与其子段、登出页 → allow（否则改密提交无法到达、用户被锁死）
 * - 其余（含根路径、管理面、API 页面）→ redirect 到 locale 化的改密页
 *
 * @param params - 登录态、标记位与请求路径
 * @returns allow / redirect 判定
 */
export function resolveMustChangePasswordGate(
  params: MustChangePasswordGateParams,
): MustChangePasswordGateDecision {
  if (!params.signedIn || !params.mustChangePassword) return { action: "allow" };

  const pathOnly = params.pathname.split(/[?#]/)[0] ?? "";
  const { localePrefix, rest } = splitLocalePrefix(pathOnly);
  if (isStaticAssetPath(rest)) return { action: "allow" };
  for (const allowed of MUST_CHANGE_PASSWORD_ALLOW_PREFIXES) {
    if (rest === allowed || rest.startsWith(`${allowed}/`)) return { action: "allow" };
  }
  return { action: "redirect", to: `${localePrefix}${MUST_CHANGE_PASSWORD_PATH}` };
}
