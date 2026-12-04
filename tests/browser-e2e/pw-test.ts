/**
 * Playwright 收集垫片（W8 · A-53 收集安全）。
 *
 * `bun test tests/e2e tests/browser-e2e --isolate` 会用 bun 收集 Playwright spec；
 * Playwright 的 `test()`/`test.beforeAll()` 在 runner 之外注册直接抛
 * "Playwright Test did not expect test() to be called here"（04-qa §2.1；本机实测
 * 7 文件全 error）。在 bun 收集期（IS_BUN_TEST_COLLECTION）把注册 API 降级为
 * 深度 no-op 链：文件收集通过、0 用例（Playwright 语义的浏览器用例只能由
 * `bun run test:browser` 执行——CI e2e-browser job 即该通道）。
 *
 * 误判不会假绿：Playwright runner 里误当 bun 收集 → 0 用例注册 → runner 报
 * "no tests found" 退出码非 0；bun 里误走真实注册 → 注册抛错可见。
 */
import { test as playwrightTest } from "@playwright/test";

import { IS_BUN_TEST_COLLECTION } from "../shared/runner-detect";

/** 任意深度调用/取属性都返回自身的 no-op 链（test / test.describe / .configure / …）。 */
function makeNoopChain(): never {
  const fn = (..._args: unknown[]): unknown => chain;
  const chain: unknown = new Proxy(fn, {
    get: () => chain,
    set: () => true,
    apply: () => chain,
  });
  return chain as never;
}

/** spec 统一从这里导入 `test`（expect 直接从 @playwright/test 导入——注册外调用安全）。 */
export const test: typeof playwrightTest = IS_BUN_TEST_COLLECTION
  ? (makeNoopChain() as typeof playwrightTest)
  : playwrightTest;
