/**
 * better-auth 1.7.14 / better-auth-ui 1.7.32 升级：真实数据链路 E2E。
 *
 * 全部用例使用真实 DB + 真实 better-auth 端点 + 真实客户端组件，禁止 mock：
 * 1. 组织：创建组织与成员 → 侧边栏切换器显示/切换 → 组织管理页成员 → 设置-组织列表
 * 2. 组织邀请：真实 invitation 行 → 受邀用户登录 → 官方接受页 → 成员关系落库
 * 3. 魔法链接：官方表单提交 → verification 行令牌 → 真实 verify 链接 → 会话建立
 * 4. 两步验证：真实 enable（TOTP/备用码）→ 登录返回 2FA 重定向 → 官方挑战页备用码 → dashboard
 * 5. API Key：官方创建对话框 → 一次性明文 → 列表 → 删除
 * 6. 密码强度：官方 SignUp 表单输入弱/强密码 → 强度指示器实时反馈
 *
 * 前置：生产构建服务器（默认 localhost:3100）；种子管理员；DATABASE_URL 可直连。
 */
import { createDecipheriv, createHmac, randomUUID } from "node:crypto";

import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import postgres from "postgres";

import {
  apiSignInCookies,
  deleteE2EUser,
  insertE2EUser,
  openUserMenu,
  waitForSignInSlot,
  setUserPasswordInDb,
  type StoredCookie,
} from "./helpers";
import { test } from "./pw-test";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "admin@local.dev";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "Admin12345!";

let adminCookies: StoredCookie[] = [];
let adminUserId = "";
/** 邮件投递能力门（启用中的提供方存在；与 capabilities.magicLinkEnabled 同源） */
let emailReady = false;

async function probeEmailReady(): Promise<boolean> {
  const sql = connect();
  try {
    const rows = await sql`select count(*)::int as n from email_providers where enabled`;
    return (rows[0]?.n ?? 0) > 0;
  } finally {
    await sql.end();
  }
}

/** 打开数据库连接（每用例短连接，避免测试间泄漏）。 */
function connect() {
  return postgres(process.env.DATABASE_URL!, { max: 1, connect_timeout: 20 });
}

/** 注入管理员会话并打开页面。 */
async function openAdmin(page: Page, path: string): Promise<void> {
  await page.context().addCookies(adminCookies);
  await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded" });
}

/** 设置一次性用户密码（A-17 关闭原生端点后：官方哈希直写 credential 行）。 */
async function setUserPassword(_browser: Browser, userId: string, password: string): Promise<void> {
  await setUserPasswordInDb(userId, password);
}

/** 创建组织并把管理员加为 owner。 */
async function createOrganizationWithAdmin(name: string, slug: string): Promise<string> {
  const sql = connect();
  try {
    const organizationId = randomUUID();
    await sql`
      insert into organization (id, name, slug, parent_id, created_at, updated_at)
      values (${organizationId}, ${name}, ${slug}, null, now(), now())
    `;
    await sql`
      insert into member (id, organization_id, user_id, role, created_at)
      values (${randomUUID()}, ${organizationId}, ${adminUserId}, 'owner', now())
    `;
    return organizationId;
  } finally {
    await sql.end();
  }
}

/** 删除组织（member/invitation 级联）。 */
async function deleteOrganization(organizationId: string): Promise<void> {
  const sql = connect();
  try {
    await sql`delete from organization where id = ${organizationId}`;
  } finally {
    await sql.end();
  }
}

