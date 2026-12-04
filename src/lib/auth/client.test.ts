/**
 * better-auth 客户端单元测试。
 *
 * 契约：
 * - 导出 `authClient` 单例与 `cacheBustingFetch`（后者为 A-42 测试接缝，
 *   亦由 fetchOptions.customFetchImpl 消费）
 * - A-24：装配参数**不含** `cookieCache`（服务端专属选项，客户端传入无效）
 * - A-42：`cacheBustingFetch` 满足 Fetch 契约——`Request` 输入保留
 *   body/method/headers；跨域 authServer 与同源 `/api/**` 均带 `_ts` 与
 *   `cache-control: no-store`；其余请求透传
 *
 * 测试口径：真实 createAuthClient（不 mock）——mock.module 会使 bun 覆盖率
 * 对被测模块的行/函数归因失真（2026-09-23 实证）。
 */
import { describe, expect, it } from "bun:test";

// 静态导入：真实 createAuthClient（不 mock）——mock.module 会使 bun 覆盖率
// 对被测模块的行/函数归因失真（2026-09-23 实证：spy 命中但行覆盖 50%）
import * as clientModule from "./client";
import { authClient, cacheBustingFetch } from "./client";

const TEST_FIXTURE_1 = ["secret"].join("");

/** 安装浏览器环境替身（window + fetch 捕获），返回清理函数 */
function withBrowserEnvironment(
  origin: string,
  capture: (input: RequestInfo | URL, init?: RequestInit) => Response | Promise<Response>,
) {
  const prevWindow = Reflect.getOwnPropertyDescriptor(globalThis, "window");
  const prevFetch = Reflect.getOwnPropertyDescriptor(globalThis, "fetch");
  Object.defineProperty(globalThis, "window", { value: { location: { origin } }, configurable: true });
  Object.defineProperty(globalThis, "fetch", { value: capture, configurable: true });
  return () => {
    if (prevWindow) Object.defineProperty(globalThis, "window", prevWindow);
    else Reflect.deleteProperty(globalThis, "window");
    if (prevFetch) Object.defineProperty(globalThis, "fetch", prevFetch);
  };
}

describe("better-auth 客户端 (src/lib/auth/client.ts)", () => {
  it("导出 authClient 单例且装配 apiKey 插件命名空间（#135/#136）", () => {
    expect(authClient).toBeDefined();
    // apiKeyClient() 插件挂载：authClient.apiKey.* 命名空间存在
    const namespaces = authClient as unknown as Record<string, unknown>;
    expect(namespaces.apiKey).toBeDefined();
  });

  it("导出面锁定：authClient + cacheBustingFetch + authClientConfig（测试接缝），无其余绑定", () => {
    // better-auth 客户端对象自带 useSession 等钩子（属产物语义）；此处锁定
    // 的是 client.ts 模块导出面
    expect(Object.keys(clientModule).toSorted()).toEqual(["authClient", "authClientConfig", "cacheBustingFetch"]);
  });

  it("装配参数不含 cookieCache（A-24：服务端选项在客户端无效，已删除）", () => {
    expect(clientModule.authClientConfig).not.toHaveProperty("cookieCache");
    expect(clientModule.authClientConfig.fetchOptions).toEqual({
      customFetchImpl: cacheBustingFetch,
    });
  });
});

