import { hashPassword } from "better-auth/crypto";

import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import postgres from "postgres";

import { deleteE2EUser as deleteE2EUserUnified, insertE2EUserDirect } from "../shared/e2e-db";

/** storageState Cookie 类型（apiSignInCookies 返回值元素） */
export type StoredCookie = Awaited<ReturnType<BrowserContext["storageState"]>>["cookies"][number];

/** better-auth 内置登录特殊限流：/sign-in* 路径 3 次 / 10s（不受全局 rateLimit 影响） */
const SIGN_IN_RATE_WINDOW_MS = 10_000;
const SIGN_IN_RATE_MAX = 3;
const signInTimestamps: number[] = [];

/** 等待指定毫秒（Promise.withResolvers，避免 executor 嵌套）。 */
function sleep(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}

/**
 * 登录限流闸门：better-auth 对 /sign-in* 路径内置「3 次 / 10s」特殊规则，
 * 且内存存储为固定窗口（计数仅在出现 ≥10s 间隔后复位）——同一套件多用例
 * 快速连续登录会在第 4 次起持续 429。本闸门镜像服务端语义：连续第 3 次
 * 后强制等待到间隔超窗，保证服务端计数先复位再发起下一次登录。
 */
async function gateSignInRateLimit(): Promise<void> {
  for (;;) {
    const now = Date.now();
    const last = signInTimestamps.at(-1);
    if (last !== undefined && now - last >= SIGN_IN_RATE_WINDOW_MS) {
      // 间隔已超窗：服务端固定窗口计数复位，清空本地镜像
      signInTimestamps.length = 0;
    }
    if (signInTimestamps.length < SIGN_IN_RATE_MAX) {
      signInTimestamps.push(now);
      return;
    }
    const waitMs = SIGN_IN_RATE_WINDOW_MS - (now - (last as number)) + 500;
    await sleep(waitMs);
  }
}

/**
 * 为 UI 触发的登录/魔法链接请求预留限流槽位（与服务端 3 次/10s 对齐）。
 *
 * 跨 spec 文件共享同一服务端 IP 计数，模块内镜像只能覆盖本文件；
 * 因此 apiSignInCookies 额外对 429 做等待重试，UI 用例在提交前调用本函数。
 */
export async function waitForSignInSlot(): Promise<void> {
  await gateSignInRateLimit();
}

/**
 * 经 Better Auth 原生 API 登录并返回会话 Cookie（套件级登录一次，避免
 * 同一 IP 登录限流造成伪失败；调用方经 addCookies 注入会话）。
 *
 * @param browser - Playwright Browser fixture
 * @param baseURL - 被测服务地址（如 http://localhost:3200）
 * @param email - 登录邮箱
 * @param password - 登录密码
 * @returns 会话 Cookie 列表
 */
export async function apiSignInCookies(
  browser: Browser,
  baseURL: string,
  email: string,
  password: string,
): Promise<StoredCookie[]> {
  const context = await browser.newContext();
  try {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await gateSignInRateLimit();
      const response = await context.request.post(`${baseURL}/api/auth/sign-in/email`, {
        data: { email, password },
        headers: { origin: new URL(baseURL).origin },
        timeout: 30_000,
      });
      if (response.status() === 429) {
        // 跨 spec 文件的服务端计数无法由模块镜像完全预测：等待窗口后再试
        await sleep(SIGN_IN_RATE_WINDOW_MS + 500);
        continue;
      }
      expect([200, 302, 303], `API 登录失败: ${response.status()}`).toContain(response.status());
      return (await context.storageState()).cookies;
    }
    throw new Error("API 登录持续 429（限流窗口未能复位）");
  } finally {
    await context.close();
  }
}

/**
 * E2E 用户种子与清理——W8 去重（A-53）：委托 `tests/shared/e2e-db.ts`
 * 统一实现（原两套实现口径不一致：本侧不删 operation_logs / verifications /
 * two_factor，脏数据累积；清理键也统一为 E2E_DATABASE_URL 优先）。
 *
 * create-user 端点已被 role-login-guard 封禁（安全决策）——浏览器侧历史用例
 * 暂以直插为建号通道（Phase 3 迁移 API 通道，见最终汇报未尽事项）；
 * 新用例 MUST 走 src/lib/auth/test-utils.ts API helper。
 */

