/**
 * Proxy（src/proxy.ts）测试：intlayer 官方 locale 协商接线 + A-76 深链回跳。
 *
 * 验收标准：
 * - locale 协商完全委托 next-intlayer 的 intlayerProxy（不重复造轮子，
 *   非登录流程请求原样返回其结果）
 * - config.matcher 排除 api / _next / _vercel / 含点路径（静态资源）
 * - A-76 写入：无会话 cookie 的 GET 受保护 locale 路径 → 响应附一次性
 *   `sign-in-redirect` pending cookie（站内目标，含 query；超长不记）
 * - A-76 消费：登录页无 redirectTo 且 pending 合法 → rewrite 注入
 *   `?redirectTo=` 并删 cookie；恶意/畸形值拒绝注入（开放重定向负例）
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

// ─── 测试替身 ────────────────────────────────────────────────────────────────

class FakeResponse {
  cookieSets: Array<{ name: string; value: string; opts?: Record<string, unknown> }> = [];
  cookieDeletes: string[] = [];
  /** NextResponse.next({ request: { headers } }) 注入的上游请求头（A-37 断言用） */
  requestHeaders: Headers | null = null;
  cookies = {
    set: (name: string, value: string, opts?: Record<string, unknown>) => {
      this.cookieSets.push({ name, value, opts });
    },
    delete: (name: string) => {
      this.cookieDeletes.push(name);
    },
  };
}

const nextCalls: { kind: "next" | "rewrite"; response: FakeResponse; url?: URL }[] = [];
const redirects: { url: URL; status: number }[] = [];
const intlayerCalls: unknown[] = [];
let intlayerResponses: FakeResponse[] = [];

mock.module("next/server", () => ({
  NextResponse: {
    next: (init?: { request?: { headers?: Headers } }) => {
      const response = new FakeResponse();
      response.requestHeaders = init?.request?.headers ?? null;
      nextCalls.push({ kind: "next", response });
      return response;
    },
    rewrite: (url: URL) => {
      const response = new FakeResponse();
      nextCalls.push({ kind: "rewrite", response, url });
      return response;
    },
    redirect: (url: URL, status: number) => {
      redirects.push({ url, status });
      return new FakeResponse();
    },
  },
}));

mock.module("next-intlayer/proxy", () => ({
  intlayerProxy: (request: unknown) => {
    intlayerCalls.push(request);
    return intlayerResponses.shift() ?? new FakeResponse();
  },
}));

const { proxy, config } = await import("@/proxy");

/** 构造最小 NextRequest 替身（URL 语义与真实一致） */
function makeRequest(init: { pathname: string; search?: string; cookies?: Record<string, string>; method?: string }) {
  const url = new URL(`http://app.test${init.pathname}${init.search ?? ""}`);
  const store = new Map(Object.entries(init.cookies ?? {}));
  return {
    method: init.method ?? "GET",
    url: url.toString(),
    nextUrl: url,
    cookies: {
      get: (name: string) => (store.has(name) ? { value: store.get(name) } : undefined),
      has: (name: string) => store.has(name),
    },
  };
}

beforeEach(() => {
  nextCalls.length = 0;
  redirects.length = 0;
  intlayerCalls.length = 0;
  intlayerResponses = [];
});