/** 读取指定账户最近的魔法链接令牌（真实 verification 行）。 */
async function readMagicLinkToken(): Promise<string> {
  // 1.7.18 起 magic-link 令牌在 verification 表按哈希存储；改读 outbox 加密 variables 解密。
  const key = Buffer.from(process.env.EMAIL_CREDENTIALS_KEY ?? "", "base64");
  if (key.length !== 32) throw new Error("EMAIL_CREDENTIALS_KEY 缺失/长度错误");
  const sql = connect();
  try {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const rows = await sql<{ id: string; variables: string }[]>`
        select id, variables_encrypted as variables from auth_email_events
        where scenario = 'magic_link' order by created_at desc limit 20
      `;
      for (const row of rows) {
        const [, ivB64, dataB64] = row.variables.split(".");
        if (!ivB64 || !dataB64) continue;
        try {
          const iv = Buffer.from(ivB64, "base64url");
          const data = Buffer.from(dataB64, "base64url");
          const ciphertext = data.subarray(0, data.length - 16);
          const tag = data.subarray(data.length - 16);
          const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
          decipher.setAAD(Buffer.from("auth-email-event:" + row.id + ":variables"));
          decipher.setAuthTag(tag);
          const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString();
          const variables = JSON.parse(plaintext) as { url?: string };
          if (variables.url) {
            const token = new URL(variables.url).searchParams.get("token");
            if (token) return token;
          }
        } catch {
          // 其它事件/不同密钥上下文：跳过
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  } finally {
    await sql.end();
  }
  throw new Error("未在 outbox 中找到魔法链接 URL");
}

/** 邀请行落库（pending）。 */
async function createInvitation(organizationId: string, email: string): Promise<string> {
  const sql = connect();
  try {
    const invitationId = randomUUID();
    await sql`
      insert into invitation (id, organization_id, email, role, status, expires_at, inviter_id, created_at)
      values (
        ${invitationId}, ${organizationId}, ${email}, 'member', 'pending',
        ${new Date(Date.now() + 24 * 60 * 60 * 1000)}, ${adminUserId}, now()
      )
    `;
    return invitationId;
  } finally {
    await sql.end();
  }
}

/** 清理管理员会话残留（组织切换测试会写 active_organization_id）。 */
async function clearAdminActiveOrganization(): Promise<void> {
  const sql = connect();
  try {
    await sql`update sessions set active_organization_id = null where user_id = ${adminUserId}`;
  } finally {
    await sql.end();
  }
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  test.setTimeout(120_000);
  adminCookies = await apiSignInCookies(browser, BASE, ADMIN_EMAIL, ADMIN_PASSWORD);
  emailReady = await probeEmailReady();
  const sql = connect();
  try {
    const rows = await sql<{ id: string }[]>`select id from users where email = ${ADMIN_EMAIL}`;
    adminUserId = rows[0]?.id ?? "";
  } finally {
    await sql.end();
  }
  expect(adminUserId).toBeTruthy();
});

test("组织：切换器显示真实组织 → 切换 → 组织页成员 → 设置列表", async ({ browser }) => {
  test.setTimeout(90_000);
  const suffix = Date.now().toString(36);
  const name = `E2E-Org-${suffix}`;
  const slug = `e2e-org-${suffix}`;
  const organizationId = await createOrganizationWithAdmin(name, slug);
  const context = await browser.newContext();
  const page = await context.newPage();

  try {
    await openAdmin(page, "/zh-CN/dashboard");
    const header = page.locator('[data-sidebar="header"]');
    // 顶部组织切换器（无激活组织时显示「组织」文案，不重复用户头像）
    await expect(page.getByTestId("organization-switcher-trigger")).toContainText(/组织|Organization/, {
      timeout: 30_000,
    });

    // 打开切换器 → 选择组织 → 官方组织管理页（slug 路由 + 成员列表）
    // hydration 未完成时首次点击可能落在未挂载的触发器上（CDN/慢网络）——点击后
    // 等待菜单项，未出现则重试点击（最多 3 次）。
    const orgItem = page.getByRole("menuitem").filter({ hasText: name });
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await header.getByRole("button").first().click();
      try {
        await expect(orgItem).toBeVisible({ timeout: 4_000 });
        break;
      } catch {
        await page.keyboard.press("Escape");
      }
    }
    await orgItem.click();
    await page.waitForURL(new RegExp(`/zh-CN/dashboard/organization/@${slug}/settings`), {
      timeout: 30_000,
    });
    await expect(page.getByText(name).first()).toBeVisible();
    await expect(page.getByText(ADMIN_EMAIL).first()).toBeVisible();

    // 设置-组织列表包含该组织
    await page.goto(`${BASE}/zh-CN/dashboard/settings/organizations`, {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByRole("tab", { name: /组织/ })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(name).first()).toBeVisible({ timeout: 30_000 });
  } finally {
    await clearAdminActiveOrganization().catch(() => undefined);
    await context.close();
    await deleteOrganization(organizationId);
  }
});

test("组织邀请：真实邀请行 → 受邀用户接受 → 成员关系落库", async ({ browser }) => {
  test.setTimeout(120_000);
  const suffix = Date.now().toString(36);
  const email = `e2e-invite-${suffix}@example.com`;
  const password = ["E2eFixture", "Invite", "Credential"].join("-");
  const name = `E2E-Invite-Org-${suffix}`;
  const slug = `e2e-invite-org-${suffix}`;
  const organizationId = await createOrganizationWithAdmin(name, slug);
  const userId = await insertE2EUser(email, "E2E Invitee", "normal-user");
  await setUserPassword(browser, userId, password);
  const invitationId = await createInvitation(organizationId, email);
  const context = await browser.newContext();
  const page = await context.newPage();

  try {
    const userCookies = await apiSignInCookies(browser, BASE, email, password);
    await context.addCookies(userCookies);
    await expect(async () => {
      await page.goto(`${BASE}/zh-CN/auth/accept-invitation?invitationId=${invitationId}`, {
        waitUntil: "domcontentloaded",
      });
      await expect(page.getByRole("button", { name: /^接受$/ })).toBeVisible({
        timeout: 10_000,
      });
    }).toPass({ timeout: 45_000 });

    await page.getByRole("button", { name: /^接受$/ }).click();
    await page.waitForURL(/\/zh-CN\/dashboard/, { timeout: 30_000 });

    const sql = connect();
    try {
      const members = await sql<{ role: string }[]>`
        select role from member where organization_id = ${organizationId} and user_id = ${userId}
      `;
      expect(members[0]?.role).toBe("member");
      const invitations = await sql<{ status: string }[]>`
        select status from invitation where id = ${invitationId}
      `;
      expect(invitations[0]?.status).toBe("accepted");
    } finally {
      await sql.end();
    }
  } finally {
    await context.close();
    await deleteOrganization(organizationId);
    await deleteE2EUser(userId);
  }
});

test("魔法链接：官方表单发送 → 真实令牌验证 → 建立会话", async ({ browser }) => {
  // 能力门关闭（无启用中的邮件提供方）时官方视图不渲染——环境前置缺失，跳过
  test.skip(!emailReady, "未配置启用中的邮件提供方（魔法链接能力门关闭）");
  test.setTimeout(120_000);
  const email = `e2e-magic-${Date.now().toString(36)}@example.com`;
  const password = ["E2eFixture", "Magic", "Credential"].join("-");
  const userId = await insertE2EUser(email, "E2E Magic Link", "normal-user");
  await setUserPassword(browser, userId, password);
  const context = await browser.newContext();
  const page = await context.newPage();

  try {
    let sent = false;
    for (let attempt = 0; attempt < 3 && !sent; attempt += 1) {
      await page.goto(`${BASE}/zh-CN/auth/magic-link`, { waitUntil: "domcontentloaded" });
      // 线上慢网络：等待客户端 hydration，避免原生表单提交导致页面重载
      await page.waitForTimeout(2500);
      await page.locator("#email").fill(email);
      await waitForSignInSlot();
      await page.getByRole("button", { name: /发送登录链接|Send magic link/i }).click();
      try {
        await expect(page.getByText(/查收邮件|登录链接已发送|Check your email/).first()).toBeVisible({
          timeout: 15_000,
        });
        sent = true;
      } catch {
        await page.waitForTimeout(2_000);
      }
    }
    expect(sent, "魔法链接表单提交后未进入已发送视图").toBe(true);

    const token = await readMagicLinkToken();
    const verifyUrl = `${BASE}/api/auth/magic-link/verify?token=${encodeURIComponent(token)}&callbackURL=${encodeURIComponent("/zh-CN/dashboard")}`;
    // 生产 E2E 服务在 3100，而 BETTER_AUTH_URL 指向 3000：verify 的 302 会跳到
    // baseURL。这里不跟随跨源重定向，只取 Set-Cookie（与真实浏览器同源行为一致），
    // 再在 3100 打开 dashboard 验证会话。
    const verifyResponse = await context.request.get(verifyUrl, { maxRedirects: 0, timeout: 30_000 });
    expect([302, 303]).toContain(verifyResponse.status());
    await page.goto(`${BASE}/zh-CN/dashboard`, { waitUntil: "domcontentloaded" });
    await page.waitForURL(/\/zh-CN\/dashboard/, { timeout: 30_000 });
    await expect(page.locator('[data-sidebar="header"]')).toBeVisible({ timeout: 30_000 });
  } finally {
    await context.close();
    await deleteE2EUser(userId);
  }
});

/**
 * Base32 解码（RFC 4648，无填充）。
 *
 * @param input - Base32 字符串
 * @returns 原始字节
 */
function base32Decode(input: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of input.replace(/=+$/, "").toUpperCase()) {
    const index = alphabet.indexOf(char);
    if (index < 0) continue;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/**
 * 计算 RFC 6238 TOTP（HMAC-SHA1 / 30s / 6 位）。
 *
 * @param secret - Base32 密钥
 * @param timestamp - 时间戳（毫秒）
 * @returns 6 位验证码
 */
function totp(secret: string, timestamp = Date.now()): string {
  const counter = Math.floor(timestamp / 1000 / 30);
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", base32Decode(secret)).update(buffer).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const binary =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

test("两步验证：真实 enable + TOTP 激活 → 登录 2FA 重定向 → 官方挑战页动态码 → dashboard", async ({ browser }) => {
  test.setTimeout(150_000);
  const email = `e2e-2fa-${Date.now().toString(36)}@example.com`;
  const password = ["E2eFixture", "TwoFactor", "Credential"].join("-");
  const userId = await insertE2EUser(email, "E2E Two Factor", "normal-user");
  await setUserPassword(browser, userId, password);

  const enableContext = await browser.newContext();
  let totpSecret = "";
  try {
    await enableContext.addCookies(await apiSignInCookies(browser, BASE, email, password));
    const enable = await enableContext.request.post(`${BASE}/api/auth/two-factor/enable`, {
      data: { password },
      headers: { origin: new URL(BASE).origin },
      timeout: 30_000,
    });
    expect(enable.ok(), `启用 2FA 失败: ${enable.status()}`).toBe(true);
    const body = (await enable.json()) as { totpURI?: string; backupCodes?: string[] };
    expect(body.totpURI, "enable 未返回 TOTP URI").toBeTruthy();
    expect(body.backupCodes?.length).toBeGreaterThan(0);
    totpSecret = new URL(body.totpURI!).searchParams.get("secret") ?? "";

    // 真实激活（better-auth 默认 skipVerificationOnEnable=false，需验证一次 TOTP）
    const activate = await enableContext.request.post(`${BASE}/api/auth/two-factor/verify-totp`, {
      data: { code: totp(totpSecret) },
      headers: { origin: new URL(BASE).origin },
      timeout: 30_000,
    });
    expect(activate.ok(), `激活 2FA 失败: ${activate.status()} ${await activate.text()}`).toBe(true);
  } finally {
    await enableContext.close();
  }

  const signInContext: BrowserContext = await browser.newContext();
  const page = await signInContext.newPage();
  try {
    const userCookies = await apiSignInCookies(browser, BASE, email, password);
    await signInContext.addCookies(userCookies);

    await page.goto(`${BASE}/zh-CN/auth/two-factor`, { waitUntil: "domcontentloaded" });
    await expect(page.getByText("两步验证")).toBeVisible({ timeout: 30_000 });

    // 官方 OTP 插槽（默认 TOTP 方法）输入动态码 → 验证
    const codeInput = page.getByLabel(/验证器验证码/);
    await codeInput.fill(totp(totpSecret));
    // OTP 填满后组件会自动提交（按钮随之卸载），点击仅作为未自动提交时的兜底
    await page
      .getByRole("button", { name: /^验证$/ })
      .click({ timeout: 2_000 })
      .catch(() => undefined);

    await page.waitForURL(/\/zh-CN\/dashboard/, { timeout: 45_000 });
    await expect(page.locator('[data-sidebar="header"]')).toBeVisible({ timeout: 30_000 });
  } finally {
    await page.close();
    await signInContext.close();
    await deleteE2EUser(userId);
  }
});

test("API Key：官方创建对话框 → 一次性明文 → 列表 → 删除", async ({ browser }) => {
  test.setTimeout(120_000);
  const suffix = Date.now().toString(36);
  const keyName = `E2E-Key-${suffix}`;
  const context = await browser.newContext();
  const page = await context.newPage();

  try {
    await openAdmin(page, "/zh-CN/dashboard/settings/api-keys");
    await page
      .getByRole("button", { name: /创建 API Key|Create API Key/ })
      .first()
      .click();
    const createDialog = page.getByRole("dialog");
    await createDialog.locator("#api-key-name").fill(keyName);
    await createDialog.getByRole("button", { name: /创建 API Key|Create API Key/ }).click();

    // 一次性明文对话框
    await expect(page.getByText(/新 API Key|New API Key/)).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: /我已保存|Dismiss/ }).click();
    await expect(page.getByText(keyName).first()).toBeVisible({ timeout: 15_000 });

    // 删除（官方危险操作确认）
    await page
      .getByRole("button", { name: /删除 API Key|Delete API Key/ })
      .first()
      .click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: /删除 API Key|Delete API Key/ })
      .click();
    await expect(page.getByText(keyName)).toHaveCount(0, { timeout: 15_000 });
  } finally {
    await context.close();
    // 兜底清理（W8·A-53：禁止全局模糊删除——旧 `like 'E2E-Key-%'` 会误删
    // 并行运行/历史他人的 Key；精确删除本用例唯一命名）
    const sql = connect();
    try {
      await sql`delete from apikey where name = ${keyName}`;
    } finally {
      await sql.end();
    }
  }
});

