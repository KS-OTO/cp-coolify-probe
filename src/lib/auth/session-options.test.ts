import { describe, expect, it } from "bun:test";

import { DEFAULT_AUTH_POLICY } from "./policy";
import { buildSessionConfig } from "./session-options";

describe("buildSessionConfig", () => {
  it("默认策略映射为 7 天 / 1 天 / 15 分钟且关闭 cookieCache", () => {
    const config = buildSessionConfig();
    expect(config).toMatchObject({
      expiresIn: 7 * 24 * 60 * 60,
      updateAge: 24 * 60 * 60,
      freshAge: 15 * 60,
      cookieCache: { enabled: false },
    });
  });

  it("策略覆盖实际生效", () => {
    const config = buildSessionConfig({
      ...DEFAULT_AUTH_POLICY,
      sessionExpiresIn: 3600,
      sessionUpdateAge: 600,
      sessionFreshAge: 60,
    });
    expect(config.expiresIn).toBe(3600);
    expect(config.updateAge).toBe(600);
    expect(config.freshAge).toBe(60);
  });
});