describe("proxy（intlayerProxy 接线）", () => {
  it("proxy 为 async 函数且非登录请求原样返回 intlayer 结果", async () => {
    expect(typeof proxy).toBe("function");
    const passthrough = new FakeResponse();
    intlayerResponses = [passthrough];
    const request = makeRequest({ pathname: "/zh-CN/pricing" });
    const result = await proxy(request as never);
    expect(result).toBe(passthrough);
    expect(intlayerCalls).toHaveLength(1);
  });

  it("matcher 应排除内部资源与静态文件", () => {
    expect(config.matcher).toHaveLength(1);
    const matcher = config.matcher[0];
    expect(matcher).toContain("(?!api|api-doc|_next|_vercel|.*\\..*)");
  });

  it("matcher 应匹配普通路径与 locale 前缀路径", () => {
    const matcher = config.matcher[0];
    // Next.js 对 matcher 编译为锚定正则（^...$），模拟其语义
    const re = new RegExp(`^${matcher}$`);
    expect(re.test("/")).toBe(true);
    expect(re.test("/admin/users")).toBe(true);
    expect(re.test("/en/about")).toBe(true);
    expect(re.test("/zh-CN/dashboard")).toBe(true);
  });

  it("matcher 应拒绝 api / api-doc 近名 / _next / 静态资源路径", () => {
    const matcher = config.matcher[0];
    const re = new RegExp(`^${matcher}$`);
    expect(re.test("/api/auth")).toBe(false);
    // #74 裁定撤销：api-doc* 整段排除 locale 协商（/api-doc 自然 404、
    // /api-docs 直达文档守卫，杜绝 302 内网地址泄漏）
    expect(re.test("/api-doc")).toBe(false);
    expect(re.test("/api-docs")).toBe(false);
    expect(re.test("/_next/static/chunks/x.js")).toBe(false);
    expect(re.test("/favicon.ico")).toBe(false);
    expect(re.test("/robots.txt")).toBe(false);
  });
});

describe("proxy A-76 写入（受保护深链 → pending cookie）", () => {
  it("无会话 cookie 的 GET /zh-CN/dashboard/** → intlayer 放行响应附 pending cookie（含 query）", async () => {
    const passthrough = new FakeResponse();
    intlayerResponses = [passthrough];
    await proxy(makeRequest({ pathname: "/zh-CN/dashboard/settings/security", search: "?tab=a" }) as never);
    expect(passthrough.cookieSets).toHaveLength(1);
    const [set] = passthrough.cookieSets;
    expect(set?.name).toBe("sign-in-redirect");
    expect(decodeURIComponent(set?.value ?? "")).toBe("/zh-CN/dashboard/settings/security?tab=a");
    expect(set?.opts).toMatchObject({ httpOnly: true, path: "/", sameSite: "lax", maxAge: 600 });
  });

  it("admin 区同样记录", async () => {
    const passthrough = new FakeResponse();
    intlayerResponses = [passthrough];
    await proxy(makeRequest({ pathname: "/en/admin/users" }) as never);
    expect(decodeURIComponent(passthrough.cookieSets[0]?.value ?? "")).toBe("/en/admin/users");
  });

  it("已有会话 cookie → 不记录（可能已登录，不制造陈旧目标）", async () => {
    const passthrough = new FakeResponse();
    intlayerResponses = [passthrough];
    await proxy(makeRequest({ pathname: "/zh-CN/dashboard", cookies: { "better-auth.session_token": "x" } }) as never);
    expect(passthrough.cookieSets).toHaveLength(0);
  });

  it("https 部署的 __Secure- 前缀会话 cookie 同样命中（生产 cookie 名）", async () => {
    const passthrough = new FakeResponse();
    intlayerResponses = [passthrough];
    await proxy(
      makeRequest({
        pathname: "/zh-CN/dashboard",
        cookies: { "__Secure-better-auth.session_token": "x" },
      }) as never,
    );
    // 有会话 → 不写 pending；且 A-37 路径头注入分支应识别该 cookie
    expect(passthrough.cookieSets).toHaveLength(0);
  });

  it("非 GET / 非 locale 前缀 / 非受保护路径 → 不记录", async () => {
    const post = new FakeResponse();
    intlayerResponses = [post];
    await proxy(makeRequest({ pathname: "/zh-CN/dashboard", method: "POST" }) as never);
    expect(post.cookieSets).toHaveLength(0);

    const bare = new FakeResponse();
    intlayerResponses = [bare];
    await proxy(makeRequest({ pathname: "/dashboard" }) as never); // 无 locale：交给 intlayer 302，下轮再记
    expect(bare.cookieSets).toHaveLength(0);

    const publicPage = new FakeResponse();
    intlayerResponses = [publicPage];
    await proxy(makeRequest({ pathname: "/zh-CN/pricing" }) as never);
    expect(publicPage.cookieSets).toHaveLength(0);
  });

  it("超长目标（>2KB）→ 不记录（防 Cookie 头膨胀）", async () => {
    const passthrough = new FakeResponse();
    intlayerResponses = [passthrough];
    await proxy(makeRequest({ pathname: "/zh-CN/dashboard", search: `?x=${"y".repeat(3000)}` }) as never);
    expect(passthrough.cookieSets).toHaveLength(0);
  });
});

