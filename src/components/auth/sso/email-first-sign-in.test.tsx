import { expect, it } from "bun:test";

import { EmailFirstSignIn } from "./email-first-sign-in";

/**
 * `EmailFirstSignIn` 组件契约（官方 registry 组件的 shadcn 适配版）。
 *
 * 交互行为由 `ssoPlugin`（登录视图替换）与 `useSignInSso` 数据层共同覆盖；
 * 此处守卫模块可解析与导出面，避免复制组件后遗漏适配导致整棵树无法加载。
 */
it("email-first-sign-in 组件可加载并导出 EmailFirstSignIn", () => {
  expect(typeof EmailFirstSignIn).toBe("function");
});
