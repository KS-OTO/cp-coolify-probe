/**
 * E2E 负向路径：近名收敛与未命中 404 语义（issue #74）
 *
 * 用户故事：作为安全审计者，我希望「近名/拼错路径」不会以 200 状态码
 * 泄漏应用兜底页（内容探测面收敛），且未命中路径返回语义正确的 404。
 *
 * 验证三类边界：
 * - 未命中矩阵（/api-docx、/openapi.jso、/foo.bar、/zzz.txt 等，
 *   即 proxy matcher 排除的「api* 前缀」与「带点」单段路径）→ 404
 *   （修复前：命中 `[locale]` 动态段 + locale 兜底 → 200 首页兜底页）
 * - /api-doc（单数近名）→ 404（#74 裁定撤销：不做近名矫正）；唯一确定入口
 *   /api-docs → 307 → /api/rpc/docs（Scalar UI），目标路径上守卫语义自然复用：
 *   匿名 307 登录页 / 非管理员 403 / 管理员 200
 * - 回归锁定：/api-docs/extra 保持 404、/openapi.json 双语义
 *   （匿名程序化 401 / 匿名浏览器 307 / 管理员 200）、locale 协商
 *   307 与 /zh-CN/zzz 404 语义不变
 *
 * 前置：服务已启动且完成 seed（管理员凭据经环境注入，与 seed 同源）。
 */
import { describe, it, expect, beforeAll } from "bun:test";

/** 环境闸门（W8·A-53 收集安全）：本地缺服务/库 → 显式 skip；CI 缺失 → 硬失败 */
const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

import { e2eGate, signIn } from "./helpers";

const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? process.env.ADMIN_EMAIL ?? "admin@local.dev";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? process.env.ADMIN_PASSWORD ?? "Admin12345!";

/** 浏览器语义 Accept（api-docs 守卫以此区分 307 登录页 / 401 JSON） */
const BROWSER_ACCEPT = "text/html";

/**
 * 品牌 404 内容标记（NotFoundContent 渲染的标题 id）。
 *
 * 完整 SSR 的 404（未匹配路由）以真实 DOM 属性出现；渲染期中断的 404
 * （与既有页面级 notFound 同模式：`__next_error__` 壳 + RSC flight 载荷，
 * 浏览器端水合恢复渲染）则出现在转义后的 flight JSON 中——两者均可用
 * 子串匹配断言「404 响应携带品牌 404 内容」。
 */
const NOT_FOUND_MARKER = "not-found-title";

/** 404 响应的 noindex 元标记（搜索引擎不得索引错误页） */
const NOINDEX_MARKER = 'content="noindex"';

/** 完整 SSR 404 的 DOM 标记（真实标签属性，仅未匹配路由的 404 满足） */
const NOT_FOUND_DOM_MARKER = /id="not-found-title"/;

async function adminCookie(): Promise<string> {
  // 模块级缓存：better-auth 对 sign-in 有速率限制，一个测试文件运行期仅登录一次。
  // 429 感知（helpers.signIn）：全量套件多 spec 共享同源 /sign-in 限流桶
  // （3 次/10s）——裸登录在全量并发窗口内会 429 炸掉本文件全部管理员用例
  if (cachedAdminCookie) return cachedAdminCookie;
  const res = await signIn(ADMIN_EMAIL, ADMIN_PASSWORD);
  expect(res.status).toBe(200);
  cachedAdminCookie = res.cookie;
  return cachedAdminCookie;
}
let cachedAdminCookie: string | null = null;

beforeAll(async () => {
  if (!E.ready) return;
  const res = await Bun.fetch(`${BASE_URL}/api/health`);
  if (res.status !== 200) throw new Error(`Server not healthy: ${res.status}`);
});

