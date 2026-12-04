import { readFileSync } from "node:fs";

import { defineConfig } from "@playwright/test";

import { checkE2EDatabasePolicy } from "./tests/shared/e2e-env";

// 本地 E2E 需要 DATABASE_URL（用户种子直插）与 BETTER_AUTH_URL 等——
// 加载 .env.local（CI 由 GitHub Secrets 注入，文件不存在时跳过）
try {
  const envLocal = readFileSync(".env.local", "utf8");
  for (const line of envLocal.split("\n")) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if (m?.[1] !== undefined && m[2] !== undefined && !(m[1] in process.env)) {
      process.env[m[1]] = m[2].replace(/^"|"$/g, "");
    }
  }
} catch {
  /* 无 .env.local（CI）——env 由平台注入 */
}

/**
 * Playwright E2E 配置（浏览器守卫 + 交互冒烟，v2.1.1）。
 *
 * 超时哲学：**测试跑在生产构建（next start）上，超时反映生产 SLA**。
 * - 生产实测页面渲染 150-260ms（v2.1.1 基准），全局超时 30s/断言 5s
 *   已远宽于真实耗时——超时即性能回归信号（本地跨洋 Supabase 抖动下
 *   登录/登出等 DB 写操作可达 5-30s，2026-08 起 15s→30s）
 * - dev 模式（Turbopack）不用于 E2E：客户端 chunk 按需编译 + 远程 Supabase
 *   公网延迟叠加，页面 30-90s 属环境行为而非生产表现；如需 dev 冒烟，
 *   设置 E2E_DEV=1 并放宽超时（见 smoke-flows.spec.ts 注释）
 *
 * webServer：自动构建后启动生产服务器（复用既有 build 产物）；
 * E2E_BASE_URL 显式指定时跳过（外部环境）。
 */

// W8·A-55：启动护栏——E2E 数据库主机不在白名单（localhost/127.0.0.1/*e2e*）
// 或 NODE_ENV=production 时**拒绝拉起 webServer**，防止本地误打 dev/生产库。
// （e2e-env 在 .env.local 已载入后求值；CI 由 workflow env 注入 127.0.0.1 库。）
const dbPolicy = checkE2EDatabasePolicy();
if (
  !dbPolicy.ok &&
  (process.env.E2E_REQUIRE_SERVER === "1" || process.env.E2E_REQUIRE_SERVER === "true")
) {
  throw new Error(`E2E 数据库护栏（A-55）：${dbPolicy.reason}`);
}
if (!dbPolicy.ok) {
  console.warn(`⚠️ A-55 数据库护栏（软模式，仅警告不阻断 --list 等离线操作）：${dbPolicy.reason}`);
}

/**
 * 远端槽位（`E2E_BASE_URL`）经公网往返、且按生产口径真实限流，页面首屏 RPC 常在
 * 2~8s 才落地；本机 webServer 保持紧口径（快速暴露真实回归），远端按网络基线放宽。
 */
const isRemoteTarget = Boolean(process.env.E2E_BASE_URL);
/** 单用例总预算：远端整套写操作链路（建→改→禁→启→删）需要更多余量。 */
const TEST_TIMEOUT = isRemoteTarget ? 90_000 : 30_000;
/** 断言默认超时（用例内显式 timeout 优先）。 */
const EXPECT_TIMEOUT = isRemoteTarget ? 15_000 : 5_000;
/** 单次动作（click/fill）超时：远端 5s 会稳定误伤弹层动画与慢首屏。 */
const ACTION_TIMEOUT = isRemoteTarget ? 20_000 : 5_000;
/** 页面导航超时。 */
const NAVIGATION_TIMEOUT = isRemoteTarget ? 45_000 : 15_000;

export default defineConfig({
  testDir: "./tests/browser-e2e",
  // 默认保留模式：run 结束导出含审计表的快照（见 tests/browser-e2e/global-teardown.ts）
  // 1:1 全覆盖轮（E2E_UI_FULL=1）临时关闭 captcha；否则无头浏览器无法登录
  globalSetup: "./tests/browser-e2e/global-setup.ts",
  globalTeardown: "./tests/browser-e2e/global-teardown.ts",
  timeout: TEST_TIMEOUT,
  expect: { timeout: EXPECT_TIMEOUT },
  // 公网槽位前置 EdgeOne：连开页面会被判爬虫并返回 1027 B 挑战页（body 为空、子资源亦被顶替），
  // 属 CDN 侧瞬态；远端给 2 次重试，本机保持 0 次（本地失败必须立刻暴露）。
  retries: isRemoteTarget ? 2 : 0,
  workers: 1,
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]],
  // A-53 可审查性：失败保留 trace/截图到 test-results/（.gitignore 已覆盖，CI artifact 上传）
  // 浏览器产物单独子目录：Playwright 启动时会清空 outputDir，
  // 不能覆盖 API E2E 已写出的 test-results/e2e-data 审计快照（Q10 数据留存）
  outputDir: "test-results/browser",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3100",
    // 限流分桶隔离：浏览器请求统一携带本次运行专属伪造 IP（服务端仅信任
    // webServer 的本机来源，XFF 左值即解析结果）；避免与 API E2E 共享默认桶。
    extraHTTPHeaders: {
      "x-forwarded-for":
        process.env.E2E_CLIENT_IP_PREFIX ??
        `10.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 250) + 1}.7`,
    },
    headless: true,
    viewport: { width: 1440, height: 900 },
    navigationTimeout: NAVIGATION_TIMEOUT,
    actionTimeout: ACTION_TIMEOUT,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  ...(process.env.E2E_BASE_URL
    ? {}
    : {
        webServer: {
          command: "bun run start -- -p 3100",
          url: "http://localhost:3100",
          reuseExistingServer: true,
          timeout: 60_000,
          // 生产构建的启动 fail-fast 需要 TRUSTED_PROXIES（A-04）；本机来源 + XFF 分桶。
          // E2E_DISABLE_RATE_LIMIT 仅非生产生效（W1 裁决），此处保留但依赖逐 IP 分桶。
          env: {
            TRUSTED_PROXIES: process.env.TRUSTED_PROXIES ?? "127.0.0.1/32,::1/128",
            // E2E_RUN_ID 是「允许测试关闭限流」的唯一凭据（生产部署不设置）
            E2E_RUN_ID: process.env.E2E_RUN_ID ?? "playwright-local",
            E2E_DISABLE_RATE_LIMIT: "true",
          },
        },
      }),
});