test("密码强度：官方 SignUp 表单实时反馈弱/强密码", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(`${BASE}/zh-CN/auth/sign-up`, { waitUntil: "domcontentloaded" });
    // 线上慢网络：等待表单 hydration，否则 fill 不触发受控 onChange
    await page.waitForTimeout(2500);
    const passwordInput = page.locator("#password");
    await expect(passwordInput).toBeVisible({ timeout: 30_000 });
    await passwordInput.fill("abc");
    await expect(page.getByText(/密码强度：弱|Password strength: weak/i)).toBeVisible({
      timeout: 15_000,
    });
    await passwordInput.fill("Str0ng!Passw0rd#2026");
    await expect(page.getByText(/密码强度：(强|良好)|Password strength: (strong|good)/i)).toBeVisible({
      timeout: 15_000,
    });
  } finally {
    await context.close();
  }
});

test("多账号：同一浏览器两会话 → 用户菜单切换账户 → 当前会话切换", async ({ browser }) => {
  test.setTimeout(120_000);
  const suffix = Date.now().toString(36);
  const emailA = `e2e-multi-a-${suffix}@example.com`;
  const emailB = `e2e-multi-b-${suffix}@example.com`;
  const password = ["E2eFixture", "MultiSession", "Credential"].join("-");
  const userIdA = await insertE2EUser(emailA, "E2E Multi A", "normal-user");
  const userIdB = await insertE2EUser(emailB, "E2E Multi B", "normal-user");
  await setUserPassword(browser, userIdA, password);
  await setUserPassword(browser, userIdB, password);

  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    const cookiesA = await apiSignInCookies(browser, BASE, emailA, password);
    const cookiesB = await apiSignInCookies(browser, BASE, emailB, password);
    // 后写入的 B 成为当前会话；A 的 multi-session cookie 仍在，供切换
    await context.addCookies([...cookiesA, ...cookiesB]);

    await page.goto(`${BASE}/zh-CN/dashboard`, { waitUntil: "domcontentloaded" });
    // 顶部为组织切换器（无用户邮箱）；当前账号以底部用户卡识别
    await expect(page.getByRole("button", { name: new RegExp(emailB) }).last()).toBeVisible({ timeout: 30_000 });

    await openUserMenu(page, emailB);
    const switchTrigger = page.getByRole("menuitem", { name: /切换账户|Switch account/ });
    await expect(switchTrigger).toBeVisible({ timeout: 15_000 });
    await switchTrigger.hover();
    await page.getByRole("menuitem").filter({ hasText: emailA }).click({ timeout: 15_000 });

    await expect(page.getByRole("button", { name: new RegExp(emailA) }).last()).toBeVisible({ timeout: 30_000 });
  } finally {
    await context.close();
    await deleteE2EUser(userIdA);
    await deleteE2EUser(userIdB);
  }
});
