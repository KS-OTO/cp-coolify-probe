import { describe, expect, it } from "bun:test";

import { readHookPath } from "./hook-path";

describe("readHookPath（1.7.14 databaseHooks 端点路径解析）", () => {
  it("context.path 优先（端点定义路径，不含 basePath）", () => {
    expect(readHookPath({ path: "/magic-link/verify" })).toBe("/magic-link/verify");
  });

  it("path 缺失时回退 request.url 的 pathname", () => {
    expect(readHookPath({ request: { url: "https://app.test/api/auth/sign-in/social?x=1" } })).toBe(
      "/api/auth/sign-in/social",
    );
  });

  it("空字符串 path 视为缺失，继续回退 request.url", () => {
    expect(readHookPath({ path: "", request: { url: "https://app.test/api/auth/callback/casdoor" } })).toBe(
      "/api/auth/callback/casdoor",
    );
  });

  it("非字符串 path（异常形状）回退 request.url", () => {
    expect(readHookPath({ path: 42, request: { url: "https://app.test/x" } })).toBe("/x");
  });

  it("两者皆缺失 → null", () => {
    expect(readHookPath({})).toBeNull();
    expect(readHookPath(null)).toBeNull();
    expect(readHookPath(undefined)).toBeNull();
    expect(readHookPath({ request: null })).toBeNull();
  });

  it("畸形 URL → null（不抛错）", () => {
    expect(readHookPath({ request: { url: "not a url" } })).toBeNull();
  });

  it("request.url 非字符串（异常形状）→ null", () => {
    expect(readHookPath({ request: { url: 42 } })).toBeNull();
  });

  it("context 为非对象（防御性窄化）→ null", () => {
    expect(readHookPath("magic-link/verify")).toBeNull();
    expect(readHookPath(0)).toBeNull();
  });
});