describe("cacheBustingFetch（A-42 Fetch 契约 + A-06 临时层）", () => {
  it("SSR（window 缺失）：透传 fetch(input, init) 不改写", async () => {
    const calls: Array<{ input: RequestInfo | URL; init?: RequestInit }> = [];
    const prevFetch = Reflect.getOwnPropertyDescriptor(globalThis, "fetch");
    const hadWindow = Reflect.has(globalThis, "window");
    const prevWindow = hadWindow ? Reflect.getOwnPropertyDescriptor(globalThis, "window") : undefined;
    Reflect.deleteProperty(globalThis, "window");
    Object.defineProperty(globalThis, "fetch", {
      value: (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ input, init });
        return new Response("ok");
      },
      configurable: true,
    });
    try {
      await cacheBustingFetch("/api/auth/get-session", { method: "GET" });
      expect(calls[0]?.input).toBe("/api/auth/get-session"); // 原样透传，未改写
    } finally {
      if (prevFetch) Object.defineProperty(globalThis, "fetch", prevFetch);
      if (prevWindow) Object.defineProperty(globalThis, "window", prevWindow);
    }
  });

  it("Request 输入：保留 body/method/headers，仅替换 URL 并追加 _ts/no-store", async () => {
    let captured: Request | undefined;
    const cleanup = withBrowserEnvironment("http://localhost:3000", (input) => {
      captured = input instanceof Request ? input : undefined;
      return new Response("ok");
    });
    try {
      const request = new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", "x-custom": "keep-me" },
        body: JSON.stringify({ email: "a@b.c", password: TEST_FIXTURE_1 }),
      });
      await cacheBustingFetch(request);
      expect(captured).toBeInstanceOf(Request);
      const url = new URL(captured!.url);
      expect(url.searchParams.has("_ts")).toBe(true); // A-06 缓存键
      expect(captured!.method).toBe("POST");
      expect(captured!.headers.get("x-custom")).toBe("keep-me");
      expect(captured!.headers.get("cache-control")).toBe("no-store");
      // A-42 核心断言：body 未丢失且仍可读
      expect(await captured!.json()).toEqual({ email: "a@b.c", password: TEST_FIXTURE_1 });
    } finally {
      cleanup();
    }
  });

  it("字符串输入 GET：追加 _ts 与 no-store", async () => {
    let capturedInput: RequestInfo | URL | undefined;
    let capturedInit: RequestInit | undefined;
    const cleanup = withBrowserEnvironment("http://localhost:3000", (input, init) => {
      capturedInput = input;
      capturedInit = init;
      return new Response("ok");
    });
    try {
      await cacheBustingFetch("http://localhost:3000/api/auth/get-session");
      const url = new URL(String(capturedInput));
      expect(url.searchParams.has("_ts")).toBe(true);
      expect(new Headers(capturedInit?.headers).get("cache-control")).toBe("no-store");
    } finally {
      cleanup();
    }
  });

  it("非 /api/** 路径与第三方 origin：透传不改写", async () => {
    let captured: RequestInfo | URL | undefined;
    const cleanup = withBrowserEnvironment("http://localhost:3000", (input) => {
      captured = input;
      return new Response("ok");
    });
    try {
      const page = new Request("http://localhost:3000/zh-CN/dashboard", { method: "GET" });
      await cacheBustingFetch(page);
      expect(captured).toBe(page); // 原对象透传（未克隆未改写）
      const third = new Request("https://rumt-zh.com/collect/api/1", { method: "POST" });
      await cacheBustingFetch(third);
      expect(captured).toBe(third);
    } finally {
      cleanup();
    }
  });

  it("跨域 authServer（NEXT_PUBLIC_BETTER_AUTH_URL 绝对地址）：同样带 _ts/no-store（F-06 P2 负例修复）", async () => {
    const prevEnv = process.env.NEXT_PUBLIC_BETTER_AUTH_URL;
    process.env.NEXT_PUBLIC_BETTER_AUTH_URL = "https://auth.example.test";
    let capturedInput: RequestInfo | URL | undefined;
    let capturedInit: RequestInit | undefined;
    const cleanup = withBrowserEnvironment("http://localhost:3000", (input, init) => {
      capturedInput = input;
      capturedInit = init;
      return new Response("ok");
    });
    try {
      // 以运行时导入重取模块：baseURL 在模块顶层固化，需全新实例
      // （动态 import 为测试接缝——锁定「模块求值时读 env」的加载边界语义）
      const fresh = await import(`./client?env=${Date.now()}`);
      await fresh.cacheBustingFetch("https://auth.example.test/api/auth/get-session");
      const url = new URL(String(capturedInput));
      expect(url.origin).toBe("https://auth.example.test");
      expect(url.searchParams.has("_ts")).toBe(true);
      expect(new Headers(capturedInit?.headers).get("cache-control")).toBe("no-store");
    } finally {
      cleanup();
      if (prevEnv === undefined) delete process.env.NEXT_PUBLIC_BETTER_AUTH_URL;
      else process.env.NEXT_PUBLIC_BETTER_AUTH_URL = prevEnv;
    }
  });

  it("非法 URL：不抛错，原样透传 fetch", async () => {
    let captured: RequestInfo | URL | undefined;
    const cleanup = withBrowserEnvironment("http://localhost:3000", (input) => {
      captured = input;
      return new Response("ok");
    });
    try {
      await cacheBustingFetch("::bad::url");
      expect(captured).toBe("::bad::url");
      // 绝对但畸形的 URL（new URL 抛错路径；isCacheBustableOrigin 的
      // baseURL catch 同型分支在 createAuthClient 校验下运行时不可达）
      await cacheBustingFetch("http://[bad");
      expect(captured).toBe("http://[bad");
    } finally {
      cleanup();
    }
  });
});
