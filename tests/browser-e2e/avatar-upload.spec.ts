/**
 * 头像上传 E2E 冒烟（issue #90）。
 *
 * 用户故事：作为登录用户，我在设置页上传本地图片后，头像立即更新为存储
 * URL（CI/本地走 local 驱动 → /api/uploads/avatars/…），不残留 dataURL。
 */
import { expect, type Page } from "@playwright/test";

import { apiSignInCookies, type StoredCookie } from "./helpers";
import { test } from "./pw-test";

const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3100";
// 头像上传无角色限制：直接复用 seed-admin 的管理员凭据（密码已由 seed 设定，
// 规避「SQL 直插用户无凭据」的登录 401 问题）
const email = process.env.E2E_ADMIN_EMAIL ?? "admin@local.dev";
const password = process.env.E2E_ADMIN_PASSWORD ?? "Admin12345!";

/** 最小合法 PNG（1x1；服务端校验魔数与大小，压缩由客户端 resizeAvatar 承担） */
const png1x1 = Buffer.from(
  "89504e470d0a1a0a0000000d494844520000000100000001080600000" +
    "01f15c4890000000d49444154789c626001000000ffff030000060005" +
    "57bfabd40000000049454e44ae426082",
  "hex",
);

let cookies: StoredCookie[] = [];

test.beforeAll(async ({ browser }) => {
  cookies = await apiSignInCookies(browser, baseURL, email, password);
});

/** 注入会话并打开头像设置页 */
async function openAvatarSettings(page: Page): Promise<void> {
  await page.context().addCookies(cookies);
  await page.goto(`${baseURL}/zh-CN/dashboard/settings/account`);
}

test("上传头像 → 头像 src 变为存储服务 URL（#90 US-1）", async ({ page }) => {
  await openAvatarSettings(page);
  // 线上慢网络：等待 AccountSettings hydration，否则 file input 尚未绑定上传逻辑
  await page.waitForTimeout(2500);

  const fileInput = page.locator('input[type="file"]');
  await expect(fileInput).toHaveCount(1, { timeout: 30_000 });
  await fileInput.setInputFiles({ name: "avatar.png", mimeType: "image/png", buffer: png1x1 });

  const avatarImage = page.locator('[data-slot="avatar-image"]').first();
  await expect(avatarImage).toBeVisible({ timeout: 15_000 });
  const src = await avatarImage.getAttribute("src");
  // local 驱动 → /api/uploads/avatars/…；s3 驱动（线上 COS）→ 公网存储域 https://…
  // 两者均为存储服务 URL——仅禁止 dataURL 回潮（#89 契约）
  expect(src ?? "").toMatch(/^(\/api\/uploads\/avatars\/|https:\/\/)/);
});

test("未登录访问设置页 → 重定向登录（fail-closed 边界）", async ({ page }) => {
  await page.goto(`${baseURL}/zh-CN/dashboard/settings/account`);
  await expect(page).not.toHaveURL(/settings\/account/);
});
