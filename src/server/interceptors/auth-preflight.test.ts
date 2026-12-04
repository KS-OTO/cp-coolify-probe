/**
 * 授权前置拦截器（Wave 2 裁定 P1-10）。
 *
 * 目的：oRPC 契约 input schema 在中间件之前校验，未登录调用者能用畸形请求体
 * 探出字段名/枚举值。拦截器在 handler 级先做零成本凭证存在性判断：
 * 无会话 Cookie、无 Bearer 时对**声明了权限点**的 procedure 直接 401。
 */
import { describe, expect, it, mock } from "bun:test";

import { createAuthPreflightInterceptor } from "./auth-preflight";

/** 带显式 permission 元数据的 procedure 桩。 */
const protectedProcedure = {
  "~orpc": { meta: { permission: "users.edit" } },
};

/** 公开 procedure 桩（无权限点）。 */
const publicProcedure = { "~orpc": { meta: {} } };

/**
 * 调用拦截器并记录 `next()` 是否真的执行。
 *
 * @param procedure - procedure 桩
 * @param headers - 请求头
 * @returns `{ called, error }`
 */
async function run(procedure: unknown, headers: Headers): Promise<{ called: boolean; code: string | null }> {
  const next = mock(async () => "ok" as const);
  const interceptor = createAuthPreflightInterceptor();
  try {
    await interceptor({
      procedure,
      request: { headers },
      next,
    } as never);
    return { called: next.mock.calls.length > 0, code: null };
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : null;
    return { called: next.mock.calls.length > 0, code };
  }
}

describe("createAuthPreflightInterceptor", () => {
  it("受保护 procedure + 无凭证 → UNAUTHORIZED 且不进入校验/处理", async () => {
    const result = await run(protectedProcedure, new Headers());

    expect(result.code).toBe("UNAUTHORIZED");
    expect(result.called).toBe(false);
  });

  it("公开 procedure + 无凭证 → 放行", async () => {
    const result = await run(publicProcedure, new Headers());

    expect(result.code).toBeNull();
    expect(result.called).toBe(true);
  });

  it("会话 Cookie 存在 → 放行（真实鉴权交给中间件）", async () => {
    const headers = new Headers({ cookie: "better-auth.session_token=tok" });
    const result = await run(protectedProcedure, headers);

    expect(result.code).toBeNull();
    expect(result.called).toBe(true);
  });

  it("非空 Bearer 存在 → 放行", async () => {
    const headers = new Headers({ authorization: "Bearer sk_live_xxx" });
    const result = await run(protectedProcedure, headers);

    expect(result.code).toBeNull();
    expect(result.called).toBe(true);
  });

  it("空 Bearer 视为无凭证", async () => {
    const headers = new Headers({ authorization: "Bearer   " });
    const result = await run(protectedProcedure, headers);

    expect(result.code).toBe("UNAUTHORIZED");
    expect(result.called).toBe(false);
  });
});