describeE2E("E2E 负向路径：近名收敛与未命中 404 语义", () => {
  it("未命中矩阵（api* 前缀 / 带点单段路径）匿名与管理员均 → 404 + NotFoundContent", async () => {
    const cookie = await adminCookie();
    const missed = ["/api-docx", "/openapi.jso", "/foo.bar", "/zzz.txt", "/apispec", "/api-keys.json"];
    for (const path of missed) {
      for (const headers of [{ Accept: BROWSER_ACCEPT }, { Accept: BROWSER_ACCEPT, cookie }]) {
        const res = await Bun.fetch(`${BASE_URL}${path}`, {
          redirect: "manual",
          headers,
        });
        expect(res.status).toBe(404);
        const body = await res.text();
        expect(body.includes(NOT_FOUND_MARKER)).toBe(true);
        expect(body.includes(NOINDEX_MARKER)).toBe(true);
      }
    }
  });

  it("/api-doc 近名路径 → 404 且无 Location 跳转（#74 裁定撤销：不做近名矫正，杜绝 locale 302 内网地址泄漏）", async () => {
    const cookie = await adminCookie();
    for (const headers of [{ Accept: BROWSER_ACCEPT }, { Accept: BROWSER_ACCEPT, cookie }]) {
      const res = await Bun.fetch(`${BASE_URL}/api-doc`, {
        redirect: "manual",
        headers,
      });
      expect(res.status).toBe(404);
      // 关键回归：近名路径不得产生任何跳转（此前的 locale 302 会泄漏
      // 0.0.0.0:3000 内网监听地址）
      expect(res.headers.get("location")).toBeNull();
    }

    // 唯一确定入口 /api-docs：管理员 307 → /api/rpc/docs（Scalar 文档页，
    // W11 Reference 插件后 UI 服务于该路径），最终 200 渲染 api-reference
    const docs = await Bun.fetch(`${BASE_URL}/api-docs`, {
      redirect: "manual",
      headers: { Accept: BROWSER_ACCEPT, cookie },
    });
    expect(docs.status).toBe(307);
    expect(docs.headers.get("location")).toBe("/api/rpc/docs");

    const scalar = await Bun.fetch(`${BASE_URL}/api/rpc/docs`, {
      redirect: "manual",
      headers: { Accept: BROWSER_ACCEPT, cookie },
    });
    expect(scalar.status).toBe(200);
    expect(await scalar.text()).toContain("api-reference");
  });

  it("回归锁定：/api-docs/extra 保持 404（匿名与管理员）", async () => {
    const cookie = await adminCookie();
    for (const headers of [{ Accept: BROWSER_ACCEPT }, { Accept: BROWSER_ACCEPT, cookie }]) {
      const res = await Bun.fetch(`${BASE_URL}/api-docs/extra`, {
        redirect: "manual",
        headers,
      });
      expect(res.status).toBe(404);
    }
  });

  it("回归锁定：/openapi.json 双语义（匿名程序化 401 / 匿名浏览器 307 / 管理员 200）", async () => {
    const programmatic = await Bun.fetch(`${BASE_URL}/openapi.json`, {
      redirect: "manual",
    });
    expect(programmatic.status).toBe(401);

    const browser = await Bun.fetch(`${BASE_URL}/openapi.json`, {
      redirect: "manual",
      headers: { Accept: BROWSER_ACCEPT },
    });
    expect(browser.status).toBe(307);
    expect(browser.headers.get("location")).toContain("/zh-CN/auth/sign-in");

    const cookie = await adminCookie();
    const admin = await Bun.fetch(`${BASE_URL}/openapi.json`, { headers: { cookie } });
    expect(admin.status).toBe(200);
    const body = (await admin.json()) as { openapi?: string };
    expect(body.openapi).toMatch(/^3\.2/); // #116 起 oRPC 生成器输出 3.2
  });

  it("回归锁定：locale 协商 307 与 /zh-CN/zzz 404 语义不变", async () => {
    const negotiated = await Bun.fetch(`${BASE_URL}/zzz-negotiate-check`, {
      redirect: "manual",
      headers: { Accept: BROWSER_ACCEPT },
    });
    expect(negotiated.status).toBe(307);
    expect(negotiated.headers.get("location")).toContain("/zh-CN/zzz-negotiate-check");

    const localized = await Bun.fetch(`${BASE_URL}/zh-CN/zzz-negotiate-check`, {
      redirect: "manual",
      headers: { Accept: BROWSER_ACCEPT },
    });
    expect(localized.status).toBe(404);
    const body = await localized.text();
    // 未匹配路由的 404 为完整 SSR（含 noindex 与真实 DOM 标记）
    expect(NOT_FOUND_DOM_MARKER.test(body)).toBe(true);
    expect(body.includes(NOINDEX_MARKER)).toBe(true);
  });
});
