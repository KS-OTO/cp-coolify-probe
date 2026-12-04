import { describe, expect, it } from "bun:test";

import { invalidateAuthInstanceCache } from "./instance-invalidate";

describe("invalidateAuthInstanceCache", () => {
  it("删除 __authInstance / 邮件就绪 / captcha 配置缓存槽（下个请求重建）", () => {
    const slot = globalThis as unknown as Record<string, unknown>;
    slot.__authInstance = Promise.resolve("auth");
    slot.__authEmailDeliveryReady = { value: false, expiresAt: Date.now() + 60_000 };
    slot.__authPolicy = { value: {}, expiresAt: Date.now() + 5_000 };
    slot.__authCaptchaSettings = { config: {}, expiresAt: Date.now() + 60_000 };

    invalidateAuthInstanceCache();

    expect(slot.__authInstance).toBeUndefined();
    expect(slot.__authEmailDeliveryReady).toBeUndefined();
    expect(slot.__authPolicy).toBeUndefined();
    expect(slot.__authCaptchaSettings).toBeUndefined();
  });
});
