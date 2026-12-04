import { describe, expect, it } from "bun:test";

import { SESSION_COOKIE_BASE, hasSessionCookie, cookieHeaderHasSession, sessionCookieName } from "./session-cookie";

describe("session-cookie（better-auth 1.7.14 cookie 名）", () => {
  it("https baseURL → __Secure- 前缀（官方 secureCookiePrefix 行为）", () => {
    expect(sessionCookieName("https://app.example.com")).toBe(`__Secure-${SESSION_COOKIE_BASE}`);
    expect(sessionCookieName("http://localhost:3000")).toBe(SESSION_COOKIE_BASE);
  });

  it("存在性判定同时接受两种名（http/https 混跑不漏判）", () => {
    const cookies = (names: string[]) => ({ has: (name: string) => names.includes(name) });
    expect(hasSessionCookie(cookies([SESSION_COOKIE_BASE]), "https://app.example.com")).toBe(true);
    expect(hasSessionCookie(cookies([`__Secure-${SESSION_COOKIE_BASE}`]), "http://localhost")).toBe(true);
    expect(hasSessionCookie(cookies([]), "https://app.example.com")).toBe(false);
  });

  it("Cookie 头字符串判定覆盖前缀形态（E2E 基座）", () => {
    expect(cookieHeaderHasSession(`a=1; __Secure-${SESSION_COOKIE_BASE}=tok`)).toBe(true);
    expect(cookieHeaderHasSession(`${SESSION_COOKIE_BASE}=tok`)).toBe(true);
    expect(cookieHeaderHasSession("other=1")).toBe(false);
    expect(cookieHeaderHasSession(null)).toBe(false);
  });
});