/**
 * 直接设置用户密码（浏览器 E2E 夹具）。
 *
 * A-17 白名单已关闭原生 `/admin/set-user-password`，且 create-user 端点同日封禁；
 * 测试夹具以 **官方 scrypt 哈希**（better-auth/crypto hashPassword，与 sign-in 验证
 * 同一实现）直接写 credential account 行——不绕过任何运行时鉴权面，仅准备数据。
 *
 * @param userId - 目标用户 ID
 * @param password - 明文测试密码（仅测试环境）
 */
export async function setUserPasswordInDb(userId: string, password: string): Promise<void> {
  const hash = await hashPassword(password);
  const sql = postgres(process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL!, {
    max: 1,
    connect_timeout: 20,
  });
  try {
    const updated = await sql`
      update accounts set password = ${hash}, updated_at = now()
      where user_id = ${userId} and provider_id = 'credential'
      returning id
    `;
    if (updated.length === 0) {
      await sql`
        insert into accounts (id, account_id, provider_id, user_id, password, created_at, updated_at)
        values (${crypto.randomUUID()}, ${userId}, 'credential', ${userId}, ${hash}, now(), now())
      `;
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** 直插用户并返回 id（email 冲突时更新 name/role 复用——幂等） */
export async function insertE2EUser(email: string, name: string, role: string): Promise<string> {
  return await insertE2EUserDirect(email, name, role);
}

/** 级联清理 E2E 用户（统一口径含 operation_logs/two_factor/verifications/apikey） */
export async function deleteE2EUser(userId: string): Promise<void> {
  await deleteE2EUserUnified(userId);
}

/**
 * 清理 E2E 测试残留内容（QA 审查 P2：content-flows 创建后无清理）。
 *
 * W8·A-53：前缀**必填**——旧默认 `"E2E-"` 是全局模糊删除，会跨 run/跨用例
 * 误删他人内容行。调用方按家族前缀（如 "E2E-Banner-"）精确清理；
 * runId 全命名空间 sweeper 见 tests/shared/e2e-db.cleanupE2ERun（新用例用之）。
 */
export async function deleteE2EContent(prefix: string): Promise<void> {
  if (!prefix || prefix === "E2E-") {
    throw new Error("deleteE2EContent 需要具体前缀（禁止全局 E2E- 模糊删除，A-53）");
  }
  const sql = postgres(process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL!, {
    max: 1,
    connect_timeout: 20,
  });
  try {
    const pattern = `${prefix}%`;
    await sql`delete from banners where title like ${pattern}`;
    await sql`delete from announcements where title like ${pattern}`;
  } finally {
    await sql.end();
  }
}

/**
 * 打开侧边栏用户卡菜单（2026-08 体验审查：语言/主题入口收敛在用户菜单）。
 *
 * 慢网络下页面 hydration 可能晚于 DOM 就绪——首次点击可能未绑定事件，
 * 重试至菜单可见（最多 3 次）。
 *
 * @param page - Playwright page
 * @param userEmail - 用户卡显示的用户邮箱（按钮 accessible name 含 email）
 */
export async function openUserMenu(page: Page, userEmail: string): Promise<void> {
  const escaped = userEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- escaped 已转义，仅本地 E2E
  const trigger = page.getByRole("button", { name: new RegExp(escaped) }).last();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await trigger.click({ timeout: 10_000 }).catch(() => {});
    try {
      await page.getByRole("menuitem").first().waitFor({ state: "visible", timeout: 3_000 });
      return;
    } catch {
      // hydration/网络慢导致点击未触发菜单——重试
    }
  }
  await trigger.click();
}

/**
 * 点击按钮并等待目标可见（hydration 竞态兜底：首次点击可能未绑定事件）。
 *
 * @param trigger - 触发按钮定位器
 * @param expected - 点击后应可见的定位器（如对话框）
 */
export async function clickUntilVisible(
  trigger: ReturnType<Page["getByRole"]>,
  expected: ReturnType<Page["getByRole"]>,
): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await trigger.click({ timeout: 10_000 }).catch(() => {});
    try {
      await expected.first().waitFor({ state: "visible", timeout: 3_000 });
      return;
    } catch {
      // 重试（页面 hydration 或对话框渲染延迟）
    }
  }
  await trigger.click();
}