describe("proxy A-76 消费（登录页 rewrite 注入 redirectTo）", () => {
  it("pending 合法 → rewrite 注入 redirectTo 且删除 pending cookie", async () => {
    const target = encodeURIComponent("/zh-CN/dashboard/settings/security?tab=a");
    const result = (await proxy(
      makeRequest({ pathname: "/zh-CN/auth/sign-in", cookies: { "sign-in-redirect": target } }) as never,
    )) as FakeResponse;
    const rewriteCall = nextCalls.find((call) => call.kind === "rewrite");
    expect(rewriteCall?.url?.searchParams.get("redirectTo")).toBe("/zh-CN/dashboard/settings/security?tab=a");
    expect(result.cookieDeletes).toEqual(["sign-in-redirect"]);
    expect(intlayerCalls).toHaveLength(0); // rewrite 分支短路 intlayer
  });

  it("无 pending cookie → 原样走 intlayer（不 rewrite）", async () => {
    const passthrough = new FakeResponse();
    intlayerResponses = [passthrough];
    const result = await proxy(makeRequest({ pathname: "/zh-CN/auth/sign-in" }) as never);
    expect(result).toBe(passthrough);
    expect(nextCalls.some((call) => call.kind === "rewrite")).toBe(false);
  });

  it("调用方已显式携带 redirectTo → 不覆盖（原样 intlayer）", async () => {
    const passthrough = new FakeResponse();
    intlayerResponses = [passthrough];
    const result = await proxy(
      makeRequest({
        pathname: "/zh-CN/auth/sign-in",
        search: "?redirectTo=%2Fzh-CN%2Fadmin",
        cookies: { "sign-in-redirect": encodeURIComponent("/zh-CN/dashboard") },
      }) as never,
    );
    expect(result).toBe(passthrough);
    expect(nextCalls.some((call) => call.kind === "rewrite")).toBe(false);
  });

  it("开放重定向负例：pending 为 //evil.test、%2f%2f 编码、控制字符 → 拒绝注入，回退 intlayer", async () => {
    const passthrough = new FakeResponse();
    intlayerResponses = [passthrough];
    const result = await proxy(
      makeRequest({
        pathname: "/zh-CN/auth/sign-in",
        cookies: { "sign-in-redirect": encodeURIComponent("//evil.test/x") },
      }) as never,
    );
    expect(result).toBe(passthrough);
    expect(nextCalls.some((call) => call.kind === "rewrite")).toBe(false);

    const passthrough2 = new FakeResponse();
    intlayerResponses = [passthrough2];
    await proxy(
      makeRequest({
        pathname: "/zh-CN/auth/sign-in",
        cookies: { "sign-in-redirect": "%2f%2fevil.test%2fx" },
      }) as never,
    );
    expect(nextCalls.some((call) => call.kind === "rewrite")).toBe(false);

    const passthrough3 = new FakeResponse();
    intlayerResponses = [passthrough3];
    await proxy(
      makeRequest({
        pathname: "/zh-CN/auth/sign-in",
        cookies: { "sign-in-redirect": "%2Fzh-CN%2Fdashboard%0D%0ASet-Cookie%3A%20a%3Db" },
      }) as never,
    );
    expect(nextCalls.some((call) => call.kind === "rewrite")).toBe(false);
  });

  it("pending 为畸形 percent-encoding（decode 抛错）→ 拒绝注入，回退 intlayer", async () => {
    const passthrough = new FakeResponse();
    intlayerResponses = [passthrough];
    const result = await proxy(
      makeRequest({
        pathname: "/zh-CN/auth/sign-in",
        cookies: { "sign-in-redirect": "%zz%41" },
      }) as never,
    );
    expect(result).toBe(passthrough);
    expect(nextCalls.some((call) => call.kind === "rewrite")).toBe(false);
  });

  it("pending 为空值 → 不 rewrite", async () => {
    const passthrough = new FakeResponse();
    intlayerResponses = [passthrough];
    const result = await proxy(
      makeRequest({ pathname: "/zh-CN/auth/sign-in", cookies: { "sign-in-redirect": "" } }) as never,
    );
    expect(result).toBe(passthrough);
  });
});

