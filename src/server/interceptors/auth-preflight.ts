/**
 * 授权前置拦截器：在 **输入校验之前** 拒绝未携带任何凭证的调用。
 *
 * oRPC 的校验顺序是「契约 input schema → 中间件 → handler」（见
 * `@orpc/server/dist/procedure-client.js` 的 `inputSchemasLengthAtUse`），
 * 因此 `requirePermission()` 永远在校验之后执行——未登录调用者可用畸形请求体
 * 探出字段名与枚举值（Wave 2 裁定 P1-10：26 个写端点）。
 *
 * 本拦截器挂在 handler 级（`RPCHandler` / `OpenAPIHandler` / APP 面 handler），
 * 早于 `decodeInput` 与 schema 校验；只做**零 DB 成本**的凭证存在性判断：
 * 有会话 Cookie 或非空 Bearer 一律放行，交给后续中间件做真实鉴权（无效令牌
 * 仍得到 401，不改变对外语义）。
 *
 * 仅对声明了权限点的 procedure 生效：公开端点（健康检查、登录前能力探测等）
 * 的 `permission` 元数据为空，直接放行。
 */
import { cookieHeaderHasSession } from "@/lib/auth/session-cookie";
import { permissionOfProcedure } from "@/server/contracts/permissions";
import { errorFactories } from "@/server/errors";

/** oRPC handler 交给拦截器的请求头：标准请求是普通对象，测试/North 适配器可能是 Headers。 */
type HeaderBag = Headers | Record<string, string | string[] | undefined>;

/** 拦截器入参中本模块用到的最小子集（oRPC 拦截器上下文超集）。 */
interface AuthPreflightInput<TNext> {
  procedure: unknown;
  request: { headers: HeaderBag };
  next: () => Promise<TNext>;
}

/**
 * 读取单个请求头（兼容 `Headers` 与 oRPC 标准请求的普通对象两种形态）。
 *
 * @param headers - 请求头集合
 * @param name - 小写头名
 * @returns 头值；缺失时为 `null`
 */
function readHeader(headers: HeaderBag, name: string): string | null {
  if (headers instanceof Headers) return headers.get(name);
  const value = headers[name];
  if (Array.isArray(value)) return value.join("; ");
  return value ?? null;
}

/**
 * 判断请求是否携带可尝试认证的凭证。
 *
 * @param headers - 请求头集合
 * @returns 存在会话 Cookie 或非空 Bearer 时 `true`
 */
function hasAuthMaterial(headers: HeaderBag): boolean {
  if (cookieHeaderHasSession(readHeader(headers, "cookie") ?? "")) return true;
  const bearer = readHeader(headers, "authorization");
  if (!bearer?.startsWith("Bearer ")) return false;
  return bearer.slice("Bearer ".length).trim().length > 0;
}

/**
 * 构造授权前置拦截器（handler 级 `interceptors` 数组元素）。
 *
 * @returns oRPC 拦截器函数
 */
export function createAuthPreflightInterceptor() {
  return async <TNext>({ procedure, request, next }: AuthPreflightInput<TNext>): Promise<TNext> => {
    if (!permissionOfProcedure(procedure)) return next();
    if (hasAuthMaterial(request.headers)) return next();
    throw new errorFactories.UNAUTHORIZED({ message: "未登录" });
  };
}
