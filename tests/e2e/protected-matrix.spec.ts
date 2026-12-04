/**
 * E2E issue #72 · 场景「匿名直访受保护页矩阵」（P0 鉴权与受保护边界）
 *
 * 用户故事：作为未登录访客，直接输入任意受保护页 URL（dashboard / admin 各代表页），
 * 必须被统一重定向到当前语言的登录页，后台内容一个字节都不可见。
 *
 * 现状语义（2026-09-16 在 main 构建上核实）：
 * - 带语言前缀的受保护路径 → 307 重定向 `/{locale}/auth/sign-in`（locale 保留，
 *   由 dashboard/admin 布局守卫产生——见 src/app/[locale]/dashboard/layout.tsx）
 * - 无前缀路径 → 307 先收敛语言（intlayerProxy prefix-all，按默认语言/Accept-Language），
 *   第二跳才到登录页——此处逐跳断言，不 follow redirect
 *
 * 边界说明：仅断言精确路径语义；近名路径（/api-doc 等）的 404 语义归 #74，不在本用例范围。
 */
import { describe, it, expect, beforeAll } from "bun:test";

/** 环境闸门（W8·A-53 收集安全）：本地缺服务/库 → 显式 skip；CI 缺失 → 硬失败 */
const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

import { e2eGate, e2eFetch } from "./helpers";

/** 受保护页矩阵（issue 72：dashboard / dashboard/* / admin/* 各取代表页） */
const PROTECTED_PATHS = [
  "/dashboard",
  "/dashboard/settings/account",
  "/dashboard/settings/api-keys",
  "/admin",
  "/admin/users",
  "/admin/system",
] as const;

/** 三语 locale（与 src/lib/i18n/locales.ts 白名单一致） */
const LOCALES = ["zh-CN", "zh-HK", "en"] as const;

beforeAll(async () => {
  if (!E.ready) return;
  const health = await e2eFetch("/api/health");
  if (health.status !== 200) throw new Error(`Server not healthy: ${health.status}`);
});

describeE2E("E2E #72 匿名直访受保护页矩阵", () => {
  it("带语言前缀：三语 × 六个受保护页 → 307 到同语言登录页（locale 保留）", async () => {
    for (const locale of LOCALES) {
      for (const path of PROTECTED_PATHS) {
        const res = await e2eFetch(`/${locale}${path}`, {
          headers: { Accept: "text/html" },
        });
        expect(res.status).toBe(307);
        expect(res.headers.get("location")).toBe(`/${locale}/auth/sign-in`);
      }
    }
  });

  it("无前缀 /dashboard：先 307 收敛语言，第二跳 307 到登录页", async () => {
    const first = await e2eFetch("/dashboard", { headers: { Accept: "text/html" } });
    expect(first.status).toBe(307);
    const firstLocation = first.headers.get("location") ?? "";
    // 语言收敛目标必须在白名单内（默认 zh-CN；显式断言避免语言跳变回归）
    expect(LOCALES.some((l) => firstLocation === `/${l}/dashboard`)).toBe(true);

    const second = await e2eFetch(firstLocation, { headers: { Accept: "text/html" } });
    expect(second.status).toBe(307);
    expect(second.headers.get("location")).toBe(`${firstLocation.replace("/dashboard", "")}/auth/sign-in`);
  });

  it("无前缀 /admin：先 307 收敛语言，第二跳 307 到登录页", async () => {
    const first = await e2eFetch("/admin", { headers: { Accept: "text/html" } });
    expect(first.status).toBe(307);
    const firstLocation = first.headers.get("location") ?? "";
    expect(LOCALES.some((l) => firstLocation === `/${l}/admin`)).toBe(true);

    const second = await e2eFetch(firstLocation, { headers: { Accept: "text/html" } });
    expect(second.status).toBe(307);
    expect(second.headers.get("location")).toBe(`${firstLocation.replace("/admin", "")}/auth/sign-in`);
  });

  it("登录页本体匿名可达（重定向链终点不为空）", async () => {
    const res = await e2eFetch("/zh-CN/auth/sign-in", { headers: { Accept: "text/html" } });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Open Template Base");
  });
});