describe("proxy A-37 路径头注入（受保护页 x-request-pathname）", () => {
  it("GET /zh-CN/dashboard + 会话 cookie → next() 注入 x-request-pathname，不经 intlayer", async () => {
    const result = await proxy(
      makeRequest({ pathname: "/zh-CN/dashboard", cookies: { "better-auth.session_token": "tok" } }) as never,
    );
    expect(intlayerCalls).toHaveLength(0);
    expect(result).toBeInstanceOf(FakeResponse);
    expect((result as FakeResponse).requestHeaders?.get("x-request-pathname")).toBe("/zh-CN/dashboard");
  });

  it("admin 面同样注入（含二级路径）", async () => {
    const result = await proxy(
      makeRequest({ pathname: "/en/admin/users", cookies: { "better-auth.session_token": "tok" } }) as never,
    );
    expect((result as FakeResponse).requestHeaders?.get("x-request-pathname")).toBe("/en/admin/users");
  });

  it("无会话 cookie（必被布局踢登录页）→ 走原 intlayer 通道，不注入", async () => {
    const passthrough = new FakeResponse();
    intlayerResponses = [passthrough];
    const result = await proxy(makeRequest({ pathname: "/zh-CN/dashboard" }) as never);
    expect(result).toBe(passthrough);
    expect(intlayerCalls).toHaveLength(1);
  });

  it("非受保护路径 / 非 GET → 不注入", async () => {
    const passthrough = new FakeResponse();
    intlayerResponses = [passthrough, passthrough];
    await proxy(makeRequest({ pathname: "/zh-CN/pricing", cookies: { "better-auth.session_token": "tok" } }) as never);
    await proxy(
      makeRequest({
        pathname: "/zh-CN/dashboard",
        method: "POST",
        cookies: { "better-auth.session_token": "tok" },
      }) as never,
    );
    expect(intlayerCalls).toHaveLength(2);
    expect(passthrough.requestHeaders).toBeNull();
  });
});

describe("cp#181 旧 APP 账号入口 308", () => {
  it("列表带 locale 与 query → 308 到统一用户页并映射筛选", async () => {
    await proxy(
      makeRequest({
        pathname: "/zh-CN/admin/app-accounts",
        search: "?q=alice&from=2026-11-01&to=2026-11-27",
      }) as never,
    );
    expect(redirects).toHaveLength(1);
    expect(redirects[0]?.status).toBe(308);
    expect(redirects[0]?.url.pathname).toBe("/zh-CN/admin/users");
    expect(redirects[0]?.url.searchParams.get("kind")).toBe("app");
    expect(redirects[0]?.url.searchParams.get("search")).toBe("alice");
    expect(redirects[0]?.url.searchParams.get("createdFrom")).toBe("2026-11-01");
  });

  it("详情路由保留（不 308），交由原 APP 详情页渲染", async () => {
    const passthrough = new FakeResponse();
    intlayerResponses = [passthrough];
    const result = await proxy(makeRequest({ pathname: "/zh-CN/admin/app-accounts/acc_1" }) as never);
    expect(result).toBe(passthrough);
    expect(redirects).toHaveLength(0);
  });
});
