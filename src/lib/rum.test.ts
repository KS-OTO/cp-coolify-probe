/**
 * RUM 协调器测试。
 *
 * 用户故事（#91）：登录早于 SDK 异步初始化时 uid 不丢；登出解绑；
 * 环境枚举白名单校验非法回退。
 */
import { describe, expect, it, mock } from "bun:test";

import { attachAegis, resolveRumEnv, setRumUser, __resetRumForTests } from "./rum";

function fakeAegis() {
  const configs: Record<string, string>[] = [];
  return { configs, instance: { setConfig: (config: Record<string, string>) => configs.push(config) } };
}

describe("RUM 协调器", () => {
  it("attach 前登录 → 暂存 uid，attach 时立即应用", () => {
    __resetRumForTests();
    setRumUser("user-1");
    const { instance, configs } = fakeAegis();
    attachAegis(instance);
    expect(configs).toEqual([{ uin: "user-1" }]);
  });

  it("attach 后登录 → 直接 setConfig；登出传 null 清空 uin", () => {
    __resetRumForTests();
    const { instance, configs } = fakeAegis();
    attachAegis(instance);
    setRumUser("user-2");
    setRumUser(null);
    expect(configs).toEqual([{ uin: "user-2" }, { uin: "" }]);
  });
});

describe("resolveRumEnv", () => {
  const noop = mock();

  it("显式合法值直接采用", () => {
    expect(resolveRumEnv("development", "production", noop)).toBe("development");
    expect(resolveRumEnv("gray", "production", noop)).toBe("gray");
  });

  it("未配置时按 NODE_ENV 映射；production 静默", () => {
    expect(resolveRumEnv(undefined, "development", noop)).toBe("development");
    expect(resolveRumEnv(undefined, "production", noop)).toBe("production");
  });

  it("未配置且 dev 环境产生告警（#91：去静默）", () => {
    const warns: string[] = [];
    resolveRumEnv(undefined, "development", (m) => warns.push(m));
    expect(warns.length).toBe(1);
    expect(warns[0]).toContain("NEXT_PUBLIC_TENCENT_RUM_ENV");
  });

  it("非法值回退 production 并告警", () => {
    const warns: string[] = [];
    expect(resolveRumEnv("staging", "development", (m) => warns.push(m))).toBe("production");
    expect(warns[0]).toContain("staging");
  });
});
