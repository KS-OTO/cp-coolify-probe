/**
 * OpenAPI 安全声明单一来源（W2 / R7）。
 *
 * 用户故事：作为 API 调用开发者，我希望每个操作的文档写明认证方式，
 * 以便编码前区分公开与受保护端点（US-API-02 / US-API-08）。
 *
 * @remarks
 * - 认证决策真实发生在 procedure 中间件层（authMiddleware + requirePermission），
 *   contract 层此前对生成器不可见（F-02 根因）；本模块把 security 声明
 *   提升到 contract 层作为唯一来源，generator 只消费本模块的 scheme 定义，
 *   禁止在 generate.ts 维护第二份端点-认证映射。
 * - 双通道（契约 §8.1）：cookie 会话（CP 管理员）+ Bearer API Key。
 *   Casdoor JWT 通道为规划态（cp#107 路线 A 实验），落地前仅在
 *   info.description 标注，不进 securitySchemes。
 * - `spec` 回调形态（oRPC v2 OpenAPIMeta.spec）：接收生成器产出的最终
 *   operation 对象并合并 security，避免替换掉 oRPC 生成的 responses 等字段。
 */

import { sessionCookieName } from "@/lib/auth/session-cookie";

/** cookie 会话 scheme 名（与 better-auth 默认 cookie 前缀一致） */
export const SECURITY_COOKIE = "cookieAuth" as const;

/** Bearer API Key scheme 名 */
export const SECURITY_API_KEY = "apiKeyAuth" as const;

/**
 * OpenAPI securitySchemes 定义（generator base.components.securitySchemes 消费）。
 *
 * cookieAuth：better-auth 会话 Cookie（httpOnly，CP 面板域名内自动携带）；
 * apiKeyAuth：API Key（Authorization: Bearer，契约 §8.3 生成格式）。
 */
export const OPENAPI_SECURITY_SCHEMES = {
  [SECURITY_COOKIE]: {
    type: "apiKey",
    in: "cookie",
    name: sessionCookieName(),
    description: "CP 管理员会话 Cookie（浏览器登录后自动携带）",
  },
  [SECURITY_API_KEY]: {
    type: "http",
    scheme: "bearer",
    description: "API Key（Authorization: Bearer，见 /api-keys 签发）",
  },
} as const;

/** 附加安全声明后的 operation 形状（保证调用方/测试可访问 security 字段） */
interface WithSecurity {
  security: ReadonlyArray<Record<string, string[]>>;
}

/**
 * 受保护操作的安全声明（cookie 会话 / API Key 任一即可）。
 *
 * 用法：`.route({ method, path, summary, tags, spec: protectedSpec })`。
 *
 * @param current - oRPC 生成器产出的最终 operation 对象
 * @returns 附加 security 声明后的 operation 对象
 */
export function protectedSpec<T extends object>(current: T): T & WithSecurity {
  return {
    ...current,
    security: [{ [SECURITY_COOKIE]: [] }, { [SECURITY_API_KEY]: [] }],
  };
}

/**
 * 组织 API Key 专属安全声明（仅 Bearer，不声明 cookie）。
 *
 * organization-api 的真实守卫是 `requireOrganizationKey`：只接受
 * `configId=organization` 的 Key，浏览器会话不能冒用组织身份。旧声明误用
 * `protectedSpec` 把 cookie 也写进契约，下游按文档用 cookie 调用必然 401。
 */
export function organizationKeySpec<T extends object>(current: T): T & WithSecurity {
  return {
    ...current,
    security: [{ [SECURITY_API_KEY]: [] }],
  };
}

/**
 * 公开操作显式置空安全声明（不继承任何 scheme）。
 *
 * 公开端点白名单：/health、/oauth/public-providers、/banners、
 * /announcements、/announcements/{id}——新增公开端点必须显式使用本声明
 * 并同步 contract-check.ts 的白名单断言。
 *
 * @param current - oRPC 生成器产出的最终 operation 对象
 * @returns security 置空的 operation 对象
 */
export function publicSpec<T extends object>(current: T): T & { security: readonly [] } {
  return { ...current, security: [] };
}

/**
 * 公开端点白名单（orpc:check 断言依据；与 spec 中 security: [] 的路径集合比对）。
 *
 * @remarks 方法无关：同一公开路径的全部方法（如 announcements 的 GET）均视为公开。
 * 静态字符串键查找表 → Record（项目规则 ts-set-map）。
 */
export const PUBLIC_OPERATION_PATHS: Readonly<Record<string, true>> = {
  "/health": true,
  "/oauth/public-providers": true,
  "/banners": true,
  "/announcements": true,
  "/announcements/{id}": true,
};
