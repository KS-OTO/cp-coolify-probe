/**
 * 1:1 界面回归测试共享基座（2026-11-25 全覆盖轮）。
 *
 * 与既有 `helpers.ts` 的分工：
 * - `helpers.ts` 负责会话获取与登录限流闸门（`apiSignInCookies`/`waitForSignInSlot`）；
 * - 本文件只做「以管理员身份打开某页 + 统一命名 + 断言小工具」，不复制会话逻辑。
 *
 * 目标环境：默认本机 `http://localhost:3100`；`E2E_BASE_URL` 指向线上 d1 时，
 * 数据库断言必须同时提供 `E2E_DATABASE_URL`（localhost 隧道），否则 `withE2ESql` 会拒绝。
 */
import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";

import { withE2ESql } from "../shared/e2e-db";
import { apiSignInCookies, waitForSignInSlot, type StoredCookie } from "./helpers";

/** 被测站基址（与 playwright.config.ts 同源口径）。 */
export const UI_BASE = process.env.E2E_BASE_URL ?? "http://localhost:3100";

/** 管理员账号（CI/线上由环境变量注入，禁止在仓库里写死线上口令）。 */
export const UI_ADMIN_EMAIL =
  process.env.E2E_ADMIN_EMAIL ?? process.env.ADMIN_EMAIL ?? "admin@local.dev";
export const UI_ADMIN_PASSWORD =
  process.env.E2E_ADMIN_PASSWORD ?? process.env.ADMIN_PASSWORD ?? "ChangeMe123!";

/** 本次运行的实体命名空间前缀（清理与断言都用它精确定位）。 */
export const UI_RUN_ID = process.env.E2E_RUN_ID ?? `ui-${Date.now().toString(36)}`;

/**
 * 生成带运行命名空间的实体名。
 *
 * @param tag - 实体语义标签（如 `user`、`role`）
 * @returns `e2e-<runId>-<tag>-<时间后缀>`，同一 run 内可直接 `startsWith` 匹配
 */
export function uiName(tag: string): string {
  return `e2e-${UI_RUN_ID}-${tag}-${Date.now().toString(36).slice(-5)}`;
}

/** 本次运行所有实体统一邮箱域（与 e2e-env.ts 的 `@e2e.test` 口径一致）。 */
export const UI_EMAIL_DOMAIN = "@e2e.test";

/** 进程内缓存的会话（见 `adminCookies` 的限流说明）。 */
let cachedAdminCookies: Promise<StoredCookie[]> | undefined;

/**
 * 取管理员会话 Cookie（经 better-auth API，套件级一次）。
 *
 * @param browser - Playwright Browser
 * @returns 可直接 `addCookies` 的会话 Cookie
 */
export async function adminCookies(browser: Browser): Promise<StoredCookie[]> {
  // 进程内复用同一份会话：better-auth 登录 3 次/10s 限流，逐个用例重登会吃到 429，
  // 表现为「空 Cookie → 后续所有用例都看到登录页」的级联假红。
  cachedAdminCookies ??= apiSignInCookies(browser, UI_BASE, UI_ADMIN_EMAIL, UI_ADMIN_PASSWORD);
  try {
    return await cachedAdminCookies;
  } catch (error) {
    // 失败不缓存，下一个用例可重试（限流/瞬时网络问题不应毒化整轮）。
    cachedAdminCookies = undefined;
    throw error;
  }
}

/**
 * 等 React 水化完成。
 *
 * 水化前只有 SSR 出来的 DOM：受控输入会把键入回滚成空串，表单提交会退化成原生
 * GET 提交（口令出现在 URL 查询串里）。UI 用例在键入/点击前必须先过这一关。
 *
 * 判定依据是 React 挂到节点上的 `__reactProps$*` 内部属性：给 `selector` 就检查该
 * 节点，不给就检查整页任意节点（无表单的页面，如验证邮箱/结果页，同样适用）。
 *
 * @param page - 页面
 * @param selector - 可选：用于判定水化的元素选择器
 */
export async function waitForHydration(page: Page, selector?: string): Promise<void> {
  await page.waitForFunction(
    (sel?: string) => {
      const candidates: Element[] = sel
        ? Array.from(document.querySelectorAll(sel))
        : Array.from(document.body.querySelectorAll("*"));
      return candidates.some((element) =>
        Object.keys(element).some((key) => key.startsWith("__reactProps$")),
      );
    },
    selector,
    { timeout: 20_000 },
  );
}

/**
 * 打开站内页面并等待水化完成。
 *
 * @param page - 页面
 * @param path - 站内路径（以 `/` 开头）
 */
export async function gotoHydrated(page: Page, path: string): Promise<void> {
  await page.goto(`${UI_BASE}${path}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await waitForHydration(page);
}

/**
 * 用既有会话打开一个页面（独立 context，避免用例间相互跳转污染）。
 *
 * @param browser - Playwright Browser
 * @param cookies - `adminCookies()` 返回值
 * @param path - 站内路径（以 `/` 开头）
 * @returns 页面与关闭函数
 */
export async function openAs(
  browser: Browser,
  cookies: StoredCookie[],
  path: string,
): Promise<{ page: Page; context: BrowserContext; close: () => Promise<void> }> {
  const context = await browser.newContext();
  await context.addCookies(cookies);
  const page = await context.newPage();
  await page.goto(`${UI_BASE}${path}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  return { page, context, close: () => context.close() };
}

/**
 * 断言页面出现某段文字（忽略精确匹配，取首个可见节点）。
 *
 * @param page - 页面
 * @param text - 文案或正则
 * @param timeout - 超时毫秒
 */
export async function expectText(
  page: Page,
  text: string | RegExp,
  timeout = 15_000,
): Promise<void> {
  await expect(page.getByText(text).first()).toBeVisible({ timeout });
}

/**
 * 在表单里按 label 文案填写输入框（label 关联 / aria-label 均命中）。
 *
 * @param page - 页面
 * @param label - 可见标签文案
 * @param value - 输入值
 */
export async function fillByLabel(
  page: Page,
  label: string | RegExp,
  value: string,
): Promise<void> {
  await page.getByLabel(label).first().fill(value);
}

/**
 * 等待一次登录限流槽位（UI 触发登录前调用，避免 better-auth 3 次/10s 假红）。
 */
export async function reserveSignInSlot(): Promise<void> {
  await waitForSignInSlot();
}

export { withE2ESql };
