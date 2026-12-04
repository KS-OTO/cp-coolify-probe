/**
 * 运行器判别（W8 · A-53 收集安全基座）。
 *
 * `bun test tests/e2e tests/browser-e2e` 会同时收集 bun:test 用例与 Playwright spec。
 * Playwright 的 `test()` 在 runner 之外注册会抛
 * "Playwright Test did not expect test() to be called here"（04-qa §2.1 收集即报错），
 * 因此浏览器 spec 经 `tests/browser-e2e/pw-test.ts` 垫片在 bun 收集期降级为 no-op。
 *
 * 判别依据（均为实测，2026-10-30 本机复现）：
 * - `bun test`：Bun 运行时（process.versions.bun 存在）且 NODE_ENV=test（bun 自动注入，
 *   见 test-setup.ts 注释「Bun 在 NODE_ENV=test（bun test）下不加载 .env.local」）。
 * - `playwright test`（含 bunx 启动）：worker 为 Node（process.versions.bun === undefined，
 *   NODE_ENV 未定义），两条件均为 false → 走真实 Playwright 注册。
 * 两个方向的误判都会「响亮失败」：误判为 bun → Playwright 报 no tests；
 * 误判为 Playwright → bun 收集期 Playwright 注册抛错——不存在静默假绿。
 */

/** 当前进程是否处于 `bun test` 收集（true 时 Playwright 注册必须降级为 no-op）。 */
export const IS_BUN_TEST_COLLECTION: boolean =
  typeof process.versions.bun === "string" && process.env.NODE_ENV === "test";
